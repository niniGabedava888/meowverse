import {
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from 'generated/prisma/client';
import { ApplicationStatus, NotificationType, SittingRequestStatus } from 'generated/prisma/enums';
import { DAY_MS, startOfTodayUtc } from 'src/common/dates';
import { DatabaseService } from 'src/core/database/database.service';
import { StorageService } from 'src/core/storage/storage.service';
import { AcceptApplicationDto } from './dto/accept-application.dto';
import { CreateApplicationDto } from './dto/create-application.dto';
import { CreateOfferDto } from './dto/create-offer.dto';

type Role = 'SITTER' | 'OWNER';

/** How long after the last day the sitter can still see the address. */
const CARE_ACCESS_DAYS = 2;

/** Everything a view of an application needs. Offers come oldest first, so the last one is the current terms. */
const INCLUDE = {
  offers: { orderBy: { id: 'asc' } },
  sitter: {
    select: {
      name: true,
      surname: true,
      profilePhotoKey: true,
      sitterProfile: { select: { bio: true, city: true, experienceInYears: true } },
    },
  },
  request: {
    select: {
      id: true,
      ownerId: true,
      city: true,
      startDate: true,
      endDate: true,
      status: true,
      pricePerDay: true,
      visitsPerDay: true,
      cat: { select: { name: true, photoKey: true } },
      owner: { select: { name: true, profilePhotoKey: true } },
    },
  },
} satisfies Prisma.ApplicationInclude;

type ApplicationRow = Prisma.ApplicationGetPayload<{ include: typeof INCLUDE }>;
type OfferRow = ApplicationRow['offers'][number];

type LockedRequest = {
  id: number;
  ownerId: number;
  status: SittingRequestStatus;
  endDate: Date;
  pricePerDay: Prisma.Decimal;
  visitsPerDay: number;
};

@Injectable()
export class ApplicationService {
  constructor(
    private readonly databaseService: DatabaseService,
    private readonly storageService: StorageService
  ) {}

  /** The sitter's own applications, newest first. */
  async findMine(sitterId: number) {
    const rows = await this.databaseService.application.findMany({
      where: { sitterId },
      include: INCLUDE,
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
    return Promise.all(rows.map((row) => this.toView(row, sitterId, false)));
  }

  /** The owner's inbox for one request. Open negotiations first, then the rest, newest first. */
  async findForRequest(ownerId: number, requestId: number) {
    const request = await this.databaseService.sittingRequest.findFirst({
      where: { id: requestId, ownerId },
      select: { id: true },
    });
    if (!request) {
      throw new NotFoundException('Sitting request does not exist');
    }

    const rows = await this.databaseService.application.findMany({
      where: { requestId },
      include: INCLUDE,
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
    rows.sort(
      (a, b) =>
        Number(b.status === ApplicationStatus.PENDING) -
        Number(a.status === ApplicationStatus.PENDING)
    );
    return Promise.all(rows.map((row) => this.toView(row, ownerId, false)));
  }

  /** One application with its whole offer history. Only its two parties can see it. */
  async findOne(userId: number, id: number) {
    const row = await this.databaseService.application.findFirst({
      where: this.partyWhere(id, userId),
      include: INCLUDE,
    });
    if (!row) {
      throw new NotFoundException('Application does not exist');
    }
    return this.toView(row, userId, true);
  }

  /**
   * The private details: where to go and how to look after the cat. Only after acceptance, for
   * the owner, and for the sitter until CARE_ACCESS_DAYS after the last day.
   */
  async findCareDetails(userId: number, id: number) {
    // The earliest endDate that still lets the sitter in.
    const earliestEndDate = new Date(startOfTodayUtc().getTime() - CARE_ACCESS_DAYS * DAY_MS);

    // The whole rule lives in `where`: a row the user may not see is never even loaded.
    const row = await this.databaseService.application.findFirst({
      where: {
        id,
        status: ApplicationStatus.ACCEPTED,
        OR: [
          { request: { ownerId: userId } },
          { sitterId: userId, request: { endDate: { gte: earliestEndDate } } },
        ],
      },
      // Each field by name, so a private column added later is not exposed by accident.
      select: {
        sitter: { select: { name: true, phone: true } },
        request: {
          select: {
            owner: { select: { name: true, phone: true } },
            address: true,
            notes: true,
            cat: {
              select: {
                feedingInstructions: true,
                medication: true,
                temperament: true,
                vetName: true,
                vetPhone: true,
              },
            },
          },
        },
      },
    });
    if (!row) {
      throw new NotFoundException('Application does not exist');
    }

    const { address, notes, cat, owner } = row.request;
    return { address, notes, cat, owner, sitter: row.sitter };
  }

  async apply(sitterId: number, requestId: number, dto: CreateApplicationDto) {
    let applicationId: number;
    try {
      applicationId = await this.databaseService.$transaction(async (tx) => {
        // FOR SHARE: many sitters may apply at once, but an accept or cancel (which take
        // FOR UPDATE) cannot run in between our "is it still open?" check and our insert.
        const [request] = await tx.$queryRaw<LockedRequest[]>`
          SELECT id, "ownerId", status, "endDate", "pricePerDay", "visitsPerDay"
          FROM "SittingRequest" WHERE id = ${requestId} FOR SHARE
        `;
        // Your own request answers like a missing one, exactly as in browse.
        if (!request || request.ownerId === sitterId) {
          throw new NotFoundException('Sitting request does not exist');
        }
        if (request.status !== SittingRequestStatus.OPEN) {
          throw new ConflictException('This request is no longer open');
        }
        if (request.endDate < startOfTodayUtc()) {
          throw new ConflictException('This request has already ended');
        }

        const existing = await tx.application.findUnique({
          where: { requestId_sitterId: { requestId, sitterId } },
          select: { id: true },
        });
        if (existing) {
          throw new ConflictException('You have already applied to this request');
        }

        const created = await tx.application.create({
          data: {
            requestId,
            sitterId,
            // The first offer is born together with the application, in the same insert.
            offers: {
              create: {
                authorId: sitterId,
                pricePerDay: dto.pricePerDay ?? request.pricePerDay,
                visitsPerDay: dto.visitsPerDay ?? request.visitsPerDay,
                message: dto.message,
              },
            },
          },
          select: { id: true },
        });
        await tx.notification.create({
          data: {
            userId: request.ownerId,
            type: NotificationType.APPLICATION_RECEIVED,
            applicationId: created.id,
          },
        });
        return created.id;
      });
    } catch (error) {
      // The pre-check above is for a friendly message; this is for two simultaneous applies by
      // the same sitter, which the unique index stops and we translate the same way.
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw new ConflictException('You have already applied to this request');
      }
      throw error;
    }
    return this.findOne(sitterId, applicationId);
  }

  /** A counter-offer: a NEW row; nothing is ever edited. Only on your turn. */
  async counter(userId: number, id: number, dto: CreateOfferDto) {
    await this.databaseService.$transaction(async (tx) => {
      const { sitterId, request } = await this.requireParty(tx, id, userId);
      // Only the application row is locked: two offers from the same person at once would both
      // pass the turn check below. Accept and reject lock it too, so they queue up with us. A
      // pending application implies an open request (every way of closing a request rejects its
      // pending applications in the same transaction), so no request lock is needed here.
      await this.lockApplication(tx, id);

      const app = await tx.application.findUniqueOrThrow({
        where: { id },
        include: { offers: { orderBy: { id: 'asc' } }, request: { select: { endDate: true } } },
      });
      this.assertPending(app.status);
      if (app.request.endDate < startOfTodayUtc()) {
        throw new ConflictException('This request has already ended');
      }
      const latest = app.offers[app.offers.length - 1];
      if (latest.authorId === userId) {
        throw new ConflictException('Wait for the other side to respond to your latest offer');
      }

      await tx.applicationOffer.create({
        data: {
          applicationId: id,
          authorId: userId,
          pricePerDay: dto.pricePerDay,
          visitsPerDay: dto.visitsPerDay,
          message: dto.message,
        },
      });
      await tx.notification.create({
        data: {
          userId: userId === sitterId ? request.ownerId : sitterId,
          type: NotificationType.COUNTER_OFFER,
          applicationId: id,
        },
      });
    });
    return this.findOne(userId, id);
  }

  /**
   * Agree to the other side's latest offer. One transaction does all of it or none of it:
   * this application becomes ACCEPTED, the request becomes MATCHED, and every other pending
   * application for the request is rejected.
   */
  async accept(userId: number, id: number, dto: AcceptApplicationDto) {
    await this.databaseService.$transaction(async (tx) => {
      const { requestId, sitterId, request } = await this.requireParty(tx, id, userId);

      // Serialises with every other accept, cancel, edit and apply on this request.
      await tx.$queryRaw`SELECT id FROM "SittingRequest" WHERE id = ${requestId} FOR UPDATE`;
      await this.lockApplication(tx, id);

      // Read AFTER the locks: anything read earlier could be out of date by now.
      const app = await tx.application.findUniqueOrThrow({
        where: { id },
        include: {
          offers: { orderBy: { id: 'asc' } },
          request: { select: { status: true } },
        },
      });
      this.assertPending(app.status);
      if (app.request.status !== SittingRequestStatus.OPEN) {
        throw new ConflictException('This request is no longer open');
      }
      const latest = app.offers[app.offers.length - 1];
      if (latest.id !== dto.offerId) {
        throw new ConflictException('The offer has changed. Review the latest terms first.');
      }
      if (latest.authorId === userId) {
        throw new ConflictException('You cannot accept your own offer. Wait for the other side.');
      }

      await tx.application.update({
        where: { id },
        data: { status: ApplicationStatus.ACCEPTED, acceptedOfferId: latest.id },
      });
      const matched = await tx.sittingRequest.updateMany({
        where: { id: requestId, status: SittingRequestStatus.OPEN },
        data: { status: SittingRequestStatus.MATCHED },
      });
      if (matched.count === 0) {
        throw new ConflictException('This request is no longer open');
      }
      // `updateManyAndReturn` hands back exactly the rows it changed, so only people who were
      // really turned down get told.
      const others = await tx.application.updateManyAndReturn({
        where: { requestId, id: { not: id }, status: ApplicationStatus.PENDING },
        data: { status: ApplicationStatus.REJECTED },
        select: { id: true, sitterId: true },
      });
      await tx.notification.createMany({
        data: [
          {
            userId: userId === sitterId ? request.ownerId : sitterId,
            type: NotificationType.APPLICATION_ACCEPTED,
            applicationId: id,
          },
          ...others.map((other) => ({
            userId: other.sitterId,
            type: NotificationType.APPLICATION_REJECTED,
            applicationId: other.id,
          })),
        ],
      });
    });
    return this.findOne(userId, id);
  }

  /** The owner turns an application down. */
  async reject(userId: number, id: number) {
    await this.finish(userId, id, 'OWNER', ApplicationStatus.REJECTED);
    return this.findOne(userId, id);
  }

  /** The sitter pulls out. */
  async withdraw(userId: number, id: number) {
    await this.finish(userId, id, 'SITTER', ApplicationStatus.WITHDRAWN);
    return this.findOne(userId, id);
  }

  // ---------------------------------------------------------------------------------------------
  // Helpers
  // ---------------------------------------------------------------------------------------------

  /** Reject or withdraw: both just end a pending application, they differ only in who may do it. */
  private async finish(userId: number, id: number, allowed: Role, to: ApplicationStatus) {
    await this.databaseService.$transaction(async (tx) => {
      const { sitterId, request } = await this.requireParty(tx, id, userId);
      const role: Role = sitterId === userId ? 'SITTER' : 'OWNER';
      if (role !== allowed) {
        throw new ForbiddenException(
          allowed === 'OWNER'
            ? 'Only the request owner can reject an application'
            : 'Only the sitter can withdraw an application'
        );
      }

      await this.lockApplication(tx, id);
      const app = await tx.application.findUniqueOrThrow({
        where: { id },
        select: { status: true },
      });
      this.assertPending(app.status);
      await tx.application.update({ where: { id }, data: { status: to } });
      await tx.notification.create({
        data: {
          userId: role === 'OWNER' ? sitterId : request.ownerId,
          type:
            to === ApplicationStatus.REJECTED
              ? NotificationType.APPLICATION_REJECTED
              : NotificationType.APPLICATION_WITHDRAWN,
          applicationId: id,
        },
      });
    });
  }

  /** Matches the application only if the user is the sitter or the owner of its request. */
  private partyWhere(id: number, userId: number): Prisma.ApplicationWhereInput {
    return { id, OR: [{ sitterId: userId }, { request: { ownerId: userId } }] };
  }

  /** 404 for anyone who is not a party: strangers cannot tell an application exists. */
  private async requireParty(tx: Prisma.TransactionClient, id: number, userId: number) {
    const app = await tx.application.findFirst({
      where: this.partyWhere(id, userId),
      select: { requestId: true, sitterId: true, request: { select: { ownerId: true } } },
    });
    if (!app) {
      throw new NotFoundException('Application does not exist');
    }
    return app;
  }

  private async lockApplication(tx: Prisma.TransactionClient, id: number) {
    await tx.$queryRaw`SELECT id FROM "Application" WHERE id = ${id} FOR UPDATE`;
  }

  private assertPending(status: ApplicationStatus) {
    if (status !== ApplicationStatus.PENDING) {
      throw new ConflictException('This application is no longer open for negotiation');
    }
  }

  /**
   * What the client sees. `viewerRole` and `turn` are computed here so the frontend never has to
   * work out "whose move is it?" from raw ids. Private request details (address, coordinates,
   * notes, medication) are NOT here: they belong to the booking in the next phase.
   */
  private async toView(row: ApplicationRow, viewerId: number, withHistory: boolean) {
    const latest = row.offers[row.offers.length - 1];
    const roleOf = (authorId: number): Role => (authorId === row.sitterId ? 'SITTER' : 'OWNER');
    const offerView = (offer: OfferRow) => ({
      id: offer.id,
      by: roleOf(offer.authorId),
      pricePerDay: Number(offer.pricePerDay),
      visitsPerDay: offer.visitsPerDay,
      message: offer.message,
      createdAt: offer.createdAt,
    });

    const [catPhoto, sitterPhoto, ownerPhoto] = await Promise.all([
      this.storageService.getDownloadUrl(row.request.cat.photoKey),
      this.storageService.getDownloadUrl(row.sitter.profilePhotoKey),
      this.storageService.getDownloadUrl(row.request.owner.profilePhotoKey),
    ]);

    return {
      id: row.id,
      status: row.status,
      requestId: row.requestId,
      viewerRole: roleOf(viewerId),
      // Whose move it is. After an offer by the sitter it is the owner's, and the other way round.
      turn:
        row.status === ApplicationStatus.PENDING
          ? roleOf(latest.authorId) === 'SITTER'
            ? 'OWNER'
            : 'SITTER'
          : null,
      currentOffer: offerView(latest),
      acceptedOfferId: row.acceptedOfferId,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
      request: {
        id: row.request.id,
        status: row.request.status,
        city: row.request.city,
        startDate: row.request.startDate.toISOString().slice(0, 10),
        endDate: row.request.endDate.toISOString().slice(0, 10),
        askingPricePerDay: Number(row.request.pricePerDay),
        askingVisitsPerDay: row.request.visitsPerDay,
        cat: { name: row.request.cat.name, photoUrl: catPhoto },
      },
      sitter: {
        name: row.sitter.name,
        surname: row.sitter.surname,
        photoUrl: sitterPhoto,
        bio: row.sitter.sitterProfile?.bio ?? null,
        city: row.sitter.sitterProfile?.city ?? null,
        experienceInYears: row.sitter.sitterProfile?.experienceInYears ?? null,
      },
      owner: { name: row.request.owner.name, photoUrl: ownerPhoto },
      ...(withHistory && { offers: row.offers.map(offerView) }),
    };
  }
}
