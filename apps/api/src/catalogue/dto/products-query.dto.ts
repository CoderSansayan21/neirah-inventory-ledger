import { IsOptional, IsString, MaxLength } from 'class-validator';
import { PaginationDto } from './pagination.dto';

export class ProductsQueryDto extends PaginationDto {
  @IsOptional()
  @IsString()
  @MaxLength(100)
  sku?: string;
}
