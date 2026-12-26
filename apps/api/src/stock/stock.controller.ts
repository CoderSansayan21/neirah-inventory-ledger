import { Controller, Get, Query, Res } from '@nestjs/common';
import { RequestId } from '../common/current-user.decorator';
import { PaginationDto } from '../catalogue/dto/pagination.dto';
import { StockQueryDto } from './dto/stock-query.dto';
import { StockService } from './stock.service';

interface HeaderResponse {
  setHeader(name: string, value: string): void;
}

@Controller('stock')
export class StockController {
  constructor(private readonly stockService: StockService) {}

  @Get('export')
  async export(@Query() query: StockQueryDto, @Res({ passthrough: true }) response: HeaderResponse) {
    response.setHeader('content-type', 'text/csv; charset=utf-8');
    response.setHeader('content-disposition', 'attachment; filename="stock.csv"');
    return this.stockService.exportCsv(query);
  }

  @Get('reconciliation')
  reconciliation(@Query() query: PaginationDto, @RequestId() requestId: string) {
    return this.stockService.reconcile(query, requestId);
  }

  @Get()
  list(@Query() query: StockQueryDto, @RequestId() requestId: string) {
    return this.stockService.list(query, requestId);
  }
}
