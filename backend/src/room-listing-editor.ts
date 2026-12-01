import { Body, Controller, Delete, Get, Param, ParseUUIDPipe, Post, Put, Req, UploadedFile, UseGuards, UseInterceptors, Res, StreamableFile, BadRequestException, HttpException, type CanActivate, type ExecutionContext } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { FileInterceptor } from '@nestjs/platform-express';
import { randomUUID } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { mkdir, open, rm } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import type { Response } from 'express';
import { z } from 'zod';
import { db, SessionGuard, SessionRequest, Tx } from './auth';
import { allow, atomic, audit, found, id, label, money, parse, propertyScope, regionCode, requireCondition } from './rules';

const videoDir = () => join(resolve(process.env.UPLOAD_DIR || 'uploads'), 'videos');
const maxVideoBytes = 50 * 1024 * 1024;
const maxVideos = 3;
type DiskVideo = { path: string; filename: string; size: number; originalname: string };
const videoSelect = { id: true, title: true, sizeBytes: true, sortOrder: true } as const;
const { diskStorage } = require('multer');
const videoUpload = FileInterceptor('video', {
  storage: diskStorage({
    destination: (_request: unknown, _file: unknown, done: (error: Error | null, path?: string) => void) => {
      const path = videoDir();
      void mkdir(path, { recursive: true }).then(() => done(null, path), error => done(error));
    },
    filename: (_request: unknown, _file: unknown, done: (error: null, key: string) => void) => done(null, randomUUID() + '.mp4'),
  }),
  limits: { fileSize: maxVideoBytes, files: 1 },
});
const publicRoom = {
  property: { select: { id: true, name: true, address: true } },
  images: { orderBy: [{ isPrimary: 'desc' }, { sortOrder: 'asc' }, { createdAt: 'asc' }] },
  videos: { orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }], select: videoSelect },
} satisfies Prisma.RoomInclude;
const listingData = z.object({
  roomCode: label(30), listingTitle: label(150), baseRentPrice: money,
  maxOccupants: z.number().int().min(1).max(50), floorArea: z.number().min(1).max(10000),
  description: z.string().trim().max(3000).default(''), amenities: z.string().trim().max(500).default(''),
  roomAddress: z.string().trim().max(255).default(''),
  listingFees: z.object({
    deposit: money.optional(), electricity: money.optional(), water: money.optional(), service: money.optional(),
  }).strict(),
}).strict();
const newProperty = z.object({ name: label(150), address: label(255), regionCode: regionCode.optional(), bankSourcePropertyId: id.optional() }).strict();

export async function inheritedPayee(tx: Tx, ownerId: string, region: 'BINH_THANH' | 'PHU_NHUAN' | undefined, sourceId?: string) {
  const select = { bankBin: true, bankAccountNo: true, bankAccountName: true, bankNameVerified: true };
  const where = { ownerId, bankAccountNo: { not: null } };
  if (sourceId) return found(await tx.property.findFirst({ where: { ...where, id: sourceId }, select }));
  const orderBy = { createdAt: 'asc' } as const;
  const local = region && await tx.property.findFirst({ where: { ...where, regionCode: region }, select, orderBy });
  return local || await tx.property.findFirst({ where, select, orderBy });
}

function ownerScope(actor: SessionRequest['actor'], roomId: string) {
  allow(actor, 'OWNER');
  return { id: roomId, property: { ownerId: actor.id } };
}

class OwnerVideoWriteGuard implements CanActivate {
  async canActivate(context: ExecutionContext) {
    const request = context.switchToHttp().getRequest<SessionRequest>();
    const roomId = parse(id, request.params.roomId);
    found(await db.room.findFirst({ where: ownerScope(request.actor, roomId), select: { id: true } }));
    return true;
  }
}

async function validateVideo(file?: DiskVideo) {
  if (!file?.size || file.size > maxVideoBytes) throw new BadRequestException('Chọn video MP4 tối đa 50 MB.');
  const handle = await open(file.path, 'r');
  try {
    const header = Buffer.alloc(16);
    const { bytesRead } = await handle.read(header);
    if (bytesRead < 16 || header.toString('ascii', 4, 8) !== 'ftyp' || header.toString('ascii', 8, 12) === 'qt  ' || !file.originalname.toLowerCase().endsWith('.mp4')) {
      throw new BadRequestException('Tệp không phải video MP4 hợp lệ.');
    }
  } finally { await handle.close(); }
}

@UseGuards(SessionGuard)
@Controller()
export class RoomListingEditor {
  @Post('owner/room-drafts')
  async create(@Req() { actor }: SessionRequest, @Body() body: unknown) {
    allow(actor, 'OWNER');
    const data = parse(z.object({ room: listingData, propertyId: id.optional(), property: newProperty.optional() })
      .strict().refine(data => Boolean(data.propertyId) !== Boolean(data.property)), body);
    return atomic(async tx => {
      let propertyId = data.propertyId;
      if (propertyId) {
        found(await tx.property.findFirst({ where: { id: propertyId, ownerId: actor.id } }));
      } else {
        const { bankSourcePropertyId, ...details } = data.property!;
        const source = await inheritedPayee(tx, actor.id, details.regionCode, bankSourcePropertyId);
        const created = await tx.property.create({ data: { ...details, ...source, ownerId: actor.id } });
        propertyId = created.id;
        await audit(tx, actor, 'PROPERTY_CREATED', propertyId);
      }
      const room = await tx.room.create({ data: { ...data.room, propertyId: propertyId! }, include: publicRoom });
      await audit(tx, actor, 'ROOM_CREATED', room.id);
      return room;
    });
  }

  @Get('owner/room-drafts/:roomId')
  async details(@Req() { actor }: SessionRequest, @Param('roomId', ParseUUIDPipe) roomId: string) {
    return found(await db.room.findFirst({ where: ownerScope(actor, roomId), include: publicRoom }));
  }

  @Put('owner/room-drafts/:roomId')
  async edit(@Req() { actor }: SessionRequest, @Param('roomId', ParseUUIDPipe) roomId: string, @Body() body: unknown) {
    const where = ownerScope(actor, roomId);
    const data = parse(listingData, body);
    return atomic(async tx => {
      const current = found(await tx.room.findFirst({ where, include: { leases: {
        where: { status: { in: ['ACTIVE', 'EXPIRED'] } }, select: { _count: { select: { tenants: true } } },
      } } }));
      requireCondition(current.leases.every(lease => lease._count.tenants <= data.maxOccupants), 'Sức chứa nhỏ hơn số người đang ở.');
      const saved = await tx.room.update({ where: { id: roomId }, data: { ...data, listingStatus: 'DRAFT' }, include: publicRoom });
      await audit(tx, actor, 'ROOM_DRAFT_UPDATED', roomId);
      return saved;
    });
  }

  @Post('owner/room-drafts/:roomId/status')
  async status(@Req() { actor }: SessionRequest, @Param('roomId', ParseUUIDPipe) roomId: string, @Body() body: unknown) {
    const where = ownerScope(actor, roomId);
    const { action } = parse(z.object({ action: z.enum(['submit', 'hide']) }).strict(), body);
    return atomic(async tx => {
      const room = found(await tx.room.findFirst({ where }));
      if (action === 'submit') requireCondition(room.listingTitle && room.floorArea, 'Nhập tiêu đề và diện tích trước khi gửi duyệt.');
      const saved = await tx.room.update({ where: { id: roomId }, data: { listingStatus: action === 'submit' ? 'PENDING' : 'DRAFT' }, include: publicRoom });
      await audit(tx, actor, action === 'submit' ? 'ROOM_LISTING_SUBMITTED' : 'ROOM_LISTING_HIDDEN', roomId);
      return saved;
    });
  }

  @Post('owner/room-drafts/:roomId/media-order')
  async order(@Req() { actor }: SessionRequest, @Param('roomId', ParseUUIDPipe) roomId: string, @Body() body: unknown) {
    const where = ownerScope(actor, roomId);
    const { kind, ids } = parse(z.object({ kind: z.enum(['image', 'video']), ids: z.array(id).min(1).max(14) }).strict(), body);
    return atomic(async tx => {
      const room = found(await tx.room.findFirst({ where, include: publicRoom }));
      const media = kind === 'image' ? room.images : room.videos;
      requireCondition(media.length === ids.length && new Set(ids).size === ids.length && media.every(row => ids.includes(row.id)), 'Danh sách tệp đã thay đổi.');
      for (const [sortOrder, mediaId] of ids.entries()) {
        if (kind === 'image') await tx.roomImage.update({ where: { id: mediaId }, data: { sortOrder } });
        else await tx.roomVideo.update({ where: { id: mediaId }, data: { sortOrder } });
      }
      return { ok: true };
    });
  }

  private async saveVideo(actor: SessionRequest['actor'], roomId: string, file?: DiskVideo, videoId?: string) {
    let oldKey: string | undefined;
    let result;
    try {
      const where = ownerScope(actor, roomId);
      found(await db.room.findFirst({ where }));
      await validateVideo(file);
      const video = file!;
      const data = { storageKey: video.filename, sizeBytes: video.size, title: video.originalname.replace(/[\x00-\x1f]/g, '').slice(0, 150) };
      result = await atomic(async tx => {
        await tx.$queryRaw<Array<{ id: string }>>`SELECT id FROM Room WHERE id = ${roomId} FOR UPDATE`;
        if (videoId) {
          const current = found(await tx.roomVideo.findFirst({ where: { id: videoId, roomId } }));
          await audit(tx, actor, 'ROOM_VIDEO_REPLACED', videoId);
          return { video: await tx.roomVideo.update({ where: { id: videoId }, data, select: videoSelect }), oldKey: current.storageKey };
        }
        const count = await tx.roomVideo.count({ where: { roomId } });
        requireCondition(count < maxVideos, 'Mỗi phòng tối đa 3 video.');
        const order = await tx.roomVideo.aggregate({ where: { roomId }, _max: { sortOrder: true } });
        const updated = await tx.roomVideo.create({ data: { ...data, roomId, sortOrder: (order._max.sortOrder ?? -1) + 1 }, select: videoSelect });
        await audit(tx, actor, 'ROOM_VIDEO_UPLOADED', updated.id);
        return { video: updated };
      });
      oldKey = result.oldKey;
    } catch (error) {
      if (file) await rm(file.path, { force: true });
      throw error;
    }
    if (oldKey) await rm(join(videoDir(), oldKey), { force: true }).catch(() => undefined);
    return result.video;
  }

  @Post('rooms/:roomId/videos')
  @UseGuards(new OwnerVideoWriteGuard())
  @UseInterceptors(videoUpload)
  upload(@Req() { actor }: SessionRequest, @Param('roomId', ParseUUIDPipe) roomId: string, @UploadedFile() file?: DiskVideo) {
    return this.saveVideo(actor, roomId, file);
  }

  @Put('rooms/:roomId/videos/:videoId')
  @UseGuards(new OwnerVideoWriteGuard())
  @UseInterceptors(videoUpload)
  replacement(@Req() { actor }: SessionRequest, @Param('roomId', ParseUUIDPipe) roomId: string, @Param('videoId', ParseUUIDPipe) videoId: string, @UploadedFile() file?: DiskVideo) {
    return this.saveVideo(actor, roomId, file, videoId);
  }

  @Delete('rooms/:roomId/videos/:videoId')
  async remove(@Req() { actor }: SessionRequest, @Param('roomId', ParseUUIDPipe) roomId: string, @Param('videoId', ParseUUIDPipe) videoId: string) {
    const where = ownerScope(actor, roomId);
    const removed = await atomic(async tx => {
      found(await tx.room.findFirst({ where }));
      const row = found(await tx.roomVideo.findFirst({ where: { id: videoId, roomId } }));
      await tx.roomVideo.delete({ where: { id: row.id } });
      await audit(tx, actor, 'ROOM_VIDEO_DELETED', row.id);
      return row;
    });
    await rm(join(videoDir(), removed.storageKey), { force: true }).catch(() => undefined);
    return { deleted: true };
  }

  @Get('v10/listing-videos/:roomId/:videoId')
  async play(@Req() request: SessionRequest, @Param('roomId', ParseUUIDPipe) roomId: string, @Param('videoId', ParseUUIDPipe) videoId: string,
    @Res({ passthrough: true }) response: Response) {
    const actor = request.actor;
    const room = actor.role === 'ADMIN' ? {} : actor.role === 'RENTER' ? { listingStatus: 'PUBLISHED' as const } : { property: propertyScope(actor) };
    const video = found(await db.roomVideo.findFirst({ where: { id: videoId, roomId, room } }));
    const path = join(videoDir(), video.storageKey);
    response.set({ 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff', 'Accept-Ranges': 'bytes' });
    const range = request.headers.range;
    if (!range) return new StreamableFile(createReadStream(path), { type: 'video/mp4', length: video.sizeBytes });
    const match = /^bytes=(\d*)-(\d*)$/.exec(range);
    const begin = match?.[1] ? Number(match[1]) : Math.max(0, video.sizeBytes - Number(match?.[2]));
    const end = match?.[1] && match[2] ? Math.min(video.sizeBytes - 1, Number(match[2])) : video.sizeBytes - 1;
    if (!match || !Number.isSafeInteger(begin) || begin < 0 || begin > end || begin >= video.sizeBytes) {
      response.set('Content-Range', 'bytes */' + video.sizeBytes);
      throw new HttpException('Khoảng video không hợp lệ.', 416);
    }
    response.status(206).set('Content-Range', 'bytes ' + begin + '-' + end + '/' + video.sizeBytes);
    return new StreamableFile(createReadStream(path, { start: begin, end }), { type: 'video/mp4', length: end - begin + 1 });
  }
}
