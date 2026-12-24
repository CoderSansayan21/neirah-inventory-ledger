import { CanActivate, ExecutionContext, ForbiddenException, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { UserRole } from '@prisma/client';
import { ROLES_KEY } from './auth.decorator';
import { AuthenticatedUser } from './auth.types';
import { RequestWithId } from '../common/request-context.middleware';

@Injectable()
export class RolesGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const requiredRoles = this.reflector.getAllAndOverride<UserRole[]>(ROLES_KEY, [context.getHandler(), context.getClass()]);
    if (!requiredRoles) return true;
    const request = context.switchToHttp().getRequest<RequestWithId & { user?: AuthenticatedUser }>();
    if (!request.user || !requiredRoles.includes(request.user.role)) throw new ForbiddenException('Insufficient role.');
    return true;
  }
}
