import { Body, Controller, Post } from '@nestjs/common';
import { UserRole } from '@prisma/client';
import { Roles } from '../auth/auth.decorator';
import { CurrentUser } from '../common/current-user.decorator';
import { AuthenticatedUser } from '../auth/auth.types';
import { MovementService } from './movement.service';
import { IssueMovementDto, ReceiveMovementDto, TransferMovementDto } from './dto/movement.dto';

@Controller('movements')
export class MovementController {
  constructor(private readonly movementService: MovementService) {}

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
}
