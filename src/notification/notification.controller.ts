import { Controller, Get, HttpCode, HttpStatus, Param, ParseIntPipe, Post } from '@nestjs/common';
import { CurrentUser } from 'src/common/decorators/current-user.decorator';
import { NotificationService } from './notification.service';

type AuthUser = { id: number };

@Controller()
export class NotificationController {
  constructor(private readonly notificationService: NotificationService) {}

  @Get('notifications')
  findMine(@CurrentUser() user: AuthUser) {
    return this.notificationService.findMine(user.id);
  }

  @Post('notifications/:id/read')
  @HttpCode(HttpStatus.NO_CONTENT)
  markRead(@CurrentUser() user: AuthUser, @Param('id', ParseIntPipe) id: number) {
    return this.notificationService.markRead(user.id, id);
  }

  /** Opening an application counts as having seen everything about it. */
  @Post('applications/:applicationId/notifications/read')
  @HttpCode(HttpStatus.NO_CONTENT)
  markApplicationRead(
    @CurrentUser() user: AuthUser,
    @Param('applicationId', ParseIntPipe) applicationId: number
  ) {
    return this.notificationService.markApplicationRead(user.id, applicationId);
  }
}
