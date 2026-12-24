import { Body, Controller, Get, Post, Query } from '@nestjs/common';
import { UserRole } from '@prisma/client';
import { Roles } from '../auth/auth.decorator';
import { CatalogueService } from './catalogue.service';
import { CreateProductDto } from './dto/create-product.dto';
import { PaginationDto } from './dto/pagination.dto';
import { ProductsQueryDto } from './dto/products-query.dto';
import { RequestId } from '../common/current-user.decorator';

@Controller()
export class CatalogueController {
  constructor(private readonly catalogueService: CatalogueService) {}

  @Get('warehouses')
  async warehouses(@Query() query: PaginationDto, @RequestId() requestId: string) {
    return { requestId, ...(await this.catalogueService.listWarehouses(query)) };
  }

  @Get('products')
  async products(@Query() query: ProductsQueryDto, @RequestId() requestId: string) {
    return { requestId, ...(await this.catalogueService.listProducts(query)) };
  }

  @Roles(UserRole.MANAGER)
  @Post('products')
  async createProduct(@Body() dto: CreateProductDto, @RequestId() requestId: string) {
    return { requestId, product: await this.catalogueService.createProduct(dto) };
  }
}
