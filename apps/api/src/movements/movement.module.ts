import { Module } from '@nestjs/common';
import { MovementController } from './movement.controller';
import { MovementService } from './movement.service';
import { MovementQueryService } from './movement-query.service';

@Module({ controllers: [MovementController], providers: [MovementService, MovementQueryService] })
export class MovementModule {}
