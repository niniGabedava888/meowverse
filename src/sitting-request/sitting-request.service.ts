import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from 'generated/prisma/client';
import { SittingRequestStatus } from 'generated/prisma/enums';
import { DAY_MS, parseDay, startOfTodayUtc } from 'src/common/dates';
import { DatabaseService } from 'src/core/database/database.service';
import { StorageService } from 'src/core/storage/storage.service';
import { CreateSittingRequestDto } from './dto/create-sitting-request.dto';
import { UpdateSittingRequestDto } from './dto/update-sitting-request.dto';

const MAX_DAYS = 60;

/** Statuses in which a request still "holds" its dates for the cat. */
const ACTIVE_STATUSES = [SittingRequestStatus.OPEN, SittingRequestStatus.MATCHED];

/**
 * Columns that cannot be emptied. A PATCH body of `{ "city": null }` passes the DTO (PartialType
 * makes every field optional, and "optional" includes null), so the service refuses it instead of
 * letting the database fail with a 500.
 */
const NOT_CLEARABLE = [
  'startDate',
  'endDate',
  'visitsPerDay',
  'pricePerDay',
  'city',
  'timeWindows',
  'latitude',
  'longitude',
] as const;

const WITH_CAT = {
  cat: { select: { id: true, name: true, photoKey: true } },
} satisfies Prisma.SittingRequestInclude;

type RequestWithCat = Prisma.SittingRequestGetPayload<{ include: typeof WITH_CAT }>;

@Injectable()
export class SittingRequestService {
  constructor(
    private readonly databaseService: DatabaseService,
    private readonly storageService: StorageService
  ) {}

  async create(userId: number, dto: CreateSittingRequestDto) {
    // Cheap checks that need no database come first.
    const startDate = parseDay(dto.startDate, 'startDate');
    const endDate = parseDay(dto.endDate, 'endDate');
    this.assertValidRange(startDate, endDate, { checkNotInPast: true });
    this.assertCoordinatesTogether(dto.latitude, dto.longitude);

    const request = await this.databaseService.$transaction(async (tx) => {
      // Rule 1: you can only ask for a sitter for YOUR cat. This also locks the cat's row until
      // the transaction ends (see lockOwnCat for why that matters).
      await this.lockOwnCat(tx, dto.catId, userId);

      // Rule 3: one cat cannot have two requests for overlapping days.
      await this.assertNoOverlap(tx, dto.catId, startDate, endDate);

      return tx.sittingRequest.create({
        data: {
          ownerId: userId,
          catId: dto.catId,
          startDate,
          endDate,
          visitsPerDay: dto.visitsPerDay,
          pricePerDay: dto.pricePerDay,
          city: dto.city,
          address: dto.address,
          latitude: dto.latitude,
          longitude: dto.longitude,
          timeWindows: dto.timeWindows,
          notes: dto.notes,
        },
        include: WITH_CAT,
      });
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

  /**
   * Edit an open request. Everything the owner may change is checked again against the values
   * that stay the same: moving only `endDate` must still give a valid range with the old
   * `startDate`, and new dates must not collide with another request for the same cat.
   */
  async update(userId: number, id: number, dto: UpdateSittingRequestDto) {
    for (const field of NOT_CLEARABLE) {
      if (dto[field] === null) {
        throw new BadRequestException(`${field} cannot be removed`);
      }
    }
    const { startDate: newStart, endDate: newEnd, latitude, longitude, ...rest } = dto;
    if (latitude !== undefined || longitude !== undefined) {
      if (latitude === undefined || longitude === undefined) {
        throw new BadRequestException('latitude and longitude must be sent together');
      }
    }

    const request = await this.databaseService.$transaction(async (tx) => {
      // The cat of a request never changes, so reading it before taking the lock is safe. Then
      // lock, and only THEN read the rest: anything we read earlier could be stale by now.
      const owned = await tx.sittingRequest.findFirst({
        where: { id, ownerId: userId },
        select: { catId: true },
      });
      if (!owned) {
        throw new NotFoundException('Sitting request does not exist');
      }
      await this.lockOwnCat(tx, owned.catId, userId);

      const current = await tx.sittingRequest.findUniqueOrThrow({ where: { id } });
      if (current.status !== SittingRequestStatus.OPEN) {
        throw new ConflictException('Only open requests can be edited');
      }

      const startDate = newStart ? parseDay(newStart, 'startDate') : current.startDate;
      const endDate = newEnd ? parseDay(newEnd, 'endDate') : current.endDate;
      // Only a start date the owner just typed must be in the future. An ongoing request
      // started in the past, and changing its notes must not fail because of that.
      this.assertValidRange(startDate, endDate, { checkNotInPast: newStart !== undefined });
      if (newStart || newEnd) {
        // `excludeId`: the request must not count as overlapping with itself.
        await this.assertNoOverlap(tx, current.catId, startDate, endDate, id);
      }

      // `status: OPEN` in the WHERE: a cancel does not take the cat lock, so it can slip in
      // between our read and this write. Then 0 rows match and we report a conflict instead of
      // quietly editing a cancelled request.
      const { count } = await tx.sittingRequest.updateMany({
        where: { id, ownerId: userId, status: SittingRequestStatus.OPEN },
        data: {
          ...rest,
          ...(newStart && { startDate }),
          ...(newEnd && { endDate }),
          ...(latitude !== undefined && { latitude, longitude }),
        },
      });
      if (count === 0) {
        throw new ConflictException('Only open requests can be edited');
      }
      return tx.sittingRequest.findUniqueOrThrow({ where: { id }, include: WITH_CAT });
    });
    return this.toResponse(request);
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

  /**
   * Checks the cat is the caller's AND locks its row until the transaction ends.
   *
   * Why lock? "Is there an overlapping request?" followed by "create one" is check-then-act. Two
   * requests arriving together can both run the check, both see nothing, and both insert. With
   * the cat's row locked, the second transaction waits here until the first has committed, so
   * its overlap check then sees the first request and refuses. The lock is on the Cat row (the
   * thing all requests for one cat compete for), not on the requests table.
   *
   * The ownership test sits in the same statement, so a cat that is someone else's and a cat
   * that does not exist both give the same 404 and nobody can probe which ids exist.
   */
  private async lockOwnCat(tx: Prisma.TransactionClient, catId: number, ownerId: number) {
    const rows = await tx.$queryRaw<{ id: number }[]>`
      SELECT id FROM "Cat" WHERE id = ${catId} AND "ownerId" = ${ownerId} FOR UPDATE
    `;
    if (rows.length === 0) {
      throw new NotFoundException('Cat with this ID does not exist');
    }
  }

  /** Two ranges overlap when each one starts on or before the day the other ends. */
  private async assertNoOverlap(
    tx: Prisma.TransactionClient,
    catId: number,
    startDate: Date,
    endDate: Date,
    excludeId?: number
  ) {
    const overlapping = await tx.sittingRequest.findFirst({
      where: {
        catId,
        status: { in: ACTIVE_STATUSES },
        startDate: { lte: endDate },
        endDate: { gte: startDate },
        ...(excludeId !== undefined && { id: { not: excludeId } }),
      },
      select: { id: true },
    });
    if (overlapping) {
      throw new ConflictException('This cat already has a request for some of these dates');
    }
  }

  private assertCoordinatesTogether(latitude?: number | null, longitude?: number | null) {
    if ((latitude == null) !== (longitude == null)) {
      throw new BadRequestException('latitude and longitude must be sent together');
    }
  }

  private assertValidRange(
    startDate: Date,
    endDate: Date,
    { checkNotInPast }: { checkNotInPast: boolean }
  ) {
    if (checkNotInPast) {
      // One day of slack: "today" in UTC can still be yesterday for someone east of Greenwich.
      const earliest = new Date(startOfTodayUtc().getTime() - DAY_MS);
      if (startDate < earliest) {
        throw new BadRequestException('startDate cannot be in the past');
      }
    }
    if (endDate < startDate) {
      throw new BadRequestException('endDate must be on or after startDate');
    }
    const days = (endDate.getTime() - startDate.getTime()) / DAY_MS + 1;
    if (days > MAX_DAYS) {
      throw new BadRequestException(`A request can cover at most ${MAX_DAYS} days`);
    }
  }

  /** Plain dates (`YYYY-MM-DD`), numbers for price and position, and a signed photo URL instead of the key. */
  private async toResponse(request: RequestWithCat) {
    const { cat, startDate, endDate, pricePerDay, latitude, longitude, ...rest } = request;
    const { photoKey, ...catRest } = cat;
    return {
      ...rest,
      startDate: startDate.toISOString().slice(0, 10),
      endDate: endDate.toISOString().slice(0, 10),
      pricePerDay: Number(pricePerDay),
      latitude: latitude === null ? null : Number(latitude),
      longitude: longitude === null ? null : Number(longitude),
      cat: { ...catRest, photoUrl: await this.storageService.getDownloadUrl(photoKey) },
    };
  }
}
