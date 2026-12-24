import { Transform } from 'class-transformer';
import { IsInt, IsNotEmpty, IsString, IsUUID, Min } from 'class-validator';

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
