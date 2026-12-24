import { UserRole } from '@prisma/client';

export interface AuthenticatedUser {
  sub: string;
  email: string;
  role: UserRole;
}

export interface JwtClaims extends AuthenticatedUser {
  iat: number;
  exp: number;
}
