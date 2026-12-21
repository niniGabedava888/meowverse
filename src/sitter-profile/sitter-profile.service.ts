import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { DatabaseService } from 'src/core/database/database.service';
import { CreateSitterProfileDto } from './dto/create-sitter-profile.dto';
import { UpdateSitterProfileDto } from './dto/update-sitter-profile.dto';

@Injectable()
export class SitterProfileService {
  constructor(private readonly databaseService: DatabaseService) {}

  async createSitterProfile(createSitterProfileDto: CreateSitterProfileDto, userId: number) {
    const sitterProfile = await this.databaseService.sitterProfile.findUnique({
      where: {
        userId,
      },
    });

    if (sitterProfile) {
      throw new ConflictException('You already have sitter profile');
    }

    const created = await this.databaseService.sitterProfile.create({
      data: {
        userId,
        ...createSitterProfileDto,
      },
    });
    return this.toResponse(created);
  }

  async getMySitterProfile(userId: number) {
    return this.toResponse(await this.findSitterProfile(userId));
  }

  async updateMySitterProfile(userId: number, updateSitterProfileDto: UpdateSitterProfileDto) {
    await this.findSitterProfile(userId);

    const updated = await this.databaseService.sitterProfile.update({
      where: {
        userId,
      },
      data: {
        ...updateSitterProfileDto,
      },
    });
    return this.toResponse(updated);
  }

  private async findSitterProfile(userId: number) {
    const sitterProfile = await this.databaseService.sitterProfile.findFirst({
      where: {
        userId,
      },
    });

    if (!sitterProfile) {
      throw new NotFoundException('No such profile found');
    }

    return sitterProfile;
  }

  /** Prisma returns decimals as objects that JSON turns into strings ("20.00"); the API gives plain numbers. */
  private toResponse<T extends { hourlyRate: { toNumber(): number } | null }>(profile: T) {
    return { ...profile, hourlyRate: profile.hourlyRate ? profile.hourlyRate.toNumber() : null };
  }
}
