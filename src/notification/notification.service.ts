import { Injectable } from '@nestjs/common';
import { DatabaseService } from 'src/core/database/database.service';

const PAGE_SIZE = 20;

@Injectable()
export class NotificationService {
  constructor(private readonly databaseService: DatabaseService) {}

  /** The newest few, plus how many are unread in total (which can be more than are listed). */
  async findMine(userId: number) {
    const [rows, unread] = await Promise.all([
      this.databaseService.notification.findMany({
        where: { userId },
        orderBy: { id: 'desc' },
        take: PAGE_SIZE,
        include: {
          application: {
            select: {
              sitterId: true,
              sitter: { select: { name: true } },
              request: {
                select: { owner: { select: { name: true } }, cat: { select: { name: true } } },
              },
            },
          },
        },
      }),
      this.databaseService.notification.count({ where: { userId, readAt: null } }),
    ]);

    return {
      unread,
      items: rows.map(({ application, ...row }) => ({
        id: row.id,
        type: row.type,
        applicationId: row.applicationId,
        read: row.readAt !== null,
        createdAt: row.createdAt,
        // The other side of the application: the one who did this.
        actorName:
          application.sitterId === userId
            ? application.request.owner.name
            : application.sitter.name,
        catName: application.request.cat.name,
      })),
    };
  }

  // `userId` in the WHERE is the ownership rule: someone else's id simply matches nothing.
  async markRead(userId: number, id: number) {
    await this.databaseService.notification.updateMany({
      where: { id, userId, readAt: null },
      data: { readAt: new Date() },
    });
  }

  async markApplicationRead(userId: number, applicationId: number) {
    await this.databaseService.notification.updateMany({
      where: { applicationId, userId, readAt: null },
      data: { readAt: new Date() },
    });
  }
}
