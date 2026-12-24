import { createParamDecorator, ExecutionContext } from '@nestjs/common';
import { RequestWithId } from './request-context.middleware';
import { AuthenticatedUser } from '../auth/auth.types';

export const CurrentUser = createParamDecorator((_data: unknown, context: ExecutionContext): AuthenticatedUser => {
  const request = context.switchToHttp().getRequest<RequestWithId & { user: AuthenticatedUser }>();
  return request.user;
});

export const RequestId = createParamDecorator((_data: unknown, context: ExecutionContext): string => {
  const request = context.switchToHttp().getRequest<RequestWithId>();
  return request.requestId;
});
