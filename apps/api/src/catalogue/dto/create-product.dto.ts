import { IsString, Matches, MaxLength, MinLength } from 'class-validator';

export class CreateProductDto {
  @IsString()
  @MinLength(1)
  @MaxLength(100)
  @Matches(/\S/, { message: 'sku must not be blank.' })
  sku!: string;

  @IsString()
  @MinLength(1)
  @MaxLength(200)
  @Matches(/\S/, { message: 'name must not be blank.' })
  name!: string;

  @IsString()
  @MinLength(1)
  @MaxLength(50)
  @Matches(/\S/, { message: 'unit must not be blank.' })
  unit!: string;
}
