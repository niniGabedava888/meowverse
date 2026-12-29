import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from 'generated/prisma/client';
import { SittingRequestStatus } from 'generated/prisma/enums';
import { parseDay, startOfTodayUtc } from 'src/common/dates';
import { DatabaseService } from 'src/core/database/database.service';
import { StorageService } from 'src/core/storage/storage.service';
import { BrowseSittingRequestsDto } from './dto/browse-sitting-requests.dto';

/**
 * What a sitter may see about a request they are NOT (yet) part of.
 *
 * These are allow-lists on purpose: a field is public only if it is named here. If someone adds a
 * column to the model later (say `accessCode`), it stays hidden until it is added to this list.
 * Deliberately left out until a sitter is accepted: address, coordinates, notes, the owner's surname, email and
 * id, and the cat's medication and vet details.
 */
const LIST_SELECT = {
  id: true,
  startDate: true,
  endDate: true,
  visitsPerDay: true,
  pricePerDay: true,
  city: true,
  timeWindows: true,
  cat: {
    select: { name: true, breed: true, birthDate: true, sex: true, photoKey: true },
  },
  owner: { select: { name: true, profilePhotoKey: true } },
} satisfies Prisma.SittingRequestSelect;

const DETAIL_SELECT = {
  ...LIST_SELECT,
  cat: {
    select: {
      ...LIST_SELECT.cat.select,
      temperament: true,
      description: true,
      feedingInstructions: true,
    },
  },
} satisfies Prisma.SittingRequestSelect;

type ListRow = Prisma.SittingRequestGetPayload<{ select: typeof LIST_SELECT }>;

@Injectable()
export class SittingRequestBrowseService {
  constructor(
    private readonly databaseService: DatabaseService,
    private readonly storageService: StorageService
  ) {}

  async browse(userId: number, query: BrowseSittingRequestsDto) {
    const { city, from, to, minPrice, page, limit } = query;

    const fromDate = from ? parseDay(from, 'from') : undefined;
    const toDate = to ? parseDay(to, 'to') : undefined;
    if (fromDate && toDate && toDate < fromDate) {
      throw new BadRequestException('to must be on or after from');
    }

    const where: Prisma.SittingRequestWhereInput = {
      ...this.visibleToSitter(userId),
      AND: [
        // Overlap with the sitter's window: the request ends on/after `from` and starts on/before `to`.
        ...(fromDate ? [{ endDate: { gte: fromDate } }] : []),
        ...(toDate ? [{ startDate: { lte: toDate } }] : []),
        ...(city ? [{ city: { contains: city, mode: 'insensitive' as const } }] : []),
        ...(minPrice !== undefined ? [{ pricePerDay: { gte: minPrice } }] : []),
      ],
    };

    const [total, rows] = await this.databaseService.$transaction([
      this.databaseService.sittingRequest.count({ where }),
      this.databaseService.sittingRequest.findMany({
        where,
        select: LIST_SELECT,
        // Soonest first; the id keeps the order stable when two requests start on the same day.
        orderBy: [{ startDate: 'asc' }, { id: 'asc' }],
        skip: (page - 1) * limit,
        take: limit,
      }),
    ]);

    // One extra query for the whole page (not one per row): which of these did I already apply to?
    const applied = await this.databaseService.application.findMany({
      where: { sitterId: userId, requestId: { in: rows.map((row) => row.id) } },
      select: { id: true, requestId: true, status: true },
    });
    const myApplication = new Map(
      applied.map((a) => [a.requestId, { id: a.id, status: a.status }])
    );

    return {
      items: await Promise.all(
        rows.map(async (row) => ({
          ...(await this.toResponse(row)),
          myApplication: myApplication.get(row.id) ?? null,
        }))
      ),
      total,
      page,
      limit,
      totalPages: Math.max(1, Math.ceil(total / limit)),
    };
  }

  async findOne(userId: number, id: number) {
    const row = await this.databaseService.sittingRequest.findFirst({
      where: { id, ...this.visibleToSitter(userId) },
      select: DETAIL_SELECT,
    });
    // Closed, cancelled, already ended, your own, or not there at all: the same answer for all.
    if (!row) {
      throw new NotFoundException('Sitting request does not exist');
    }
    const mine = await this.databaseService.application.findUnique({
      where: { requestId_sitterId: { requestId: id, sitterId: userId } },
      select: { id: true, status: true },
    });
    return { ...(await this.toResponse(row)), myApplication: mine };
  }

  /** The one place that decides which requests a sitter may see. */
  private visibleToSitter(userId: number): Prisma.SittingRequestWhereInput {
    return {
      status: SittingRequestStatus.OPEN,
      ownerId: { not: userId },
      endDate: { gte: startOfTodayUtc() },
    };
  }

  /**
   * Plain dates, a number price and signed photo URLs instead of storage keys. Generic so the
   * detail rows keep their extra cat fields (temperament and so on) in the result type.
   */
  private async toResponse<R extends ListRow>(row: R) {
    const { cat, owner, startDate, endDate, pricePerDay, ...rest } = row;
    const { photoKey, ...catRest } = cat;
    const { profilePhotoKey, ...ownerRest } = owner;
    return {
      ...rest,
      startDate: startDate.toISOString().slice(0, 10),
      endDate: endDate.toISOString().slice(0, 10),
      pricePerDay: Number(pricePerDay),
      cat: { ...catRest, photoUrl: await this.storageService.getDownloadUrl(photoKey) },
      owner: { ...ownerRest, photoUrl: await this.storageService.getDownloadUrl(profilePhotoKey) },
    };
  }
}
