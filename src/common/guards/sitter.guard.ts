import { CanActivate, ExecutionContext, ForbiddenException, Injectable } from '@nestjs/common';
import { DatabaseService } from 'src/core/database/database.service';

/**
 * Lets a request through only if the logged-in user has an ACTIVE sitter profile.
 *
 * There are no "owner" and "sitter" account types: one account can be both, so "being a sitter"
 * is a capability, something the user has (a profile), not something they are (a role column).
 * Runs after the global AuthGuard, which has already put the user on the request.
 */
@Injectable()
export class SitterGuard implements CanActivate {
  constructor(private readonly databaseService: DatabaseService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const { user } = context.switchToHttp().getRequest<{ user: { id: number } }>();
    const profile = await this.databaseService.sitterProfile.findFirst({
      where: { userId: user.id, isActive: true },
      select: { id: true },
    });
    if (!profile) {
      throw new ForbiddenException('Create an active sitter profile before applying');
    }
    return true;
  }
}
