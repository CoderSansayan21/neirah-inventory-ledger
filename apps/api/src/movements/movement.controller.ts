import { Body, Controller, Get, Post, Query } from '@nestjs/common';
import { UserRole } from '@prisma/client';
import { Roles } from '../auth/auth.decorator';
import { CurrentUser } from '../common/current-user.decorator';
import { AuthenticatedUser } from '../auth/auth.types';
import { MovementService } from './movement.service';
import { AdjustmentMovementDto, IssueMovementDto, ReceiveMovementDto, TransferMovementDto } from './dto/movement.dto';
import { MovementQueryService } from './movement-query.service';
import { MovementHistoryQueryDto } from './dto/movement-history-query.dto';
import { RequestId } from '../common/current-user.decorator';

@Controller('movements')
export class MovementController {
  constructor(
    private readonly movementService: MovementService,
    private readonly movementQueryService: MovementQueryService,
  ) {}

  @Get()
  history(@Query() query: MovementHistoryQueryDto, @RequestId() requestId: string) {
    return this.movementQueryService.list(query, requestId);
  }

  @Roles(UserRole.STAFF, UserRole.MANAGER)
  @Post('receive')
  receive(@Body() dto: ReceiveMovementDto, @CurrentUser() actor: AuthenticatedUser) {
    return this.movementService.receive(dto, actor);
  }

  @Roles(UserRole.STAFF, UserRole.MANAGER)
  @Post('issue')
  issue(@Body() dto: IssueMovementDto, @CurrentUser() actor: AuthenticatedUser) {
    return this.movementService.issue(dto, actor);
  }

  @Roles(UserRole.STAFF, UserRole.MANAGER)
  @Post('transfer')
  transfer(@Body() dto: TransferMovementDto, @CurrentUser() actor: AuthenticatedUser) {
    return this.movementService.transfer(dto, actor);
  }

  @Roles(UserRole.MANAGER)
  @Post('adjust')
  adjust(@Body() dto: AdjustmentMovementDto, @CurrentUser() actor: AuthenticatedUser) {
    return this.movementService.adjust(dto, actor);
  }
}
