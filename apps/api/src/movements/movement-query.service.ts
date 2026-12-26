import { BadRequestException, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma.service';
import { MovementHistoryQueryDto } from './dto/movement-history-query.dto';

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

@Injectable()
export class MovementQueryService {
  constructor(private readonly prisma: PrismaService) {}

  async list(query: MovementHistoryQueryDto, requestId: string) {
    const from = query.from ? new Date(query.from) : undefined;
    const to = query.to ? new Date(query.to) : undefined;
    if (from && to && from > to) {
      throw new BadRequestException('The from date must not be later than the to date.');
    }

    const conditions: Prisma.MovementLineWhereInput[] = [];
    if (query.product) {
      conditions.push({ product: uuidPattern.test(query.product)
        ? { id: query.product }
        : { sku: query.product } });
    }
    if (query.sku) {
      conditions.push({ product: { sku: { contains: query.sku, mode: 'insensitive' } } });
    }
    if (query.warehouse) {
      conditions.push({ warehouse: uuidPattern.test(query.warehouse)
        ? { id: query.warehouse }
        : { code: query.warehouse } });
    }
    if (from || to) {
      conditions.push({
        movement: {
          createdAt: {
            ...(from ? { gte: from } : {}),
            ...(to ? { lt: to } : {}),
          },
        },
      });
    }

    const where: Prisma.MovementLineWhereInput = conditions.length > 0 ? { AND: conditions } : {};
    const skip = (query.page - 1) * query.pageSize;
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.movementLine.findMany({
        where,
        skip,
        take: query.pageSize,
        orderBy: [{ movement: { createdAt: 'desc' } }, { movementId: 'desc' }, { id: 'desc' }],
        include: {
          movement: {
            select: {
              id: true,
              action: true,
              createdAt: true,
              reference: true,
              reason: true,
              reversalOfId: true,
              actor: { select: { id: true, email: true, role: true } },
              reversal: { select: { id: true } },
            },
          },
          product: { select: { id: true, sku: true, name: true } },
          warehouse: { select: { id: true, code: true, name: true } },
        },
      }),
      this.prisma.movementLine.count({ where }),
    ]);

    const items = rows.map((row) => ({
      movementId: row.movement.id,
      actor: row.movement.actor,
      timestamp: row.movement.createdAt,
      action: row.movement.action,
      productId: row.product.id,
      sku: row.product.sku,
      productName: row.product.name,
      warehouseId: row.warehouse.id,
      warehouseCode: row.warehouse.code,
      warehouseName: row.warehouse.name,
      signedQuantity: row.signedQuantity,
      balanceAfter: row.balanceAfter,
      reference: row.movement.reference,
      reason: row.movement.reason,
      reversalOfMovementId: row.movement.reversalOfId,
      reversalMovementId: row.movement.reversal?.id ?? null,
    }));

    return {
      requestId,
      items,
      page: query.page,
      pageSize: query.pageSize,
      total,
      totalPages: Math.ceil(total / query.pageSize),
      hasNext: skip + items.length < total,
      hasPrevious: query.page > 1,
    };
  }
}
