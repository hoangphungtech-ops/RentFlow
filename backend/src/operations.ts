import { Controller, Get, Query, Req, UseGuards } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { z } from 'zod';
import { db, SessionGuard, SessionRequest } from './auth';
import { allow, found, id, parse, period, propertyScope } from './rules';
import { activeHold } from './order-holds';

@Controller('operations')
@UseGuards(SessionGuard)
export class OperationsController {
  @Get('summary')
  async summary(@Req() { actor }: SessionRequest, @Query() query: unknown) {
    allow(actor, 'OWNER', 'MANAGER');
    const filter = parse(z.object({ propertyId: id.optional(), month: period.optional() }).strict(), query);
    const property = { ...propertyScope(actor), ...(filter.propertyId ? { id: filter.propertyId } : {}) };
    if (filter.propertyId) found(await db.property.findFirst({ where: property, select: { id: true } }));
    const room = { property };
    const lease = { room };
    const now = new Date();
    const day = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Ho_Chi_Minh' }).format(now);
    const today = new Date(day + 'T00:00:00+07:00');
    const tomorrow = new Date(today.getTime() + 86400000);
    const expires = new Date(today.getTime() + 30 * 86400000);
    const month = filter.month ?? day.slice(0, 7);
    const monthStart = new Date(month + '-01T00:00:00+07:00');
    const monthEnd = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5)), 1) - 7 * 3600000);
    const active = { ...lease, status: 'ACTIVE' as const };
    const finance = async () => {
      const [receipts, deposits, debt] = await Promise.all([
        db.payment.aggregate({ where: { invoice: { lease }, status: 'CONFIRMED', method: { not: 'DEPOSIT' }, confirmedAt: { gte: monthStart, lt: monthEnd } }, _sum: { amount: true } }),
        db.lease.aggregate({ where: { ...lease, status: { in: ['ACTIVE', 'EXPIRED'] } }, _sum: { depositReceived: true } }),
        db.invoice.aggregate({ where: { lease, status: { in: ['ISSUED', 'PARTIALLY_PAID'] } }, _sum: { remainingAmount: true } }),
      ]);
      const value = (sum: Prisma.Decimal | null) => sum?.toString() ?? '0';
      return { receipts: value(receipts._sum.amount), deposits: value(deposits._sum.depositReceived), debt: value(debt._sum.remainingAmount) };
    };
    const [rooms, holds, pending, visits, repairs, expiring, handovers, finances] = await Promise.all([
      db.room.groupBy({ by: ['status'], where: room, _count: { _all: true } }),
      db.bookingRequest.count({ where: { room, ...activeHold() } }),
      db.bookingRequest.count({ where: { room, status: 'PENDING' } }),
      db.bookingRequest.findMany({
        where: { room, kind: 'VIEW', status: { in: ['APPROVED', 'CONFIRMED'] }, visitDate: { gte: today, lt: tomorrow } },
        select: { id: true, room: { select: { roomCode: true, property: { select: { name: true } } } } },
        orderBy: [{ visitDate: 'asc' }, { id: 'asc' }], take: 20,
      }),
      db.maintenanceRequest.count({ where: { lease, status: { not: 'DONE' } } }),
      db.lease.count({ where: { ...active, endDate: { gte: today, lt: expires } } }),
      db.lease.count({ where: { ...active, handovers: { none: { kind: 'IN', confirmedAt: { not: null } } } } }),
      actor.role === 'OWNER' ? finance() : null,
    ]);
    return { month, rooms: Object.fromEntries(rooms.map(row => [row.status, row._count._all])), holds, pending, visits, repairs, expiring, handovers, finances };
  }
}
