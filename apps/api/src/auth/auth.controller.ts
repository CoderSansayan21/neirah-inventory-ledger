import { Body, Controller, Get, Post } from '@nestjs/common';
import { AuthService } from './auth.service';
import { Public } from './auth.decorator';
import { LoginDto } from './dto/login.dto';
import { CurrentUser, RequestId } from '../common/current-user.decorator';
import { AuthenticatedUser } from './auth.types';

@Controller('auth')
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  @Public()
  @Post('login')
  async login(@Body() dto: LoginDto, @RequestId() requestId: string) {
    return { requestId, ...(await this.authService.login(dto.email, dto.password)) };
  }

  @Get('me')
  async me(@CurrentUser() user: AuthenticatedUser, @RequestId() requestId: string) {
    return { requestId, user: await this.authService.currentUser(user.sub) };
  }
}
