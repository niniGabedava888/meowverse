import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from 'generated/prisma/client';
import { SittingRequestStatus } from 'generated/prisma/enums';
import { DatabaseService } from 'src/core/database/database.service';
import { StorageService } from 'src/core/storage/storage.service';
import { CreateSittingRequestDto } from './dto/create-sitting-request.dto';

const MAX_DAYS = 60;
const DAY_MS = 24 * 60 * 60 * 1000;

/** Statuses in which a request still "holds" its dates for the cat. */
const ACTIVE_STATUSES = [SittingRequestStatus.OPEN, SittingRequestStatus.MATCHED];

const WITH_CAT = {
  cat: { select: { id: true, name: true, photoKey: true } },
} satisfies Prisma.SittingRequestInclude;

type RequestWithCat = Prisma.SittingRequestGetPayload<{ include: typeof WITH_CAT }>;

/**
 * Turns `YYYY-MM-DD` into a Date at UTC midnight, or throws.
 * `new Date('2026-02-31')` silently becomes March 3rd, so we convert back and compare.
 */
function parseDay(value: string, field: string): Date {
  const date = new Date(`${value}T00:00:00.000Z`);
  if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value) {
    throw new BadRequestException(`${field} is not a real calendar date`);
  }
  return date;
}

@Injectable()
export class SittingRequestService {
  constructor(
    private readonly databaseService: DatabaseService,
    private readonly storageService: StorageService
  ) {}

  async create(userId: number, dto: CreateSittingRequestDto) {
    // Rule 1: you can only ask for a sitter for YOUR cat. We look the cat up with the owner in
    // the query itself, so someone else's cat and a cat that does not exist look the same (404)
    // and nobody can probe which ids exist.
    const cat = await this.databaseService.cat.findFirst({
      where: { id: dto.catId, ownerId: userId },
      select: { id: true },
    });
    if (!cat) {
      throw new NotFoundException('Cat with this ID does not exist');
    }

    // Rule 2: the dates must make sense.
    const startDate = parseDay(dto.startDate, 'startDate');
    const endDate = parseDay(dto.endDate, 'endDate');
    this.assertValidRange(startDate, endDate);

    // Rule 3: one cat cannot have two requests for overlapping days. Two ranges overlap when
    // each one starts on or before the day the other ends.
    const overlapping = await this.databaseService.sittingRequest.findFirst({
      where: {
        catId: cat.id,
        status: { in: ACTIVE_STATUSES },
        startDate: { lte: endDate },
        endDate: { gte: startDate },
      },
      select: { id: true },
    });
    if (overlapping) {
      throw new ConflictException('This cat already has a request for some of these dates');
    }

    const request = await this.databaseService.sittingRequest.create({
      data: {
        ownerId: userId,
        catId: cat.id,
        startDate,
        endDate,
        visitsPerDay: dto.visitsPerDay,
        pricePerDay: dto.pricePerDay,
        city: dto.city,
        address: dto.address,
        notes: dto.notes,
      },
      include: WITH_CAT,
    });
    return this.toResponse(request);
  }

  async findMine(userId: number) {
    const requests = await this.databaseService.sittingRequest.findMany({
      where: { ownerId: userId },
      include: WITH_CAT,
      orderBy: { createdAt: 'desc' },
    });
    return Promise.all(requests.map((request) => this.toResponse(request)));
  }

  async findMineById(userId: number, id: number) {
    return this.toResponse(await this.getOwned(userId, id));
  }

  async cancel(userId: number, id: number) {
    const request = await this.getOwned(userId, id);
    if (request.status !== SittingRequestStatus.OPEN) {
      throw new ConflictException('Only open requests can be cancelled');
    }

    // The `status: OPEN` in the WHERE makes this safe if two cancels (or a cancel and an
    // acceptance) arrive at the same moment: only one of them can change the row.
    const { count } = await this.databaseService.sittingRequest.updateMany({
      where: { id, ownerId: userId, status: SittingRequestStatus.OPEN },
      data: { status: SittingRequestStatus.CANCELLED },
    });
    if (count === 0) {
      throw new ConflictException('Only open requests can be cancelled');
    }

    return this.findMineById(userId, id);
  }

  private async getOwned(userId: number, id: number) {
    const request = await this.databaseService.sittingRequest.findFirst({
      where: { id, ownerId: userId },
      include: WITH_CAT,
    });
    if (!request) {
      throw new NotFoundException('Sitting request does not exist');
    }
    return request;
  }

  private assertValidRange(startDate: Date, endDate: Date) {
    // One day of slack: "today" in UTC can still be yesterday for someone east of Greenwich.
    const earliest = new Date(Math.floor(Date.now() / DAY_MS) * DAY_MS - DAY_MS);
    if (startDate < earliest) {
      throw new BadRequestException('startDate cannot be in the past');
    }
    if (endDate < startDate) {
      throw new BadRequestException('endDate must be on or after startDate');
    }
    const days = (endDate.getTime() - startDate.getTime()) / DAY_MS + 1;
    if (days > MAX_DAYS) {
      throw new BadRequestException(`A request can cover at most ${MAX_DAYS} days`);
    }
  }

  /** Plain dates (`YYYY-MM-DD`), a number for the price, and a signed photo URL instead of the key. */
  private async toResponse(request: RequestWithCat) {
    const { cat, startDate, endDate, pricePerDay, ...rest } = request;
    const { photoKey, ...catRest } = cat;
    return {
      ...rest,
      startDate: startDate.toISOString().slice(0, 10),
      endDate: endDate.toISOString().slice(0, 10),
      pricePerDay: Number(pricePerDay),
      cat: { ...catRest, photoUrl: await this.storageService.getDownloadUrl(photoKey) },
    };
  }
}
