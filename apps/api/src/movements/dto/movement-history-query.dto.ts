import { IsDateString, IsOptional, IsString } from 'class-validator';
import { PaginationDto } from '../../catalogue/dto/pagination.dto';

export class MovementHistoryQueryDto extends PaginationDto {
  @IsOptional()
  @IsString()
  product?: string;

  @IsOptional()
  @IsString()
  sku?: string;

  @IsOptional()
  @IsString()
  warehouse?: string;

  @IsOptional()
  @IsDateString()
  from?: string;

  @IsOptional()
  @IsDateString()
  to?: string;

}
