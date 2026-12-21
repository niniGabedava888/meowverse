import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { DatabaseService } from 'src/core/database/database.service';
import { StorageService, UploadPurpose } from 'src/core/storage/storage.service';
import { CreateCatDto } from './dto/create-cat.dto';
import { UpdateCatDto } from './dto/update-cat.dto';

@Injectable()
export class CatService {
  constructor(
    private readonly databaseService: DatabaseService,
    private readonly storageService: StorageService
  ) {}

  async createCat(createCatRequest: CreateCatDto, userId: number) {
    const { birthDate, photoKey, ...catData } = createCatRequest;
    if (photoKey) this.storageService.assertKeyOwnedBy(photoKey, UploadPurpose.CAT_PHOTO, userId);

    const cat = await this.databaseService.cat.create({
      data: {
        ...catData,
        ...(photoKey && { photoKey }),
        ...(birthDate && { birthDate: new Date(birthDate) }),
        ownerId: userId,
      },
    });
    return this.toResponse(cat);
  }

  async getMyCats(userId: number) {
    const cats = await this.databaseService.cat.findMany({
      where: { ownerId: userId },
      orderBy: { createdAt: 'desc' },
    });
    return Promise.all(cats.map((cat) => this.toResponse(cat)));
  }

  async getMyCat(catId: number, userId: number) {
    return this.toResponse(await this.findCatById(catId, userId));
  }

  async updateCat(catId: number, userId: number, updateCatRequest: UpdateCatDto) {
    const existing = await this.findCatById(catId, userId);

    const { birthDate, photoKey, ...catData } = updateCatRequest;
    if (photoKey) this.storageService.assertKeyOwnedBy(photoKey, UploadPurpose.CAT_PHOTO, userId);

    const cat = await this.databaseService.cat.update({
      where: { id: catId },
      data: {
        ...catData,
        ...(photoKey !== undefined && { photoKey }),
        ...(birthDate !== undefined && {
          birthDate: birthDate === null ? null : new Date(birthDate),
        }),
      },
    });

    if (photoKey !== undefined && existing.photoKey && existing.photoKey !== photoKey) {
      await this.storageService.deleteObject(existing.photoKey);
    }
    return this.toResponse(cat);
  }

  async deleteCat(catId: number, userId: number) {
    await this.findCatById(catId, userId);

    // A request that is open or already matched with a sitter must not lose its cat.
    const activeRequests = await this.databaseService.sittingRequest.count({
      where: { catId, status: { in: ['OPEN', 'MATCHED'] } },
    });
    if (activeRequests > 0) {
      throw new ConflictException('This cat has an active sitting request. Cancel it first.');
    }

    // Cancelled requests are just noise once the cat is gone; completed ones are kept as history,
    // and the database then refuses the delete (see the Prisma filter) instead of erasing them.
    const [, cat] = await this.databaseService.$transaction([
      this.databaseService.sittingRequest.deleteMany({ where: { catId, status: 'CANCELLED' } }),
      this.databaseService.cat.delete({ where: { id: catId } }),
    ]);
    await this.storageService.deleteObject(cat.photoKey);
    return this.toResponse(cat);
  }

  private async findCatById(catId: number, userId: number) {
    const cat = await this.databaseService.cat.findFirst({
      where: { id: catId, ownerId: userId },
    });

    if (!cat) {
      throw new NotFoundException('Cat with this ID does not exist');
    }

    return cat;
  }

  /** Never leak the raw S3 key; expose a short-lived signed `photoUrl` instead. */
  private async toResponse<T extends { photoKey: string | null }>(cat: T) {
    const { photoKey, ...rest } = cat;
    return { ...rest, photoUrl: await this.storageService.getDownloadUrl(photoKey) };
  }
}
