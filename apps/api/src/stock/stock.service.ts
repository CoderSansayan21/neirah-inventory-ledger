import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma.service';
import { StockQueryDto } from './dto/stock-query.dto';
import { PaginationDto } from '../catalogue/dto/pagination.dto';

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

interface ReconciliationRow {
  warehouseId: string;
  warehouseCode: string;
  productId: string;
  sku: string;
  productName: string;
  currentQuantity: number;
  expectedQuantity: number;
  difference: number;
}

function csvCell(value: unknown): string {
  let text = String(value ?? '');
  if (/^[=+\-@]/.test(text)) text = `'${text}`;
  if (/[",\r\n]/.test(text)) text = `"${text.replace(/"/g, '""')}"`;
  return text;
}

@Injectable()
export class StockService {
  constructor(private readonly prisma: PrismaService) {}

  private where(query: StockQueryDto): Prisma.StockBalanceWhereInput {
    const filters: Prisma.StockBalanceWhereInput[] = [];
    if (query.warehouse) {
      filters.push({ warehouse: uuidPattern.test(query.warehouse)
        ? { id: query.warehouse }
        : { code: query.warehouse } });
    }
    if (query.sku) {
      filters.push({ product: { sku: { contains: query.sku, mode: 'insensitive' } } });
    }
    if (query.lowStock === true) filters.push({ quantity: { lte: 5 } });
    if (query.lowStock === false) filters.push({ quantity: { gt: 5 } });
    return filters.length > 0 ? { AND: filters } : {};
  }

  async list(query: StockQueryDto, requestId: string) {
    const where = this.where(query);
    const skip = (query.page - 1) * query.pageSize;
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.stockBalance.findMany({
        where,
        skip,
        take: query.pageSize,
        orderBy: [{ warehouse: { code: 'asc' } }, { product: { sku: 'asc' } }],
        include: {
          product: { select: { id: true, sku: true, name: true, unit: true } },
          warehouse: { select: { id: true, code: true, name: true } },
        },
      }),
      this.prisma.stockBalance.count({ where }),
    ]);
    const items = rows.map((row) => ({
      warehouseId: row.warehouse.id,
      warehouseCode: row.warehouse.code,
      warehouseName: row.warehouse.name,
      productId: row.product.id,
      sku: row.product.sku,
      productName: row.product.name,
      unit: row.product.unit,
      quantity: row.quantity,
      lowStock: row.quantity <= 5,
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

  async exportCsv(query: StockQueryDto): Promise<string> {
    const rows = await this.prisma.stockBalance.findMany({
      where: this.where(query),
      orderBy: [{ warehouse: { code: 'asc' } }, { product: { sku: 'asc' } }],
      include: {
        product: { select: { sku: true, name: true } },
        warehouse: { select: { code: true, name: true } },
      },
    });
    const output = [
      ['SKU', 'Product Name', 'Warehouse Code', 'Warehouse Name', 'Current Quantity', 'Low Stock'],
      ...rows.map((row) => [
        row.product.sku,
        row.product.name,
        row.warehouse.code,
        row.warehouse.name,
        row.quantity,
        row.quantity <= 5,
      ]),
    ];
    return `${output.map((line) => line.map(csvCell).join(',')).join('\r\n')}\r\n`;
  }

  async reconcile(query: PaginationDto, requestId: string) {
    const skip = (query.page - 1) * query.pageSize;
    const [rows, stats] = await this.prisma.$transaction([
      this.prisma.$queryRaw<ReconciliationRow[]>`
      WITH ledger AS (
        SELECT ml."warehouseId", ml."productId", COALESCE(SUM(ml."signedQuantity"), 0)::int AS "expectedQuantity"
        FROM "movement_lines" ml
        GROUP BY ml."warehouseId", ml."productId"
      )
      SELECT sb."warehouseId", w.code AS "warehouseCode", sb."productId",
             p.sku, p.name AS "productName", sb.quantity AS "currentQuantity",
             COALESCE(l."expectedQuantity", 0)::int AS "expectedQuantity",
             (sb.quantity - COALESCE(l."expectedQuantity", 0))::int AS difference
      FROM "stock_balances" sb
      JOIN "warehouses" w ON w.id = sb."warehouseId"
      JOIN "products" p ON p.id = sb."productId"
      LEFT JOIN ledger l ON l."warehouseId" = sb."warehouseId" AND l."productId" = sb."productId"
      ORDER BY w.code ASC, p.sku ASC
      OFFSET ${skip} LIMIT ${query.pageSize}
    `,
      this.prisma.$queryRaw<{ totalRows: number; mismatchCount: number }[]>`
        WITH ledger AS (
          SELECT ml."warehouseId", ml."productId", COALESCE(SUM(ml."signedQuantity"), 0)::int AS "expectedQuantity"
          FROM "movement_lines" ml
          GROUP BY ml."warehouseId", ml."productId"
        )
        SELECT COUNT(*)::int AS "totalRows",
               COUNT(*) FILTER (WHERE (sb.quantity - COALESCE(l."expectedQuantity", 0)) <> 0)::int AS "mismatchCount"
        FROM "stock_balances" sb
        LEFT JOIN ledger l ON l."warehouseId" = sb."warehouseId" AND l."productId" = sb."productId"
      `,
    ]);
    const items = rows.map((row) => ({ ...row, reconciled: row.difference === 0 }));
    const totalRows = stats[0]?.totalRows ?? 0;
    const mismatchCount = stats[0]?.mismatchCount ?? 0;
    return {
      requestId,
      items,
      page: query.page,
      pageSize: query.pageSize,
      totalRows,
      mismatchCount,
      total: totalRows,
      discrepancyCount: mismatchCount,
      totalPages: Math.ceil(totalRows / query.pageSize),
      hasNext: skip + items.length < totalRows,
      hasPrevious: query.page > 1,
      reconciled: mismatchCount === 0,
    };
  }
}
