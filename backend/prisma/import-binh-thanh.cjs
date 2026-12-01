const { PrismaClient } = require('@prisma/client');
const { createHash } = require('node:crypto');
const { readFile, mkdir, writeFile } = require('node:fs/promises');
const { join, resolve } = require('node:path');
const sharp = require('sharp');

const db = new PrismaClient();
const source = resolve(process.argv[2]);
const storage = resolve(process.env.UPLOAD_DIR || 'uploads', 'rooms');

async function main() {
  const { rooms } = JSON.parse(await readFile(join(source, 'rooms.json'), 'utf8'));
  const expected = { DBP001: 8, DTT202: 7, XVNT202: 14 };
  if (rooms.length !== 3 || new Set(rooms.map(room => room.key)).size !== 3) {
    throw new Error('Expected three distinct rooms');
  }

  const existing = await db.room.count();
  const pending = [];
  for (const room of rooms) {
    if (room.images.length !== expected[room.key] || !room.images.includes(room.cover_image)) {
      throw new Error('Invalid gallery for ' + room.key);
    }
    const address = [room.address, room.district, room.city].join(', ');
    const imported = await db.room.findUnique({
      where: { catalogueKey: room.key },
      include: { property: true, images: true },
    });
    if (imported) {
      if (imported.property.address !== address || imported.images.length !== expected[room.key]) {
        throw new Error('Existing import differs for ' + room.key);
      }
      continue;
    }
    if (await db.property.findFirst({ where: { address: { startsWith: room.address } } })) {
      throw new Error('Address already exists: ' + address);
    }

    const images = [];
    await mkdir(storage, { recursive: true });
    for (const [index, file] of room.images.entries()) {
      if (file !== 'images/' + room.key + '/' + String(index + 1).padStart(2, '0') + '.webp') {
        throw new Error('Unexpected gallery path: ' + file);
      }
      const data = await readFile(join(source, file));
      const { width, height, format } = await sharp(data).metadata();
      if (format !== 'webp' || !width || !height) throw new Error('Invalid WebP: ' + file);
      const hash = createHash('sha256').update(file).update(data).digest('hex');
      const storageKey = [hash.slice(0, 8), hash.slice(8, 12), hash.slice(12, 16), hash.slice(16, 20), hash.slice(20, 32)].join('-') + '.webp';
      const target = join(storage, storageKey);
      try {
        await writeFile(target, data, { flag: 'wx' });
      } catch (error) {
        if (error.code !== 'EEXIST' || !data.equals(await readFile(target))) throw error;
      }
      images.push({
        storageKey, width, height, sizeBytes: data.length,
        alt: room.name + ' – ảnh ' + (index + 1),
        isPrimary: file === room.cover_image,
        createdAt: new Date(Date.now() + index),
      });
    }

    pending.push(db.property.create({
      data: {
        name: room.name,
        address,
        rooms: { create: {
          catalogueKey: room.key,
          roomCode: room.room_number ?? room.key,
          listingTitle: room.name,
          baseRentPrice: room.monthly_rent_vnd,
          floorArea: room.area_m2,
          amenities: room.amenities.length ? room.amenities.join(', ') : null,
          status: room.status === 'available' ? 'AVAILABLE' : 'UNKNOWN',
          listingStatus: 'PUBLISHED',
          listingFees: {
            electricity: room.electricity_vnd_per_kwh,
            water: room.water_vnd_per_person,
            service: room.service_fee_vnd,
          },
          images: { create: images },
        } },
      },
    }));
  }
  await db.$transaction(pending);
  console.log(JSON.stringify({ before: existing, inserted: pending.length, after: await db.room.count() }));
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
}).finally(() => db.$disconnect());
