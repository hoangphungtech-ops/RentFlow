import { BadRequestException, Body, Controller, Delete, Get, Param, ParseUUIDPipe, Post, Req, Res, StreamableFile, UploadedFiles, UseGuards, UseInterceptors } from '@nestjs/common';
import { FileFieldsInterceptor } from '@nestjs/platform-express';
import { randomUUID } from 'node:crypto';
import { mkdir, rename, rm, writeFile } from 'node:fs/promises';
import { createReadStream } from 'node:fs';
import { dirname } from 'node:path';
import type { Response } from 'express';
import { z } from 'zod';
import { db, SessionGuard, SessionRequest } from './auth';
import { imagePath, optimizeImage, UploadedImage } from './room-images';
import { allow, atomic, audit, found, leaseScope, meter, parse, period, propertyScope } from './rules';

const kinds = ['ELECTRIC_START', 'ELECTRIC_END', 'WATER_START', 'WATER_END'] as const;
const fields = ['electricStart', 'electricEnd', 'waterStart', 'waterEnd'] as const;
const imageKind = Object.fromEntries(fields.map((key, index) => [key, kinds[index]])) as Record<typeof fields[number], typeof kinds[number]>;
const readingInput = z.object({
  billingPeriod: period,
  electricOld: z.coerce.number().pipe(meter), electricNew: z.coerce.number().pipe(meter),
  waterOld: z.coerce.number().pipe(meter), waterNew: z.coerce.number().pipe(meter),
}).strict();

@UseGuards(SessionGuard)
@Controller()
export class MeterReadingImagesController {
  @Post('v10/manager/rooms/:roomId/meter-reading-images')
  @UseInterceptors(FileFieldsInterceptor(fields.map(name => ({ name, maxCount: 1 })), { limits: { fileSize: 8 * 1024 * 1024, files: 4 } }))
  async record(
    @Req() { actor }: SessionRequest,
    @Param('roomId', ParseUUIDPipe) roomId: string,
    @UploadedFiles() files: Partial<Record<typeof fields[number], UploadedImage[]>>,
    @Body() body: unknown,
  ) {
    allow(actor, 'OWNER', 'MANAGER', 'STAFF');
    const data = parse(readingInput, body);
    if (data.electricNew < data.electricOld || data.waterNew < data.waterOld) throw new BadRequestException('Chỉ số cuối kỳ phải lớn hơn hoặc bằng đầu kỳ.');
    found(await db.room.findFirst({ where: { id: roomId, property: propertyScope(actor) }, select: { id: true } }));
    const prepared = await Promise.all(fields.map(async key => ({
      key, kind: imageKind[key], image: await optimizeImage(files?.[key]?.[0]), storageKey: randomUUID() + '.webp',
    })));
    const savedPaths: string[] = [];
    const oldKeys: string[] = [];
    try {
      for (const item of prepared) {
        const target = imagePath(item.storageKey);
        await mkdir(dirname(target), { recursive: true });
        const temporary = target + '.tmp';
        await writeFile(temporary, item.image.buffer, { flag: 'wx' });
        await rename(temporary, target);
        savedPaths.push(target);
      }
      const result = await atomic(async tx => {
        await tx.room.findFirstOrThrow({ where: { id: roomId, property: propertyScope(actor) }, select: { id: true } });
        const existing = await tx.meterReading.findUnique({ where: { roomId_billingPeriod: { roomId, billingPeriod: data.billingPeriod } }, select: { id: true } });
        const reading = existing
          ? await tx.meterReading.update({ where: { id: existing.id }, data })
          : await tx.meterReading.create({ data: { ...data, roomId, recordedById: actor.id } });
        for (const item of prepared) {
          const key = { readingId: reading.id, kind: item.kind };
          const previous = await tx.meterReadingImage.findUnique({ where: { readingId_kind: key }, select: { storageKey: true } });
          if (previous) oldKeys.push(previous.storageKey);
          await tx.meterReadingImage.upsert({
            where: { readingId_kind: key },
            create: { ...key, storageKey: item.storageKey, sizeBytes: item.image.buffer.byteLength, width: item.image.width, height: item.image.height },
            update: { storageKey: item.storageKey, mimeType: 'image/webp', sizeBytes: item.image.buffer.byteLength, width: item.image.width, height: item.image.height, capturedAt: new Date() },
          });
        }
        await audit(tx, actor, existing ? 'METER_READING_IMAGES_REPLACED' : 'METER_READING_IMAGES_UPLOADED', reading.id);
        return { readingId: reading.id, kinds };
      });
      await Promise.all(oldKeys.map(key => rm(imagePath(key), { force: true })));
      return result;
    } catch (error) {
      await Promise.all(savedPaths.map(path => rm(path, { force: true })));
      throw error;
    }
  }

  @Get('v10/invoices/:invoiceId/meter-reading-images')
  async list(@Req() { actor }: SessionRequest, @Param('invoiceId', ParseUUIDPipe) invoiceId: string) {
    const invoice = found(await db.invoice.findFirst({ where: { id: invoiceId, lease: leaseScope(actor), status: { notIn: ['DRAFT', 'CANCELLED'] } }, select: { billingPeriod: true, lease: { select: { roomId: true } } } }));
    return db.meterReadingImage.findMany({
      where: { reading: { roomId: invoice.lease.roomId, billingPeriod: invoice.billingPeriod } },
      select: { id: true, kind: true, capturedAt: true }, orderBy: { kind: 'asc' },
    });
  }

  @Get('v10/invoices/:invoiceId/meter-reading-images/:imageId')
  async view(@Req() { actor }: SessionRequest, @Param('invoiceId', ParseUUIDPipe) invoiceId: string,
    @Param('imageId', ParseUUIDPipe) imageId: string, @Res({ passthrough: true }) response: Response) {
    const items = await this.list({ actor } as SessionRequest, invoiceId);
    found(items.find(image => image.id === imageId) ?? null);
    const image = found(await db.meterReadingImage.findUnique({ where: { id: imageId } }));
    response.set({ 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' });
    return new StreamableFile(createReadStream(imagePath(image.storageKey)), { type: image.mimeType, disposition: 'inline' });
  }

  @Delete('v10/invoices/:invoiceId/meter-reading-images/:imageId')
  async remove(@Req() { actor }: SessionRequest, @Param('invoiceId', ParseUUIDPipe) invoiceId: string, @Param('imageId', ParseUUIDPipe) imageId: string) {
    allow(actor, 'OWNER', 'MANAGER');
    const items = await this.list({ actor } as SessionRequest, invoiceId);
    found(items.find(image => image.id === imageId) ?? null);
    const image = found(await db.meterReadingImage.findUnique({ where: { id: imageId } }));
    await atomic(async tx => {
      await tx.meterReadingImage.delete({ where: { id: imageId } });
      await audit(tx, actor, 'METER_READING_IMAGE_DELETED', imageId);
    });
    await rm(imagePath(image.storageKey), { force: true });
    return { deleted: true };
  }
}
