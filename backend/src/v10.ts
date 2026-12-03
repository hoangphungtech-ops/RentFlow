import { BadRequestException, Body, Controller, Get, Header, Param, ParseUUIDPipe, Post, Query, Req, Res, StreamableFile, UploadedFiles, UseGuards, UseInterceptors } from '@nestjs/common';
import { FileFieldsInterceptor } from '@nestjs/platform-express';
import { Prisma } from '@prisma/client';
import { createReadStream } from 'node:fs';
import sharp from 'sharp';
import type { Response } from 'express';
import { z } from 'zod';
import { actorSelect, db, passwordHash, SessionGuard, SessionRequest } from './auth';
import { imagePath, optimizeImage, UploadedImage } from './room-images';
import { allow, atomic, audit, found, id, label, leaseScope, meter, notify, parse, period, propertyRegion, propertyScope, regionCode, requireCondition } from './rules';

const managerRoles = ['OWNER', 'MANAGER', 'STAFF'] as const;
const publishedListing = { listingStatus: 'PUBLISHED' } as const;
const requestRouting = { owner: { role: 'OWNER', lockedAt: null } } as const;
const openListing = { ...publishedListing, status: 'AVAILABLE', property: requestRouting, bookingRequests: { none: { holdFlag: 1 } } } as const;
const catalogueSelect = {
  property: { select: { id: true, name: true, address: true, regionCode: true, owner: { select: { role: true, lockedAt: true, username: true } } } },
  bookingRequests: { where: { holdFlag: 1 }, select: { id: true }, take: 1 },
} satisfies Prisma.RoomSelect;
const imageSelect = { id: true, alt: true, isPrimary: true } as const;
const listingSelect = {
  id: true, roomCode: true, baseRentPrice: true, maxOccupants: true, floorArea: true, listingTitle: true, amenities: true, status: true, listingStatus: true,
  catalogueKey: true, listingFees: true, description: true, roomAddress: true,
  videos: { select: { id: true, title: true }, orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }] },
  property: { select: { name: true, address: true, regionCode: true, id: true } },
  images: { select: imageSelect, orderBy: [{ isPrimary: 'desc' }, { sortOrder: 'asc' }, { createdAt: 'asc' }] },
} satisfies Prisma.RoomSelect;
type CatalogueRoom = Prisma.RoomGetPayload<{ select: typeof listingSelect & typeof catalogueSelect }>;

function catalogueRoom({ property, bookingRequests, ...room }: CatalogueRoom) {
  const { owner, ...location } = property;
  const reserved = room.status === 'AVAILABLE' && bookingRequests.length > 0;
  const routed = owner?.role === 'OWNER' && owner.lockedAt === null;
  return {
    ...room, property: location, status: reserved ? 'RESERVED' : room.status,
    canRequest: room.status === 'AVAILABLE' && !reserved && routed,
    ownerContactPhone: routed && owner?.username === 'testchutro' ? (process.env.RENTFLOW_DEMO_OWNER_CONTACT_PHONE?.trim() || null) : null,
    awaitingAssignment: room.status === 'AVAILABLE' && !reserved && !routed,
  };
}
const bookingLinks = { room: { select: {
  id: true, roomCode: true, catalogueKey: true, listingTitle: true, baseRentPrice: true,
  property: { select: { name: true, address: true } },
  images: { select: imageSelect, orderBy: [{ isPrimary: 'desc' }, { sortOrder: 'asc' }, { createdAt: 'asc' }], take: 1 },
} } } satisfies Prisma.BookingRequestInclude;
const bookingTimeZone = 'Asia/Ho_Chi_Minh';
const requestedDate = z.union([
  z.iso.date(),
  z.iso.datetime({ local: true, precision: -1 }).refine(value => !value.endsWith('Z')),
]).refine(value => {
  const now = new Date();
  const today = new Intl.DateTimeFormat('sv-SE', { timeZone: bookingTimeZone, dateStyle: 'short' }).format(now);
  const threshold = value.includes('T')
    ? new Intl.DateTimeFormat('sv-SE', { timeZone: bookingTimeZone, dateStyle: 'short', timeStyle: 'short' }).format(now).replace(' ', 'T')
    : today;
  return value >= threshold;
}, 'Ngày giờ dự kiến không được ở trong quá khứ.')
  .transform(value => new Date((value.includes('T') ? value + ':00' : value + 'T00:00:00') + '+07:00'));


const maintenanceLinks = { lease: { select: { id: true, room: { select: { roomCode: true, propertyId: true, property: { select: { name: true } } } } } } };

async function withMaintenanceResults<T extends { id: string }>(tickets: T[]) {
  const notes = await db.audit.findMany({
    where: { action: 'MAINTENANCE_RESULT_NOTED', entityId: { in: tickets.map(ticket => ticket.id) } },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    select: { entityId: true, reason: true },
  });
  const latest = new Map(notes.map(note => [note.entityId, note.reason]));
  return tickets.map(ticket => ({ ...ticket, resultNote: latest.get(ticket.id) ?? null }));
}

@Controller('auth')
export class RentFlowRegistration {
  @Post('register')
  async register(@Body() body: unknown) {
    const input = parse(z.object({ email: z.email().max(254), fullName: label(120), password: z.string().min(12).max(128) }).strict(), body);
    return db.user.create({ data: {
      email: input.email.toLowerCase(), fullName: input.fullName, passwordHash: passwordHash(input.password), role: 'RENTER',
    }, select: { id: true, email: true } });
  }
}

@UseGuards(SessionGuard)
@Controller('v10')
export class RentFlowV10Controller {
  @Get('me')
  @Header('Cache-Control', 'private, no-store')
  me(@Req() { actor }: SessionRequest) {
    return { ...actor, portal: ({ ADMIN: 'admin', OWNER: 'owner', MANAGER: 'manager', STAFF: 'staff', ACCOUNTANT: 'accountant', RENTER: 'user' } as const)[actor.role] };
  }

  @Get('admin')
  async admin(@Req() { actor }: SessionRequest) {
    allow(actor, 'ADMIN');
    const [users, rooms, properties, applications, auditTrail, maintenance, bookings] = await Promise.all([
      db.user.findMany({ select: { ...actorSelect, lockedAt: true }, orderBy: { createdAt: 'desc' }, take: 100 }),
      db.room.findMany({ select: listingSelect, orderBy: { updatedAt: 'desc' } }),
      db.property.findMany({ select: { id: true, name: true, address: true, _count: { select: { rooms: true } } }, take: 100 }),
      db.ownerApplication.findMany({ include: { user: { select: { fullName: true, email: true } } }, orderBy: { createdAt: 'desc' }, take: 100 }),
      db.audit.findMany({ orderBy: { createdAt: 'desc' }, take: 60 }),
      db.maintenanceRequest.findMany({ select: { id: true, title: true, status: true, ...maintenanceLinks }, orderBy: { createdAt: 'desc' }, take: 50 }),
      db.bookingRequest.findMany({ select: { id: true, status: true, kind: true, room: { select: { id: true, roomCode: true, property: { select: { name: true, address: true } } } } }, orderBy: { createdAt: 'desc' }, take: 50 }),
    ]);
    return { users, rooms, properties, applications, auditTrail, maintenance, bookings };
  }

  @Post('admin/users/:id')
  async adminAccount(@Req() { actor }: SessionRequest, @Param('id', ParseUUIDPipe) userId: string, @Body() body: unknown) {
    allow(actor, 'ADMIN');
    const { locked } = parse(z.object({ locked: z.boolean() }).strict(), body);
    return atomic(async tx => {
      found(await tx.user.findFirst({ where: { id: userId, role: { not: 'ADMIN' } } }));
      await tx.user.update({ where: { id: userId }, data: { lockedAt: locked ? new Date() : null } });
      if (locked) await tx.session.deleteMany({ where: { userId } });
      await audit(tx, actor, locked ? 'ADMIN_ACCOUNT_LOCKED' : 'ADMIN_ACCOUNT_UNLOCKED', userId);
      return { locked };
    });
  }

  @Post('admin/users/:id/role')
  async adminRole(@Req() { actor }: SessionRequest, @Param('id', ParseUUIDPipe) userId: string, @Body() body: unknown) {
    allow(actor, 'ADMIN');
    const { role } = parse(z.object({ role: z.enum(['MANAGER', 'STAFF', 'ACCOUNTANT']) }).strict(), body);
    return atomic(async tx => {
      const current = found(await tx.user.findFirst({ where: { id: userId, role: { in: ['MANAGER', 'STAFF', 'ACCOUNTANT'] } } }));
      const result = await tx.user.update({ where: { id: userId }, data: { role }, select: actorSelect });
      await tx.session.deleteMany({ where: { userId } });
      await audit(tx, actor, 'ADMIN_ROLE_UPDATED', userId, current.role + ' → ' + role);
      return result;
    });
  }

  @Post('owner-applications')
  async applyOwner(@Req() { actor }: SessionRequest, @Body() body: unknown) {
    allow(actor, 'RENTER');
    const { reason } = parse(z.object({ reason: label(500) }).strict(), body);
    return db.ownerApplication.create({ data: { userId: actor.id, reason } });
  }

  @Post('admin/owner-applications/:id')
  async reviewOwner(@Req() { actor }: SessionRequest, @Param('id', ParseUUIDPipe) applicationId: string, @Body() body: unknown) {
    allow(actor, 'ADMIN');
    const { approve } = parse(z.object({ approve: z.boolean() }).strict(), body);
    return atomic(async tx => {
      const application = found(await tx.ownerApplication.findFirst({ where: { id: applicationId, status: 'PENDING', user: { role: 'RENTER', lockedAt: null } } }));
      if (approve) {
        requireCondition(await tx.tenant.count({ where: { userId: application.userId } }) === 0, 'Dùng tài khoản chủ trọ riêng khi tài khoản này đã liên kết hồ sơ thuê.');
        await tx.user.update({ where: { id: application.userId }, data: { role: 'OWNER' } });
        await tx.session.deleteMany({ where: { userId: application.userId } });
      }
      const result = await tx.ownerApplication.update({ where: { id: applicationId }, data: { status: approve ? 'APPROVED' : 'REJECTED' } });
      await audit(tx, actor, 'ADMIN_OWNER_APPLICATION_REVIEWED', applicationId, result.status);
      return result;
    });
  }

  @Post('admin/rooms/:id')
  async moderate(@Req() { actor }: SessionRequest, @Param('id', ParseUUIDPipe) roomId: string, @Body() body: unknown) {
    allow(actor, 'ADMIN');
    const { approve } = parse(z.object({ approve: z.boolean() }).strict(), body);
    return atomic(async tx => {
      found(await tx.room.findFirst({ where: { id: roomId, listingStatus: 'PENDING' } }));
      const result = await tx.room.update({ where: { id: roomId }, data: { listingStatus: approve ? 'PUBLISHED' : 'REJECTED' }, select: listingSelect });
      await audit(tx, actor, 'ADMIN_ROOM_REVIEWED', roomId, result.listingStatus);
      return result;
    });
  }

  @Get('owner/operations')
  async ownerOperations(@Req() { actor }: SessionRequest, @Query('year') requestedYear?: string, @Query('region') region?: string) {
    allow(actor, 'OWNER');
    const scope = { AND: [leaseScope(actor), { room: { property: propertyRegion(parse(regionCode.optional(), region)) } }] };
    const zone = 'Asia/Ho_Chi_Minh';
    const formatter = new Intl.DateTimeFormat('sv-SE', { timeZone: zone, year: 'numeric', month: '2-digit' });
    const [currentYear, month] = formatter.format(new Date()).split('-').map(Number);
    const year = requestedYear === undefined ? currentYear :
      parse(z.coerce.number().int().min(2000).max(currentYear), requestedYear);

const periods = Array.from({ length: 12 }, (_, index) =>
  `${year}-${String(index + 1).padStart(2, '0')}`);

const since = new Date(`${year}-01-01T00:00:00+07:00`);
const until = new Date(`${year + 1}-01-01T00:00:00+07:00`);
    const [payments, openRepairs, recent] = await Promise.all([
      db.payment.findMany({ where: { status: 'CONFIRMED', method: { not: 'DEPOSIT' }, confirmedAt: { gte: since, lt: until  }, invoice: { lease: scope } }, select: { amount: true, confirmedAt: true } }),
      db.maintenanceRequest.count({ where: { lease: scope, status: { not: 'DONE' } } }),
      db.payment.findMany({
        where: { status: { in: ['CONFIRMED', 'PENDING'] }, invoice: { lease: scope } },
        select: { id: true, status: true, amount: true, createdAt: true, confirmedAt: true, invoice: { select: { lease: { select: { room: { select: { roomCode: true } } } } } } },
        orderBy: [{ confirmedAt: 'desc' }, { createdAt: 'desc' }], take: 6,
      }),
    ]);
    const totals = new Map(periods.map(period => [period, new Prisma.Decimal(0)]));
    for (const payment of payments) {
      if (!payment.confirmedAt) continue;
      const key = formatter.format(payment.confirmedAt);
      const current = totals.get(key);
      if (current) totals.set(key, current.add(payment.amount));
    }
    const yearlyRevenue = [...totals.values()].reduce(
  (sum, value) => sum.add(value),
  new Prisma.Decimal(0)
);

return {
  year,
  currentMonth: month,
  yearlyRevenue: yearlyRevenue.toString(),
  months: periods.map(period => ({
    period,
    total: totals.get(period)
  })),
  openRepairs,
  recent
};
  }

  @Get('manager')
  async manager(@Req() { actor }: SessionRequest, @Query('region') region?: string) {
    allow(actor, ...managerRoles);
    const regionWhere = propertyRegion(parse(regionCode.optional(), region));
    const scope = { ...propertyScope(actor), ...regionWhere };
    const [rooms, bookings, maintenance] = await Promise.all([
      db.room.findMany({ where: { property: scope }, select: listingSelect, orderBy: { updatedAt: 'desc' } }),
      db.bookingRequest.findMany({ where: { archivedAt: null, room: { property: scope } }, include: { ...bookingLinks, user: { select: { fullName: true } } }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }] }),
      db.maintenanceRequest.findMany({ where: { lease: { AND: [leaseScope(actor), { room: { property: regionWhere } }] }, ...(actor.role === 'STAFF' ? { assigneeId: actor.id } : {}) }, include: maintenanceLinks, orderBy: { createdAt: 'desc' }, take: 100 }),
    ]);
    const staff = actor.role === 'STAFF' ? [] : await db.propertyAccess.findMany({
      where: { property: scope, user: { role: 'STAFF', lockedAt: null } },
      select: { propertyId: true, user: { select: { id: true, fullName: true } } },
    });
    return { rooms, bookings: actor.role === 'STAFF' ? [] : bookings, maintenance: await withMaintenanceResults(maintenance), staff };
  }

  @Post('manager/properties/:id')
  async property(@Req() { actor }: SessionRequest, @Param('id', ParseUUIDPipe) propertyId: string, @Body() body: unknown) {
    allow(actor, 'OWNER');
    const data = parse(z.object({ name: label(150), address: label(255) }).strict(), body);
    return atomic(async tx => {
      found(await tx.property.findFirst({ where: { id: propertyId, ...propertyScope(actor) } }));
      const result = await tx.property.update({ where: { id: propertyId }, data });
      await audit(tx, actor, 'PROPERTY_UPDATED', propertyId);
      return result;
    });
  }

  @Post('manager/properties/:id/bank')
  async propertyBank(@Req() { actor }: SessionRequest, @Param('id', ParseUUIDPipe) propertyId: string, @Body() body: unknown) {
    allow(actor, 'OWNER');
    const data = parse(z.object({
      bankBin: z.string().trim().regex(/^\d{6}$/, 'Mã BIN ngân hàng gồm 6 chữ số.'),
      bankAccountNo: z.string().trim().regex(/^[A-Za-z0-9]{6,25}$/, 'Số tài khoản từ 6 đến 25 ký tự.'),
      bankAccountName: label(120),
    }).strict(), body);
    return atomic(async tx => {
      found(await tx.property.findFirst({ where: { id: propertyId, ...propertyScope(actor) } }));
      const result = await tx.property.update({
        where: { id: propertyId },
        data: {
          bankBin: data.bankBin,
          bankAccountNo: data.bankAccountNo.toUpperCase(),
          bankAccountName: data.bankAccountName.toUpperCase(),
          bankNameVerified: null,
        },
      });
      await audit(tx, actor, 'PROPERTY_BANK_UPDATED', propertyId);
      return result;
    });
  }
  @Post('manager/properties/:id/inherit-bank')
  async inheritRegionBank(@Req() { actor }: SessionRequest, @Param('id', ParseUUIDPipe) propertyId: string, @Body() body: unknown) {
    allow(actor, 'OWNER');
    parse(z.object({ confirm: z.literal(true) }).strict(), body);
    return atomic(async tx => {
      const property = found(await tx.property.findFirst({
        where: { id: propertyId, ...propertyScope(actor) }, include: { region: true },
      }));
      const region = property.region;
      requireCondition(region?.bankBin && region.bankAccountNo, 'Khu vực chưa có cấu hình nhận tiền.');
      const updated = await tx.property.update({ where: { id: propertyId }, data: {
        bankBin: region.bankBin, bankAccountNo: region.bankAccountNo,
        bankAccountName: region.bankAccountName, bankNameVerified: region.bankNameVerified,
      } });
      await audit(tx, actor, 'PROPERTY_BANK_INHERITED', propertyId);
      return updated;
    });
  }

  @Post('manager/rooms/:id/listing')
  async publish(@Req() { actor }: SessionRequest, @Param('id', ParseUUIDPipe) roomId: string, @Body() body: unknown) {
    allow(actor, 'OWNER', 'MANAGER', 'STAFF');
    const { floorArea, amenities, listingTitle } = parse(z.object({ listingTitle: label(150).optional(), floorArea: z.number().min(1).max(10000).optional(), amenities: label(500).optional() }).strict(), body);
    return atomic(async tx => {
      found(await tx.room.findFirst({ where: { id: roomId, property: propertyScope(actor) } }));
      const result = await tx.room.update({ where: { id: roomId }, data: { floorArea, amenities: amenities ?? null, listingTitle, listingStatus: 'PENDING' }, select: listingSelect });
      await audit(tx, actor, 'ROOM_LISTING_SUBMITTED', roomId);
      return result;
    });
  }

  @Get('listings')
  async search(@Req() { actor }: SessionRequest, @Query() query: unknown) {
    allow(actor, 'RENTER');
    const { area, max, catalogue } = parse(z.object({ catalogue: z.literal('1').optional(), area: z.string().trim().max(120).optional(), max: z.coerce.number().int().min(0).max(9999999999).optional() }), query);
    const rooms = await db.room.findMany({
      where: {
        ...(catalogue ? publishedListing : openListing),
        property: {
          ...(catalogue ? {} : requestRouting),
          ...(area ? { OR: [{ name: { contains: area } }, { address: { contains: area } }] } : {}),
        },
        baseRentPrice: max === undefined ? undefined : { lte: max },
      },
      select: { ...listingSelect, ...catalogueSelect },
      orderBy: [...(catalogue ? [{ catalogueKey: { sort: 'asc', nulls: 'last' } } as const] : []), { updatedAt: 'desc' }, { id: 'asc' }],
    });
    return rooms.map(catalogueRoom);
  }

  @Get('listings/:id')
  async listing(@Req() { actor }: SessionRequest, @Param('id', ParseUUIDPipe) roomId: string) {
    allow(actor, 'RENTER');
    return catalogueRoom(found(await db.room.findFirst({
      where: { id: roomId, ...publishedListing },
      select: { ...listingSelect, ...catalogueSelect },
    })));
  }

  @Get('listing-photos/:room/:photo')
  async listingPhoto(@Req() { actor }: SessionRequest, @Param('room', ParseUUIDPipe) roomId: string, @Param('photo', ParseUUIDPipe) photoId: string, @Query('size') size: string | undefined, @Res({ passthrough: true }) response: Response) {
    const scope = actor.role === 'ADMIN' ? {} : actor.role === 'RENTER' ? publishedListing : { property: propertyScope(actor) };
    const image = found(await db.roomImage.findFirst({ where: { id: photoId, roomId, room: scope } }));
    response.set({ 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' });
    const source = imagePath(image.storageKey);
    if (size === 'thumb' || size === 'preview') {
      const width = size === 'thumb' ? 200 : 720;
      const resized = await sharp(source).resize({ width, withoutEnlargement: true }).webp({ quality: 76 }).toBuffer();
      return new StreamableFile(resized, { type: 'image/webp', disposition: 'inline' });
    }
    return new StreamableFile(createReadStream(source), { type: image.mimeType, disposition: 'inline' });
  }

  @Get('user')
  async user(@Req() { actor }: SessionRequest) {
    allow(actor, 'RENTER');
    const [bookings, maintenance, application] = await Promise.all([
      db.bookingRequest.findMany({ where: { userId: actor.id, archivedAt: null }, include: bookingLinks, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }] }),
      db.maintenanceRequest.findMany({ where: { userId: actor.id, lease: leaseScope(actor) }, include: maintenanceLinks, orderBy: { createdAt: 'desc' }, take: 100 }),
      db.ownerApplication.findUnique({ where: { userId: actor.id }, select: { status: true } }),
    ]);
    return { bookings, maintenance: await withMaintenanceResults(maintenance), application };
  }

  @Post('listings/:id/bookings')
  async requestRoom(@Req() { actor }: SessionRequest, @Param('id', ParseUUIDPipe) roomId: string, @Body() body: unknown) {
    allow(actor, 'RENTER');
    const data = parse(z.object({ kind: z.enum(['VIEW', 'RENT']), visitDate: requestedDate.optional(), contactPhone: z.string().trim().regex(/^0[35789][0-9]{8}$/, "Số điện thoại phải gồm 10 chữ số, đúng đầu số di động Việt Nam."), note: label(500) }).strict(), body);
    return atomic(async tx => {
      await tx.$queryRaw`SELECT id FROM Room WHERE id = ${roomId} FOR UPDATE`;
      found(await tx.room.findFirst({ where: { id: roomId, ...openListing } }));
      requireCondition(!await tx.bookingRequest.findFirst({ where: {
        roomId, userId: actor.id, kind: data.kind, status: 'PENDING', archivedAt: null,
      } }), 'Bạn đã có yêu cầu đang xử lý cho phòng này.');
      return tx.bookingRequest.create({ data: { ...data, roomId, userId: actor.id } });
    });
  }

  @Get('bookings/:id/cover')
  async bookingCover(@Req() { actor }: SessionRequest, @Param('id', ParseUUIDPipe) bookingId: string, @Res({ passthrough: true }) response: Response) {
    const scope = this.bookingConversationScope(actor);
    const booking = found(await db.bookingRequest.findFirst({
      where: { id: bookingId, ...scope },
      select: { room: { select: { images: { orderBy: [{ isPrimary: 'desc' }, { sortOrder: 'asc' }, { createdAt: 'asc' }], take: 1 } } } },
    }));
    const image = found(booking.room.images[0] ?? null);
    response.set({ 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' });
    return new StreamableFile(createReadStream(imagePath(image.storageKey)), { type: image.mimeType, disposition: 'inline' });
  }

  @Post('user/bookings/:id/cancel')
  async cancelBooking(@Req() { actor }: SessionRequest, @Param('id', ParseUUIDPipe) bookingId: string) {
    allow(actor, 'RENTER');
    return atomic(async tx => {
      const row = found(await tx.bookingRequest.findFirst({
        where: { id: bookingId, userId: actor.id, archivedAt: null, status: 'PENDING' },
        include: { room: true },
      }));
      const result = await tx.bookingRequest.update({ where: { id: bookingId }, data: { status: 'CANCELLED' } });
      await tx.notification.create({ data: {
        userId: actor.id, event: 'booking:' + bookingId + ':CANCELLED',
        message: 'Yêu cầu phòng ' + (row.room.listingTitle ?? row.room.roomCode) + ' đã được hủy.',
      } });
      await audit(tx, actor, 'BOOKING_CANCELLED', bookingId);
      return result;
    });
  }

  @Get('bookings/:id/messages')
  async bookingMessages(@Req() { actor }: SessionRequest, @Param('id', ParseUUIDPipe) bookingId: string) {
    const scope = this.bookingConversationScope(actor);
    found(await db.bookingRequest.findFirst({ where: { id: bookingId, ...scope }, select: { id: true } }));
    const messages = await db.bookingMessage.findMany({
      where: { bookingId, booking: scope },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: 100,
      select: { id: true, body: true, createdAt: true, author: { select: { fullName: true } } },
    });
    return messages.reverse();
  }

  @Post('bookings/:id/messages')
  async sendBookingMessage(@Req() { actor }: SessionRequest, @Param('id', ParseUUIDPipe) bookingId: string, @Body() body: unknown) {
    const scope = this.bookingConversationScope(actor);
    const { message } = parse(z.object({ message: label(1000) }).strict(), body);
    return atomic(async tx => {
      found(await tx.bookingRequest.findFirst({ where: { id: bookingId, ...scope }, select: { id: true } }));
      return tx.bookingMessage.create({
        data: { bookingId, authorId: actor.id, body: message },
        select: { id: true, body: true, createdAt: true, author: { select: { fullName: true } } },
      });
    });
  }

  private bookingConversationScope(actor: SessionRequest['actor']): Prisma.BookingRequestWhereInput {
    allow(actor, 'RENTER', 'OWNER', 'MANAGER');
    return { archivedAt: null, ...(actor.role === 'RENTER' ? { userId: actor.id } : { room: { property: propertyScope(actor) } }) };
  }

  @Post('manager/bookings/:id')
  async reviewBooking(@Req() { actor }: SessionRequest, @Param('id', ParseUUIDPipe) bookingId: string, @Body() body: unknown) {
    allow(actor, 'OWNER', 'MANAGER', 'STAFF');
    const { approve, response, reason } = parse(z.object({
      approve: z.boolean(), response: label(500).optional(), reason: label(500).optional(),
    }).strict().refine(value => value.approve || Boolean(value.reason), {
      path: ['reason'], message: 'Cần nhập lý do từ chối.',
    }), body);
    return atomic(async tx => {
      const row = found(await tx.bookingRequest.findFirst({ where: { id: bookingId, archivedAt: null, status: { in: approve ? ['PENDING'] : ['PENDING', 'APPROVED', 'CONFIRMED'] }, room: { property: propertyScope(actor) } }, include: { room: true } }));
      if (approve) {
        await tx.$queryRaw`SELECT id FROM Room WHERE id = ${row.roomId} FOR UPDATE`;
        found(await tx.room.findFirst({ where: { id: row.roomId, ...openListing } }));
      }
      const result = await tx.bookingRequest.update({ where: { id: bookingId }, data: { status: approve ? 'APPROVED' : 'REJECTED', holdFlag: approve && row.kind === 'RENT' ? 1 : null, reviewResponse: response, rejectionReason: approve ? null : reason } });
      await tx.notification.create({ data: {
        userId: result.userId,
        event: ['booking', bookingId, result.status].join(':'),
        message: ['Yêu cầu', result.kind === 'RENT' ? 'thuê phòng' : 'xem phòng',
          row.room.listingTitle ?? row.room.roomCode, approve ? 'đã được duyệt.' : 'đã bị từ chối.'].join(' '),
      } });
      await audit(tx, actor, 'BOOKING_REVIEWED', bookingId, result.status);
      return result;
    });
  }

  @Post('user/bookings/:id/confirm')
  async confirmBooking(@Req() { actor }: SessionRequest, @Param('id', ParseUUIDPipe) bookingId: string) {
    allow(actor, 'RENTER');
    return atomic(async tx => {
      const row = found(await tx.bookingRequest.findFirst({ where: { id: bookingId, userId: actor.id, archivedAt: null, status: 'APPROVED' }, include: { room: true } }));
      if (row.kind === 'RENT') {
        requireCondition(row.room.status === 'AVAILABLE', 'Phòng không còn trống.');
        const profile = await tx.tenant.findFirst({ where: { userId: actor.id, propertyId: row.room.propertyId } });
        if (!profile) await tx.tenant.create({ data: { propertyId: row.room.propertyId, userId: actor.id, fullName: actor.fullName } });
      }
      const result = await tx.bookingRequest.update({ where: { id: bookingId }, data: { status: 'CONFIRMED' } });
      await tx.notification.create({ data: {
        userId: actor.id, event: 'booking:' + bookingId + ':CONFIRMED',
        message: 'Yêu cầu phòng ' + (row.room.listingTitle ?? row.room.roomCode) + ' đã được xác nhận.',
      } });
      return result;
    });
  }

  @Post('user/leases/:id/maintenance')
  async maintenance(@Req() { actor }: SessionRequest, @Param('id', ParseUUIDPipe) leaseId: string, @Body() body: unknown) {
    allow(actor, 'RENTER');
    const data = parse(z.object({ title: label(120), description: label(1000) }).strict(), body);
    return atomic(async tx => {
      found(await tx.lease.findFirst({ where: { id: leaseId, status: 'ACTIVE', ...leaseScope(actor) } }));
      return tx.maintenanceRequest.create({ data: { ...data, leaseId, userId: actor.id } });
    });
  }

  @Post('manager/maintenance/:id/assign')
  async assignMaintenance(@Req() { actor }: SessionRequest, @Param('id', ParseUUIDPipe) ticketId: string, @Body() body: unknown) {
    allow(actor, 'OWNER', 'MANAGER');
    const { assigneeId } = parse(z.object({ assigneeId: id }).strict(), body);
    return atomic(async tx => {
      const ticket = found(await tx.maintenanceRequest.findFirst({ where: { id: ticketId, lease: leaseScope(actor), status: { not: 'DONE' } }, include: { lease: { select: { room: { select: { propertyId: true } } } } } }));
      found(await tx.propertyAccess.findFirst({ where: { propertyId: ticket.lease.room.propertyId, userId: assigneeId, user: { role: 'STAFF', lockedAt: null } } }));
      const result = await tx.maintenanceRequest.update({ where: { id: ticketId }, data: { assigneeId } });
      await audit(tx, actor, 'MAINTENANCE_ASSIGNED', ticketId, assigneeId);
      return result;
    });
  }

  @Post('manager/maintenance/:id')
  async maintenanceStatus(@Req() { actor }: SessionRequest, @Param('id', ParseUUIDPipe) ticketId: string, @Body() body: unknown) {
    allow(actor, 'OWNER', 'MANAGER', 'STAFF');
    const { status, resultNote } = parse(z.object({ status: z.enum(['IN_PROGRESS', 'DONE']), resultNote: label(255).optional() }).strict(), body);
    return atomic(async tx => {
      const row = found(await tx.maintenanceRequest.findFirst({ where: { id: ticketId, lease: leaseScope(actor), ...(actor.role === 'STAFF' ? { assigneeId: actor.id } : {}) } }));
      requireCondition(row.status === status || (row.status === 'OPEN' && status === 'IN_PROGRESS') || (row.status === 'IN_PROGRESS' && status === 'DONE'), 'Thứ tự cập nhật tiến độ không hợp lệ.');
      if (row.status === status) return row;
      requireCondition(!resultNote || status === 'DONE', 'Chỉ ghi kết quả khi hoàn thành.');
      const result = await tx.maintenanceRequest.update({ where: { id: ticketId }, data: { status } });
      await audit(tx, actor, 'MAINTENANCE_STATUS_CHANGED', ticketId, status);
      if (resultNote) await audit(tx, actor, 'MAINTENANCE_RESULT_NOTED', ticketId, resultNote);
      await notify(tx, row.leaseId, 'maintenance:' + ticketId + ':' + status, status === 'DONE' ? 'Yêu cầu bảo trì đã hoàn thành.' : 'Yêu cầu bảo trì đang được xử lý.');
      return result;
    });
  }

  @Post('manager/rooms/:id/meter-evidence')
  @UseInterceptors(FileFieldsInterceptor([{ name: 'electric', maxCount: 1 }, { name: 'water', maxCount: 1 }], { limits: { fileSize: 8 * 1024 * 1024, files: 2 } }))
  async record(@Req() { actor }: SessionRequest, @Param('id', ParseUUIDPipe) roomId: string, @Body() body: unknown, @UploadedFiles() images: { electric?: UploadedImage[]; water?: UploadedImage[] }) {
    allow(actor, 'OWNER', 'MANAGER', 'STAFF');
    const numeric = z.coerce.number().pipe(meter);
    const data = parse(z.object({ billingPeriod: period, electricOld: numeric, electricNew: numeric, waterOld: numeric, waterNew: numeric }).strict(), body);
    if (data.electricNew < data.electricOld || data.waterNew < data.waterOld) throw new BadRequestException('Chỉ số cuối kỳ phải lớn hơn hoặc bằng đầu kỳ.');
    found(await db.room.findFirst({ where: { id: roomId, property: propertyScope(actor) } }));
    const [electric, water] = await Promise.all([optimizeImage(images?.electric?.[0]), optimizeImage(images?.water?.[0])]);
    return atomic(async tx => {
      found(await tx.room.findFirst({ where: { id: roomId, property: propertyScope(actor) } }));
      const result = await tx.meterReading.create({ data: { ...data, roomId, recordedById: actor.id, evidence: { create: [
        { kind: 'ELECTRICITY', data: new Uint8Array(electric.buffer) }, { kind: 'WATER', data: new Uint8Array(water.buffer) },
      ] } } });
      await audit(tx, actor, 'METER_RECORDED_WITH_EVIDENCE', result.id);
      return result;
    });
  }

  @Get('invoices/:id/meter-evidence')
  async evidence(@Req() { actor }: SessionRequest, @Param('id', ParseUUIDPipe) invoiceId: string) {
    const invoice = found(await db.invoice.findFirst({ where: { id: invoiceId, lease: leaseScope(actor), status: { notIn: ['DRAFT', 'CANCELLED'] } }, select: { billingPeriod: true, lease: { select: { roomId: true } } } }));
    return db.meterEvidence.findMany({ where: { reading: { roomId: invoice.lease.roomId, billingPeriod: invoice.billingPeriod } }, select: { id: true, kind: true, createdAt: true } });
  }

  @Get('invoices/:id/meter-evidence/:photo')
  async evidencePhoto(@Req() { actor }: SessionRequest, @Param('id', ParseUUIDPipe) invoiceId: string, @Param('photo', ParseUUIDPipe) photoId: string, @Res({ passthrough: true }) response: Response) {
    const items = await this.evidence({ actor } as SessionRequest, invoiceId);
    found(items.find(item => item.id === photoId) ?? null);
    const photo = found(await db.meterEvidence.findUnique({ where: { id: photoId } }));
    response.set('Cache-Control', 'private, no-store');
    return new StreamableFile(Buffer.from(photo.data), { type: 'image/webp', disposition: 'inline' });
  }
}
