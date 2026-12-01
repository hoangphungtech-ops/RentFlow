const { PrismaClient } = require('@prisma/client');
const db = new PrismaClient();

async function main() {
  if (new URL(process.env.DATABASE_URL).pathname !== '/rentflow_v10_demo') {
    throw new Error('This assignment applies to the local demo database only.');
  }
  await db.$transaction(async tx => {
    const room = await tx.room.findUniqueOrThrow({
      where: { catalogueKey: 'XVNT202' },
      include: { property: { include: { rooms: { select: { id: true } } } } },
    });
    const { property } = room;
    if (property.address !== '834 Xô Viết Nghệ Tĩnh, Bình Thạnh, TP.HCM'
      || property.rooms.length !== 1 || room.roomCode !== '202'
      || room.status !== 'AVAILABLE' || room.listingStatus !== 'PUBLISHED') {
      throw new Error('Unexpected property scope or listing state.');
    }
    const [owner, manager] = await Promise.all([
      tx.user.findFirstOrThrow({ where: { username: 'testchutro', role: 'OWNER', isDemo: true, lockedAt: null } }),
      tx.user.findFirstOrThrow({ where: { username: 'testquanly', role: 'MANAGER', isDemo: true, lockedAt: null } }),
    ]);
    if (property.ownerId !== null && property.ownerId !== owner.id) {
      throw new Error('This property already has a different owner.');
    }
    if (property.ownerId === null) {
      await tx.property.update({ where: { id: property.id }, data: { ownerId: owner.id } });
    }
    await tx.propertyAccess.upsert({
      where: { propertyId_userId: { propertyId: property.id, userId: manager.id } },
      update: {},
      create: { propertyId: property.id, userId: manager.id },
    });
    const hidden = await tx.room.findMany({
      where: { listingStatus: 'HIDDEN' }, select: { roomCode: true },
    });
    console.log(JSON.stringify({ assigned: room.catalogueKey, property: property.address, hidden: hidden.map(row => row.roomCode) }));
  }, { isolationLevel: 'Serializable' });
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
}).finally(() => db.$disconnect());
