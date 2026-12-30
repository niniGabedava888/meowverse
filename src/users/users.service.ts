import { Injectable, NotFoundException } from '@nestjs/common';
import { DatabaseService } from 'src/core/database/database.service';
import { StorageService, UploadPurpose } from 'src/core/storage/storage.service';
import { UpdateUserDto } from './dto/update-user.dto';

const PUBLIC_USER_FIELDS = {
  id: true,
  name: true,
  email: true,
  surname: true,
  phone: true,
  profilePhotoKey: true,
} as const;

@Injectable()
export class UsersService {
  constructor(
    private readonly databaseService: DatabaseService,
    private readonly storageService: StorageService
  ) {}

  async findUserById(id: number) {
    const user = await this.databaseService.user.findUnique({
      where: { id },
      select: PUBLIC_USER_FIELDS,
    });
    if (!user) {
      throw new NotFoundException('User does not exist');
    }

    return this.toResponse(user);
  }

  async updateUser(id: number, dto: UpdateUserDto) {
    const existing = await this.databaseService.user.findUnique({
      where: { id },
      select: { profilePhotoKey: true },
    });
    if (!existing) {
      throw new NotFoundException('User does not exist');
    }

    const { profilePhotoKey, ...profileData } = dto;
    if (profilePhotoKey) {
      this.storageService.assertKeyOwnedBy(profilePhotoKey, UploadPurpose.AVATAR, id);
    }

    const user = await this.databaseService.user.update({
      where: { id },
      data: {
        ...profileData,
        ...(profilePhotoKey !== undefined && { profilePhotoKey }),
      },
      select: PUBLIC_USER_FIELDS,
    });

    if (
      profilePhotoKey !== undefined &&
      existing.profilePhotoKey &&
      existing.profilePhotoKey !== profilePhotoKey
    ) {
      await this.storageService.deleteObject(existing.profilePhotoKey);
    }
    return this.toResponse(user);
  }

  /** Never leak the raw S3 key; expose a short-lived signed `profilePhotoUrl` instead. */
  private async toResponse<T extends { profilePhotoKey: string | null }>(user: T) {
    const { profilePhotoKey, ...rest } = user;
    return { ...rest, profilePhotoUrl: await this.storageService.getDownloadUrl(profilePhotoKey) };
  }
}
