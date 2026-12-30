import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from 'generated/prisma/client';
import {
  ApplicationStatus,
  NotificationType,
  SittingRequestStatus,
} from 'generated/prisma/enums';
import { DAY_MS, parseDay, startOfTodayUtc } from 'src/common/dates';
import { DatabaseService } from 'src/core/database/database.service';
import { StorageService } from 'src/core/storage/storage.service';
import { CreateSittingRequestDto } from './dto/create-sitting-request.dto';
import { UpdateSittingRequestDto } from './dto/update-sitting-request.dto';

const MAX_DAYS = 60;

/** Statuses in which a request still "holds" its dates for the cat. */
const ACTIVE_STATUSES = [SittingRequestStatus.OPEN, SittingRequestStatus.MATCHED];

/** What the owner may still change once a sitter is accepted: how to get in, not the deal. */
const EDITABLE_WHEN_MATCHED: string[] = ['address', 'notes'];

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
  'address',
  'timeWindows',
  'latitude',
  'longitude',
] as const;

const WITH_CAT = {
  cat: { select: { id: true, name: true, photoKey: true } },
  // How many sitters are waiting for an answer, so the owner's list can say "2 new applicants"
  // without one extra request per row.
  _count: {
    select: { applications: { where: { status: ApplicationStatus.PENDING } } },
  },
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
   * Edit an open request (or, once matched, only its address and notes). Everything the owner may change is checked again against the values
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
      // Lock order is cat, then request. Taking the request lock also holds back new applications
      // while we count the pending ones below, so none can slip in between the check and the write.
      await tx.$queryRaw`SELECT id FROM "SittingRequest" WHERE id = ${id} FOR UPDATE`;

      const current = await tx.sittingRequest.findUniqueOrThrow({ where: { id } });
      if (current.status === SittingRequestStatus.MATCHED) {
        const locked = Object.entries(dto).some(
          ([field, value]) => value !== undefined && !EDITABLE_WHEN_MATCHED.includes(field)
        );
        if (locked) {
          throw new ConflictException(
            'A sitter has been accepted: only the address and notes can change'
          );
        }
      } else if (current.status !== SittingRequestStatus.OPEN) {
        throw new ConflictException('This request can no longer be edited');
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

      // Sitters who applied agreed to THESE dates, price and visits. Changing them under their
      // feet would make their offers mean something else, so they are frozen while anyone is
      // still negotiating. (Notes, address and time windows are free to change.)
      const changesTerms =
        (newStart !== undefined && startDate.getTime() !== current.startDate.getTime()) ||
        (newEnd !== undefined && endDate.getTime() !== current.endDate.getTime()) ||
        (rest.pricePerDay !== undefined && rest.pricePerDay !== Number(current.pricePerDay)) ||
        (rest.visitsPerDay !== undefined && rest.visitsPerDay !== current.visitsPerDay);
      if (changesTerms) {
        const pending = await tx.application.count({
          where: { requestId: id, status: ApplicationStatus.PENDING },
        });
        if (pending > 0) {
          throw new ConflictException(
            'Dates, price and visits are frozen while sitters have pending applications. Reject them first.'
          );
        }
      }

      // The status in the WHERE is a second line of defence behind the request lock above.
      const { count } = await tx.sittingRequest.updateMany({
        where: { id, ownerId: userId, status: current.status },
        data: {
          ...rest,
          ...(newStart && { startDate }),
          ...(newEnd && { endDate }),
          ...(latitude !== undefined && { latitude, longitude }),
        },
      });
      if (count === 0) {
        throw new ConflictException('This request has just changed. Reload and try again.');
      }
      return tx.sittingRequest.findUniqueOrThrow({ where: { id }, include: WITH_CAT });
    });
    return this.toResponse(request);
  }

  async cancel(userId: number, id: number) {
    await this.databaseService.$transaction(async (tx) => {
      // FOR UPDATE queues us behind (and in front of) every accept, apply and edit on this
      // request, so a cancel and an acceptance can never both win. The ownership test is in the
      // same statement, so someone else's request answers like a missing one.
      const rows = await tx.$queryRaw<{ status: SittingRequestStatus }[]>`
        SELECT status FROM "SittingRequest" WHERE id = ${id} AND "ownerId" = ${userId} FOR UPDATE
      `;
      if (rows.length === 0) {
        throw new NotFoundException('Sitting request does not exist');
      }
      if (rows[0].status !== SittingRequestStatus.OPEN) {
        throw new ConflictException('Only open requests can be cancelled');
      }

      await tx.sittingRequest.update({
        where: { id },
        data: { status: SittingRequestStatus.CANCELLED },
      });
      // Nobody should keep negotiating for a request that no longer exists. Same transaction:
      // either the request is cancelled AND its applicants are told no, or neither happened.
      const rejected = await tx.application.updateManyAndReturn({
        where: { requestId: id, status: ApplicationStatus.PENDING },
        data: { status: ApplicationStatus.REJECTED },
        select: { id: true, sitterId: true },
      });
      await tx.notification.createMany({
        data: rejected.map((application) => ({
          userId: application.sitterId,
          type: NotificationType.APPLICATION_REJECTED,
          applicationId: application.id,
        })),
      });
    });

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
    const { cat, _count, startDate, endDate, pricePerDay, latitude, longitude, ...rest } = request;
    const { photoKey, ...catRest } = cat;
    return {
      ...rest,
      startDate: startDate.toISOString().slice(0, 10),
      endDate: endDate.toISOString().slice(0, 10),
      pricePerDay: Number(pricePerDay),
      pendingApplications: _count.applications,
      latitude: latitude === null ? null : Number(latitude),
      longitude: longitude === null ? null : Number(longitude),
      cat: { ...catRest, photoUrl: await this.storageService.getDownloadUrl(photoKey) },
    };
  }
}
