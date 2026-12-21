import { Body, Controller, HttpCode, HttpStatus, Post } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { Public } from 'src/common/decorators/public.decorator';
import { AuthService } from './auth.service';
import { LoginRequestDto } from './dto/login-request.dto';
import { RefreshRequestDto } from './dto/refresh-request.dto';
import { RegisterRequestDto } from './dto/register-request.dto';

/** Stricter than the app-wide limit: these endpoints are what password guessing targets. */
const AUTH_LIMIT = { default: { limit: 10, ttl: 60_000 } };

@Public()
@Throttle(AUTH_LIMIT)
@Controller('auth')
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  @Post('login')
  async login(@Body() requestBody: LoginRequestDto) {
    return this.authService.login(requestBody);
  }

  @Post('register')
  async register(@Body() requestBody: RegisterRequestDto) {
    return this.authService.register(requestBody);
  }

  @Post('refresh')
  @HttpCode(HttpStatus.OK)
  async refresh(@Body() requestBody: RefreshRequestDto) {
    return this.authService.refresh(requestBody);
  }

  @Post('logout')
  @HttpCode(HttpStatus.NO_CONTENT)
  async logout(@Body() requestBody: RefreshRequestDto) {
    await this.authService.logout(requestBody);
  }
}
