import { ConflictException, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma.service';
import { CreateProductDto } from './dto/create-product.dto';
import { ProductsQueryDto } from './dto/products-query.dto';
import { PaginationDto } from './dto/pagination.dto';

@Injectable()
export class CatalogueService {
  constructor(private readonly prisma: PrismaService) {}

  async listWarehouses(query: PaginationDto) {
    const skip = (query.page - 1) * query.pageSize;
    const [items, total] = await this.prisma.$transaction([
      this.prisma.warehouse.findMany({ orderBy: { code: 'asc' }, skip, take: query.pageSize }),
      this.prisma.warehouse.count(),
    ]);
    return { items, page: query.page, pageSize: query.pageSize, total };
  }

  async listProducts(query: ProductsQueryDto) {
    const skip = (query.page - 1) * query.pageSize;
    const where: Prisma.ProductWhereInput = query.sku
      ? { sku: { contains: query.sku, mode: 'insensitive' } }
      : {};
    const [items, total] = await this.prisma.$transaction([
      this.prisma.product.findMany({ where, orderBy: { sku: 'asc' }, skip, take: query.pageSize }),
      this.prisma.product.count({ where }),
    ]);
    return { items, page: query.page, pageSize: query.pageSize, total };
  }

  async createProduct(dto: CreateProductDto) {
    try {
      return await this.prisma.$transaction(async (tx) => {
        const product = await tx.product.create({ data: { sku: dto.sku.trim(), name: dto.name.trim(), unit: dto.unit.trim() } });
        const warehouses = await tx.warehouse.findMany({ select: { id: true }, orderBy: { id: 'asc' } });
        if (warehouses.length > 0) {
          await tx.stockBalance.createMany({
            data: warehouses.map((warehouse) => ({ warehouseId: warehouse.id, productId: product.id, quantity: 0 })),
          });
        }
        return {
          ...product,
          balances: warehouses.map((warehouse) => ({ warehouseId: warehouse.id, productId: product.id, quantity: 0 })),
        };
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw new ConflictException({ code: 'DUPLICATE_SKU', message: 'SKU already exists.' });
      }
      throw error;
    }
  }
}
