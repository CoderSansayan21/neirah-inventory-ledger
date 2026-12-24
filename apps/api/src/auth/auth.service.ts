import { Injectable, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { UserRole } from '@prisma/client';
import bcrypt from 'bcryptjs';

import { PrismaService } from '../prisma.service';
import { AppEnv } from '../config/env';
import { AuthenticatedUser, JwtClaims } from './auth.types';
import { durationInSeconds, signJwt, verifyJwt } from './jwt.util';

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService<AppEnv, true>,
  ) {}

  async login(
    email: string,
    password: string,
  ): Promise<{
    accessToken: string;
    expiresIn: number;
    user: AuthenticatedUser;
  }> {
    const user = await this.prisma.user.findUnique({
      where: { email: email.toLowerCase() },
    });

    if (!user || !(await bcrypt.compare(password, user.passwordHash))) {
      throw new UnauthorizedException('Invalid email or password.');
    }

    const expiresIn = durationInSeconds(
      this.config.get('JWT_EXPIRES_IN', { infer: true }),
    );

    const now = Math.floor(Date.now() / 1000);

    const claims: JwtClaims = {
      sub: user.id,
      email: user.email,
      role: user.role,
      iat: now,
      exp: now + expiresIn,
    };

    return {
      accessToken: signJwt(
        claims,
        this.config.get('JWT_SECRET', { infer: true }),
      ),
      expiresIn,
      user: this.toUser(user),
    };
  }

  verify(token: string): AuthenticatedUser {
    const claims = verifyJwt<JwtClaims>(
      token,
      this.config.get('JWT_SECRET', { infer: true }),
    );

    if (
      typeof claims.sub !== 'string' ||
      !claims.sub.trim() ||
      typeof claims.email !== 'string' ||
      !claims.email.trim() ||
      !Object.values(UserRole).includes(claims.role)
    ) {
      throw new Error('Invalid token claims.');
    }

    return {
      sub: claims.sub,
      email: claims.email,
      role: claims.role,
    };
  }

  async currentUser(userId: string): Promise<AuthenticatedUser> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
    });

    if (!user) {
      throw new UnauthorizedException(
        'Authenticated user no longer exists.',
      );
    }

    return this.toUser(user);
  }

  private toUser(user: {
    id: string;
    email: string;
    role: AuthenticatedUser['role'];
  }): AuthenticatedUser {
    return {
      sub: user.id,
      email: user.email,
      role: user.role,
    };
  }
}