import { Transform } from 'class-transformer';
import { Allow, IsInt, IsNotEmpty, IsOptional, IsString, IsUUID, Max, Min } from 'class-validator';

export const MAX_MOVEMENT_QUANTITY = 2_147_483_647;

function trimString(value: unknown): unknown {
  return typeof value === 'string' ? value.trim() : value;
}

export class MovementDto {
  @IsUUID()
  requestId!: string;

  @IsUUID()
  productId!: string;

  @IsInt()
  @Min(1)
  @Max(MAX_MOVEMENT_QUANTITY)
  quantity!: number;

  @Transform(({ value }) => trimString(value))
  @IsString()
  @IsNotEmpty()
  reference!: string;

  @Transform(({ value }) => trimString(value))
  @IsString()
  @IsNotEmpty()
  reason!: string;
}

export class ReceiveMovementDto extends MovementDto {
  @IsUUID()
  warehouseId!: string;
}

export class IssueMovementDto extends MovementDto {
  @IsUUID()
  warehouseId!: string;
}

export class TransferMovementDto extends MovementDto {
  @IsUUID()
  sourceWarehouseId!: string;

  @IsUUID()
  destinationWarehouseId!: string;
}

export enum AdjustmentDirection {
  INCREASE = 'INCREASE',
  DECREASE = 'DECREASE',
}

export class AdjustmentMovementDto extends MovementDto {
  @Allow()
  warehouseId!: string;

  @Allow()
  direction?: AdjustmentDirection;

  @IsOptional()
  @IsUUID()
  reversalOfMovementId?: string;
}
