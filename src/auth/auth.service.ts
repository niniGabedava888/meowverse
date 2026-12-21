import { ConflictException, Injectable, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import * as argon2 from 'argon2';
import { createHash, randomBytes } from 'crypto';
import { DatabaseService } from 'src/core/database/database.service';
import { AuthResponseDto } from './dto/auth-response.dto';
import { LoginRequestDto } from './dto/login-request.dto';
import { RefreshRequestDto } from './dto/refresh-request.dto';
import { RegisterRequestDto } from './dto/register-request.dto';

const AUTH_USER_SELECT = {
  id: true,
  email: true,
  name: true,
  surname: true,
  createdAt: true,
} as const;

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * A refresh token that was already rotated is normally a sign of theft, but two browser tabs can
 * legitimately refresh at nearly the same moment. Reuse inside this window is treated as that
 * race (rejected, nothing else revoked); reuse after it revokes every session of the user.
 */
const REUSE_GRACE_MS = 10_000;

@Injectable()
export class AuthService {
  private readonly refreshTtlMs: number;

  constructor(
    private readonly databaseService: DatabaseService,
    private readonly jwtService: JwtService,
    config: ConfigService
  ) {
    this.refreshTtlMs = config.getOrThrow<number>('REFRESH_TOKEN_TTL_DAYS') * DAY_MS;
  }

  async register(requestBody: RegisterRequestDto): Promise<AuthResponseDto> {
    const { password, email, name, surname } = requestBody;

    const existing = await this.databaseService.user.findUnique({ where: { email } });
    if (existing) {
      throw new ConflictException('Email is already in use!');
    }

    const passwordHash = await argon2.hash(password);
    const user = await this.databaseService.user.create({
      data: { name, surname, email, passwordHash },
      select: AUTH_USER_SELECT,
    });

    return { ...(await this.issueTokens(user.id, user.email)), user };
  }

  async login(requestBody: LoginRequestDto): Promise<AuthResponseDto> {
    const { email, password } = requestBody;
    const found = await this.databaseService.user.findUnique({
      where: { email },
      select: { ...AUTH_USER_SELECT, passwordHash: true },
    });

    if (!found || !(await argon2.verify(found.passwordHash, password))) {
      throw new UnauthorizedException('Email or password is incorrect!');
    }

    const { passwordHash, ...user } = found;
    await this.deleteStaleTokens(user.id);
    return { ...(await this.issueTokens(user.id, user.email)), user };
  }

  /**
   * Swaps a valid refresh token for a new access + refresh pair ("rotation"). The old refresh
   * token stops working immediately, so a stolen copy is only useful until the real user refreshes.
   */
  async refresh({ refreshToken }: RefreshRequestDto): Promise<AuthResponseDto> {
    const stored = await this.databaseService.refreshToken.findUnique({
      where: { tokenHash: this.hash(refreshToken) },
      include: { user: { select: AUTH_USER_SELECT } },
    });

    if (!stored) {
      throw new UnauthorizedException('Invalid refresh token');
    }

    if (stored.revokedAt) {
      if (Date.now() - stored.revokedAt.getTime() > REUSE_GRACE_MS) {
        await this.revokeAllForUser(stored.userId);
      }
      throw new UnauthorizedException('Refresh token has already been used');
    }

    if (stored.expiresAt.getTime() <= Date.now()) {
      throw new UnauthorizedException('Refresh token expired');
    }

    // Only one concurrent request can flip revokedAt from null; the loser gets count 0.
    const { count } = await this.databaseService.refreshToken.updateMany({
      where: { id: stored.id, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    if (count === 0) {
      throw new UnauthorizedException('Refresh token has already been used');
    }

    return { ...(await this.issueTokens(stored.user.id, stored.user.email)), user: stored.user };
  }

  /** Ends one session. Idempotent: an unknown or already revoked token is not an error. */
  async logout({ refreshToken }: RefreshRequestDto): Promise<void> {
    await this.databaseService.refreshToken.updateMany({
      where: { tokenHash: this.hash(refreshToken), revokedAt: null },
      data: { revokedAt: new Date() },
    });
  }

  private async issueTokens(userId: number, email: string) {
    const accessToken = this.jwtService.sign({ sub: userId, email });

    // Opaque random string (not a JWT): the server can revoke it, and it carries no data.
    const refreshToken = randomBytes(48).toString('base64url');
    await this.databaseService.refreshToken.create({
      data: {
        tokenHash: this.hash(refreshToken),
        userId,
        expiresAt: new Date(Date.now() + this.refreshTtlMs),
      },
    });

    return { accessToken, refreshToken };
  }

  private revokeAllForUser(userId: number) {
    return this.databaseService.refreshToken.updateMany({
      where: { userId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
  }

  /** Housekeeping on login so the table does not grow forever: drop expired and long-revoked rows. */
  private deleteStaleTokens(userId: number) {
    return this.databaseService.refreshToken.deleteMany({
      where: {
        userId,
        OR: [
          { expiresAt: { lt: new Date() } },
          { revokedAt: { lt: new Date(Date.now() - DAY_MS) } },
        ],
      },
    });
  }

  private hash(token: string) {
    return createHash('sha256').update(token).digest('hex');
  }
}
