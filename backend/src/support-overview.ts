import { Controller, Get, Query, Req, UseGuards } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { z } from 'zod';
import { db, SessionGuard, SessionRequest } from './auth';
import { allow, found, id, parse, propertyScope } from './rules';

@Controller('workspace')
@UseGuards(SessionGuard)
export class SupportOverviewController {
  @Get('staff')
  async staff(@Req() { actor }: SessionRequest) {
    allow(actor, 'STAFF');
    const property = propertyScope(actor);
    const room = { property };
    const lease = { room };
    const month = new Intl.DateTimeFormat('sv-SE', {
      timeZone: 'Asia/Ho_Chi_Minh', year: 'numeric', month: '2-digit',
    }).format(new Date());
    const [rooms, metersMissing, assigned, handovers] = await Promise.all([
      db.room.count({ where: room }),
      db.room.count({ where: { ...room, status: 'OCCUPIED', meterReadings: { none: { billingPeriod: month } } } }),
      db.maintenanceRequest.groupBy({ by: ['status'], where: { lease, assigneeId: actor.id }, _count: { _all: true } }),
      db.lease.count({ where: { ...lease, status: 'ACTIVE', handovers: { none: { kind: 'IN', confirmedAt: { not: null } } } } }),
    ]);
    return { rooms, month, metersMissing, assigned: Object.fromEntries(assigned.map(row => [row.status, row._count._all])), handovers };
  }

  @Get('accountant')
  async accountant(@Req() { actor }: SessionRequest, @Query() query: unknown) {
    allow(actor, 'ACCOUNTANT');
    const { propertyId } = parse(z.object({ propertyId: id.optional() }).strict(), query);
    const property = { ...propertyScope(actor), ...(propertyId ? { id: propertyId } : {}) };
    if (propertyId) found(await db.property.findFirst({ where: property, select: { id: true } }));
    const lease = { room: { property } };
    const invoices: Prisma.InvoiceWhereInput = { lease, status: { in: ['ISSUED', 'PARTIALLY_PAID', 'PAID'] } };
    const [billed, received, pending, overdue, deposits] = await Promise.all([
      db.invoice.aggregate({ where: invoices, _sum: { totalAmount: true, remainingAmount: true } }),
      db.payment.aggregate({ where: { invoice: invoices, status: 'CONFIRMED', method: { not: 'DEPOSIT' } }, _sum: { amount: true } }),
      db.payment.count({ where: { invoice: invoices, status: 'PENDING' } }),
      db.invoice.count({ where: { ...invoices, dueDate: { lt: new Date() }, remainingAmount: { gt: 0 } } }),
      db.lease.aggregate({ where: { ...lease, status: { in: ['ACTIVE', 'EXPIRED'] } }, _sum: { depositReceived: true } }),
    ]);
    return {
      billed: billed._sum.totalAmount?.toString() ?? '0', debt: billed._sum.remainingAmount?.toString() ?? '0',
      received: received._sum.amount?.toString() ?? '0', deposits: deposits._sum.depositReceived?.toString() ?? '0',
      pending, overdue,
    };
  }

  @Get('admin/accounts')
  async accounts(@Req() { actor }: SessionRequest, @Query() query: unknown) {
    allow(actor, 'ADMIN');
    const { search, role, status, page } = parse(z.object({
      search: z.string().trim().max(150).optional(),
      role: z.enum(['OWNER', 'MANAGER', 'STAFF', 'ACCOUNTANT', 'RENTER', 'ADMIN']).optional(),
      status: z.enum(['active', 'locked']).optional(),
      page: z.coerce.number().int().min(1).max(10000).default(1),
    }).strict(), query);
    const where: Prisma.UserWhereInput = {
      role,
      lockedAt: status === 'active' ? null : status === 'locked' ? { not: null } : undefined,
      OR: search ? [{ fullName: { contains: search } }, { email: { contains: search } }, { username: { contains: search } }] : undefined,
    };
    const size = 20;
    const [total, rows] = await Promise.all([
      db.user.count({ where }),
      db.user.findMany({ where, select: { id: true, email: true, fullName: true, role: true, lockedAt: true }, orderBy: [{ fullName: 'asc' }, { id: 'asc' }], skip: (page - 1) * size, take: size }),
    ]);
    return { total, page, size, rows };
  }

  @Get('admin/metrics')
  async adminMetrics(@Req() { actor }: SessionRequest) {
    allow(actor, 'ADMIN');
    const [accounts, active, owners, properties, pendingListings, pendingApplications] = await Promise.all([
      db.user.count(), db.user.count({ where: { lockedAt: null } }), db.user.count({ where: { role: 'OWNER' } }),
      db.property.count(), db.room.count({ where: { listingStatus: 'PENDING' } }),
      db.ownerApplication.count({ where: { status: 'PENDING' } }),
    ]);
    return { accounts, active, owners, properties, pendingListings, pendingApplications };
  }
}
