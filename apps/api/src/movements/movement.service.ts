
import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { MovementAction, Prisma } from '@prisma/client';
import { createHash, randomUUID } from 'node:crypto';
import { PrismaService } from '../prisma.service';
import { AuthenticatedUser } from '../auth/auth.types';
import {
  AdjustmentDirection,
  AdjustmentMovementDto,
  IssueMovementDto,
  MAX_MOVEMENT_QUANTITY,
  ReceiveMovementDto,
  TransferMovementDto,
} from './dto/movement.dto';

type TransactionClient = Prisma.TransactionClient;

export interface MovementLineResponse {
  warehouseId: string;
  productId: string;
  signedQuantity: number;
  balanceAfter: number;
}

export interface BalanceResponse {
  warehouseId: string;
  productId: string;
  quantity: number;
}

export interface MovementResponse {
  requestId: string;
  movementId: string;
  action: MovementAction;
  lines: MovementLineResponse[];
  balances: BalanceResponse[];
  idempotentReplay: boolean;
  reversalOfMovementId?: string;
}

interface MovementInput {
  requestId: string;
  productId: string;
  quantity: number;
  reference: string;
  reason: string;
  warehouseId?: string;
  sourceWarehouseId?: string;
  destinationWarehouseId?: string;
  direction?: AdjustmentDirection;
  reversalOfMovementId?: string;
}

interface BalanceChange {
  warehouseId: string;
  productId: string;
  signedQuantity: number;
}

function canonicalize(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(canonicalize);
  }

  if (value !== null && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>)
        .sort(([left], [right]) => left.localeCompare(right))
        .map(([key, child]) => [key, canonicalize(child)]),
    );
  }

  return value;
}

function canonicalJson(value: unknown): string {
  return JSON.stringify(canonicalize(value));
}

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function payloadHash(
  action: MovementAction,
  input: MovementInput,
  actorId: string,
): string {
  const businessPayload = {
    action,
    actorId,
    productId: input.productId,
    warehouseId: input.warehouseId,
    sourceWarehouseId: input.sourceWarehouseId,
    destinationWarehouseId: input.destinationWarehouseId,
    quantity: input.quantity,
    reference: input.reference,
    reason: input.reason,
    direction: input.direction,
    reversalOfMovementId: input.reversalOfMovementId,
  };

  return createHash('sha256')
    .update(canonicalJson(businessPayload), 'utf8')
    .digest('hex');
}

@Injectable()
export class MovementService {
  constructor(private readonly prisma: PrismaService) {}

  receive(
    dto: ReceiveMovementDto,
    actor: AuthenticatedUser,
  ): Promise<MovementResponse> {
    return this.execute(MovementAction.RECEIVE, dto, actor);
  }

  issue(
    dto: IssueMovementDto,
    actor: AuthenticatedUser,
  ): Promise<MovementResponse> {
    return this.execute(MovementAction.ISSUE, dto, actor);
  }

  transfer(
    dto: TransferMovementDto,
    actor: AuthenticatedUser,
  ): Promise<MovementResponse> {
    return this.execute(MovementAction.TRANSFER, dto, actor);
  }

  adjust(
    dto: AdjustmentMovementDto,
    actor: AuthenticatedUser,
  ): Promise<MovementResponse> {
    return this.execute(MovementAction.ADJUST, dto, actor);
  }

  private async execute(
    action: MovementAction,
    input: MovementInput,
    actor: AuthenticatedUser,
  ): Promise<MovementResponse> {
    const effectiveAction = input.reversalOfMovementId
      ? MovementAction.REVERSAL
      : action;
    const hash = payloadHash(effectiveAction, input, actor.sub);

    return this.prisma.$transaction(async (tx) => {
      // Acquire a transaction-level advisory lock for this request ID.
      // The outer SELECT returns an integer instead of PostgreSQL's void type.
      await tx.$queryRaw<Array<{ locked: number }>>`
        SELECT 1 AS locked
        FROM (
          SELECT pg_advisory_xact_lock(
            hashtextextended(${input.requestId}, 0)
          )
        ) AS request_lock
      `;

      // Check whether this request ID has already been processed.
      const existing = await tx.movement.findUnique({
        where: { requestId: input.requestId },
      });

      if (existing) {
        if (existing.payloadHash !== hash) {
          throw new ConflictException({
            code: 'REQUEST_ID_REUSED',
            message: 'Request ID was already used with a different payload.',
          });
        }

        // Return the original result and explicitly mark it as a replay.
        return {
          ...(existing.responseSnapshot as unknown as MovementResponse),
          idempotentReplay: true,
        };
      }

      if (input.reversalOfMovementId && (input.warehouseId !== undefined || input.direction !== undefined)) {
        throw new BadRequestException('Reversal requests must not include warehouseId or direction.');
      }
      if (!input.reversalOfMovementId) {
        this.validateNormalAdjustment(action, input);
      }

      await this.requireProduct(tx, input.productId);

      const reversal = input.reversalOfMovementId
        ? await this.loadReversalTarget(tx, input.reversalOfMovementId, input.productId)
        : undefined;
      if (reversal && input.quantity !== Math.abs(reversal.lines[0].signedQuantity)) {
        throw new BadRequestException('Reversal quantity must equal the original movement line quantity.');
      }
      const changes = reversal
        ? reversal.lines.map((line) => ({
            warehouseId: line.warehouseId,
            productId: line.productId,
            signedQuantity: -line.signedQuantity,
          }))
        : this.changesFor(action, input);

      await this.requireWarehouses(
        tx,
        changes.map((change) => change.warehouseId),
      );

      if (
        action === MovementAction.TRANSFER &&
        input.sourceWarehouseId === input.destinationWarehouseId
      ) {
        throw new ConflictException({
          code: 'SAME_WAREHOUSE',
          message: 'Transfer source and destination must be different warehouses.',
        });
      }

      // Apply balance changes in deterministic order to reduce deadlock risk.
      const sortedChanges = [...changes].sort((left, right) =>
        `${left.warehouseId}:${left.productId}`.localeCompare(
          `${right.warehouseId}:${right.productId}`,
        ),
      );

      const balances = new Map<string, BalanceResponse>();

      for (const change of sortedChanges) {
        const balance = await this.applyBalanceChange(tx, change);

        balances.set(
          this.balanceKey(change.warehouseId, change.productId),
          balance,
        );
      }

      const movementId = randomUUID();

      const lines: MovementLineResponse[] = changes.map((change) => ({
        warehouseId: change.warehouseId,
        productId: change.productId,
        signedQuantity: change.signedQuantity,
        balanceAfter: balances.get(
          this.balanceKey(change.warehouseId, change.productId),
        )!.quantity,
      }));

      const response: MovementResponse = {
        requestId: input.requestId,
        movementId,
        action: effectiveAction,
        lines,
        balances: changes.map(
          (change) =>
            balances.get(
              this.balanceKey(change.warehouseId, change.productId),
            )!,
        ),
        idempotentReplay: false,
      };
      if (input.reversalOfMovementId) {
        response.reversalOfMovementId = input.reversalOfMovementId;
      }

      // Create the movement and its lines inside the same transaction.
      await tx.movement.create({
        data: {
          id: movementId,
          action: effectiveAction,
          actorId: actor.sub,
          requestId: input.requestId,
          payloadHash: hash,
          reference: input.reference,
          reason: input.reason,
          reversalOfId: input.reversalOfMovementId,
          responseSnapshot: response as unknown as Prisma.InputJsonValue,
        },
      });

      await tx.movementLine.createMany({
        data: lines.map((line) => ({
          movementId,
          ...line,
        })),
      });

      return response;
    });
  }

  private changesFor(
    action: MovementAction,
    input: MovementInput,
  ): BalanceChange[] {
    if (action === MovementAction.TRANSFER) {
      return [
        {
          warehouseId: input.sourceWarehouseId!,
          productId: input.productId,
          signedQuantity: -input.quantity,
        },
        {
          warehouseId: input.destinationWarehouseId!,
          productId: input.productId,
          signedQuantity: input.quantity,
        },
      ];
    }

    return [
      {
        warehouseId: input.warehouseId!,
        productId: input.productId,
        signedQuantity: action === MovementAction.ISSUE || input.direction === AdjustmentDirection.DECREASE
          ? -input.quantity
          : input.quantity,
      },
    ];
  }

  private validateNormalAdjustment(action: MovementAction, input: MovementInput): void {
    if (action !== MovementAction.ADJUST) return;
    if (!input.warehouseId || !uuidPattern.test(input.warehouseId)) {
      throw new BadRequestException('warehouseId is required and must be a UUID.');
    }
    if (!input.direction || !Object.values(AdjustmentDirection).includes(input.direction)) {
      throw new BadRequestException('direction is required and must be INCREASE or DECREASE.');
    }
  }

  private async loadReversalTarget(
    tx: TransactionClient,
    movementId: string,
    productId: string,
  ) {
    await tx.$queryRaw<Array<{ id: string }>>`
      SELECT id FROM "movements" WHERE id = ${movementId}::uuid FOR UPDATE
    `;
    const movement = await tx.movement.findUnique({
      where: { id: movementId },
      include: {
        lines: true,
        reversal: { select: { id: true } },
      },
    });
    if (!movement) throw new NotFoundException('Movement not found.');
    const eligibleActions: MovementAction[] = [MovementAction.RECEIVE, MovementAction.ISSUE, MovementAction.TRANSFER, MovementAction.ADJUST];
    if (!eligibleActions.includes(movement.action)) {
      throw new ConflictException({ code: 'REVERSAL_NOT_ALLOWED', message: 'This movement cannot be reversed.' });
    }
    if (movement.reversal) {
      throw new ConflictException({ code: 'DUPLICATE_REVERSAL', message: 'This movement has already been reversed.' });
    }
    if (movement.lines.length === 0 || movement.lines.some((line) => line.productId !== productId)) {
      throw new ConflictException({ code: 'REVERSAL_TARGET_MISMATCH', message: 'The reversal target does not match the request product.' });
    }
    return movement;
  }

  private async requireProduct(
    tx: TransactionClient,
    productId: string,
  ): Promise<void> {
    const product = await tx.product.findUnique({
      where: { id: productId },
      select: { id: true },
    });

    if (!product) {
      throw new NotFoundException('Product not found.');
    }
  }

  private async requireWarehouses(
    tx: TransactionClient,
    warehouseIds: string[],
  ): Promise<void> {
    const uniqueIds = [...new Set(warehouseIds)];

    const warehouses = await tx.warehouse.findMany({
      where: { id: { in: uniqueIds } },
      select: { id: true },
    });

    if (warehouses.length !== uniqueIds.length) {
      throw new NotFoundException('Warehouse not found.');
    }
  }

  private async applyBalanceChange(
    tx: TransactionClient,
    change: BalanceChange,
  ): Promise<BalanceResponse> {
    const where = {
      warehouseId_productId: {
        warehouseId: change.warehouseId,
        productId: change.productId,
      },
    };

    const current = await tx.stockBalance.findUnique({ where });
    if (!current) throw new NotFoundException('Stock balance not found.');
    const result =
      change.signedQuantity < 0
        ? await tx.stockBalance.updateMany({
            where: {
              warehouseId: change.warehouseId,
              productId: change.productId,
              quantity: {
                gte: Math.abs(change.signedQuantity),
              },
            },
            data: {
              quantity: {
                decrement: Math.abs(change.signedQuantity),
              },
            },
          })
        : await tx.stockBalance.updateMany({
            where: {
              warehouseId: change.warehouseId,
              productId: change.productId,
              quantity: {
                lte: MAX_MOVEMENT_QUANTITY - change.signedQuantity,
              },
            },
            data: {
              quantity: {
                increment: change.signedQuantity,
              },
            },
          });

    if (result.count !== 1) {
      if (change.signedQuantity > 0) {
        throw new BadRequestException('Quantity would exceed the PostgreSQL integer balance limit.');
      }

      throw new ConflictException({
        code: 'INSUFFICIENT_STOCK',
        message: 'Available quantity is less than requested quantity.',
        details: {
          available: current.quantity,
          requested: Math.abs(change.signedQuantity),
        },
      });
    }

    const balance = await tx.stockBalance.findUnique({ where });

    if (!balance) {
      throw new NotFoundException('Stock balance not found.');
    }

    return {
      warehouseId: balance.warehouseId,
      productId: balance.productId,
      quantity: balance.quantity,
    };
  }

  private balanceKey(
    warehouseId: string,
    productId: string,
  ): string {
    return `${warehouseId}:${productId}`;
  }
}
