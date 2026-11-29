import { Body, Controller, Get, Param, Post, Query, Req, UseGuards } from '@nestjs/common';
import { randomBytes } from 'node:crypto';
import { z } from 'zod';
import { db, SessionGuard, SessionRequest } from './auth';
import { expireHolds } from './order-holds';
import { allow, atomic, audit, day, found, id, label, money, parse, period, propertyScope, requireCondition } from './rules';

const positiveMoney = money.refine(value => value > 0);
const paymentMethod = z.enum(['CASH', 'TRANSFER']);
const expenseCategory = z.enum(['UTILITIES', 'INTERNET', 'MAINTENANCE', 'REPAIR', 'PAYROLL', 'CLEANING', 'EQUIPMENT', 'OTHER']);

@Controller('order-finance')
@UseGuards(SessionGuard)
export class OrderFinanceController {
  @Get('deposits')
  async queue(@Req() { actor }: SessionRequest) {
    allow(actor, 'OWNER', 'ACCOUNTANT');
    const scope = { room: { property: propertyScope(actor) } };
    await atomic(tx => expireHolds(tx, actor, scope));
    return db.orderDeposit.findMany({
      where: { booking: scope, status: { in: ['WAITING', 'REPORTED', 'REFUND_DUE', 'EXPIRED'] } },
      select: { bookingId: true, status: true, amount: true, reference: true, method: true, booking: {
        select: { room: { select: { roomCode: true, property: { select: { name: true } } } } },
      } },
      orderBy: { booking: { createdAt: 'desc' } }, take: 100,
    });
  }

  @Post(':bookingId/deposit')
  async requestDeposit(@Req() { actor }: SessionRequest, @Param('bookingId') bookingId: string, @Body() body: unknown) {
    allow(actor, 'OWNER');
    const { amount } = parse(z.object({ amount: positiveMoney }).strict(), body);
    return atomic(async tx => {
      const where = { id: parse(id, bookingId), room: { property: propertyScope(actor) } };
      await expireHolds(tx, actor, where);
      const booking = found(await tx.bookingRequest.findFirst({ where, include: { deposit: true } }));
      if (booking.deposit) {
        requireCondition(booking.deposit.amount.eq(amount), 'Yêu cầu cọc đã được lập với số tiền khác');
        return booking.deposit;
      }
      requireCondition(booking.kind === 'RENT' && booking.holdFlag === 1 &&
        ['APPROVED', 'CONFIRMED'].includes(booking.status), 'Yêu cầu thuê chưa giữ phòng hoặc đã hết hạn');
      const deposit = await tx.orderDeposit.create({
        data: { bookingId, amount, reference: 'RF' + randomBytes(8).toString('hex').toUpperCase() },
      });
      await audit(tx, actor, 'ORDER_DEPOSIT_REQUESTED', bookingId, deposit.reference);
      return deposit;
    });
  }

  @Get(':bookingId/deposit')
  async deposit(@Req() { actor }: SessionRequest, @Param('bookingId') bookingId: string) {
    allow(actor, 'RENTER', 'OWNER', 'ACCOUNTANT', 'MANAGER');
    const scope = actor.role === 'RENTER' ? { userId: actor.id } : { room: { property: propertyScope(actor) } };
    return atomic(async tx => {
      const where = { id: parse(id, bookingId), ...scope };
      await expireHolds(tx, actor, where);
      const booking = found(await tx.bookingRequest.findFirst({
        where, select: { holdUntil: true, deposit: { select: { reference: true, amount: true, method: true, status: true } },
          room: { select: { property: { select: { bankBin: true, bankAccountNo: true, bankAccountName: true } } } } },
      }));
      return { deposit: booking.deposit, holdUntil: booking.holdUntil, bank: actor.role === 'RENTER' && booking.deposit ? booking.room.property : undefined };
    });
  }

  @Post(':bookingId/deposit/:action')
  async changeDeposit(@Req() { actor }: SessionRequest, @Param('bookingId') bookingId: string, @Param('action') actionValue: string, @Body() body: unknown) {
    const action = parse(z.enum(['report', 'confirm', 'refund']), actionValue);
    if (action === 'report') allow(actor, 'RENTER');
    else allow(actor, 'OWNER', 'ACCOUNTANT');
    const { evidence, method, received } = parse(z.object({
      evidence: label(255), method: paymentMethod.optional(), received: positiveMoney.optional(),
    }).strict(), body);
    return atomic(async tx => {
      const scope = actor.role === 'RENTER' ? { userId: actor.id } : { room: { property: propertyScope(actor) } };
      const where = { id: parse(id, bookingId), ...scope };
      await expireHolds(tx, actor, where);
      const booking = found(await tx.bookingRequest.findFirst({ where, include: { deposit: true } }));
      const deposit = found(booking.deposit);
      if (action === 'report') {
        requireCondition(method && ['WAITING', 'REPORTED'].includes(deposit.status) && booking.holdFlag === 1, 'Khoản cọc không còn nhận báo thanh toán');
        const updated = await tx.orderDeposit.update({ where: { bookingId }, data: { method, status: 'REPORTED' } });
        await audit(tx, actor, 'ORDER_DEPOSIT_REPORTED', bookingId, evidence);
        return updated;
      }
      if (action === 'confirm') {
        requireCondition(received !== undefined && deposit.amount.eq(received), 'Tiền thực nhận phải khớp số tiền yêu cầu');
        if (deposit.confirmedAt) return deposit;
        const finalMethod = method ?? (deposit.method === 'DEPOSIT' ? undefined : deposit.method);
        requireCondition(finalMethod && ['WAITING', 'REPORTED', 'EXPIRED'].includes(deposit.status), 'Khoản cọc không thể đối soát');
        const now = new Date();
        const updated = await tx.orderDeposit.update({ where: { bookingId }, data: {
          status: booking.holdFlag === 1 ? 'CONFIRMED' : 'REFUND_DUE', method: finalMethod, paymentEvidence: evidence,
          confirmedAt: now, confirmedBy: actor.id,
        } });
        await tx.notification.create({ data: { userId: booking.userId, event: 'order-deposit:' + bookingId,
          message: updated.status === 'CONFIRMED' ? 'Khoản cọc đặt phòng đã được xác nhận.' : 'Đã đối soát khoản cọc của yêu cầu hết hạn. Khoản cọc cần hoàn lại.' } });
        await audit(tx, actor, 'ORDER_DEPOSIT_CONFIRMED', bookingId, evidence);
        return updated;
      }
      if (deposit.status === 'REFUNDED') return deposit;
      requireCondition(deposit.status === 'REFUND_DUE' && received !== undefined && deposit.amount.eq(received), 'Số tiền hoàn phải khớp khoản cọc cần hoàn');
      const updated = await tx.orderDeposit.update({ where: { bookingId }, data: { status: 'REFUNDED', refundEvidence: evidence } });
      await audit(tx, actor, 'ORDER_DEPOSIT_REFUNDED', bookingId, evidence);
      return updated;
    });
  }

  @Get('expenses')
  async expenses(@Req() { actor }: SessionRequest, @Query() query: unknown) {
    allow(actor, 'OWNER', 'ACCOUNTANT');
    const { propertyId, month, page } = parse(z.object({
      propertyId: id.optional(), month: period, page: z.coerce.number().int().min(1).max(10000).default(1),
    }).strict(), query);
    const property = { ...propertyScope(actor), ...(propertyId ? { id: propertyId } : {}) };
    if (propertyId) found(await db.property.findFirst({ where: property, select: { id: true } }));
    const start = new Date(month + '-01T00:00:00+07:00');
    const end = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5)), 1) - 7 * 3600000);
    const where = { property, occurredOn: { gte: start, lt: end } };
    const [rows, count, expenses, receipts] = await db.$transaction([
      db.operatingExpense.findMany({ where, include: { property: { select: { name: true } } }, orderBy: [{ occurredOn: 'desc' }, { id: 'desc' }], take: 20, skip: (page - 1) * 20 }),
      db.operatingExpense.count({ where }),
      db.operatingExpense.aggregate({ where, _sum: { amount: true } }),
      db.payment.aggregate({ where: { status: 'CONFIRMED', method: { not: 'DEPOSIT' }, confirmedAt: { gte: start, lt: end }, invoice: { lease: { room: { property } } } }, _sum: { amount: true } }),
    ]);
    const cost = expenses._sum.amount;
    const income = receipts._sum.amount;
    return { rows, count, cost: cost?.toString() ?? '0', income: income?.toString() ?? '0',
      profit: income?.minus(cost ?? 0).toString() ?? cost?.negated().toString() ?? '0' };
  }

  @Post('expenses')
  async createExpense(@Req() { actor }: SessionRequest, @Body() body: unknown) {
    allow(actor, 'OWNER', 'ACCOUNTANT');
    const data = parse(z.object({ propertyId: id, amount: positiveMoney, occurredOn: day,
      category: expenseCategory, description: label(255), evidence: label(255) }).strict(), body);
    return atomic(async tx => {
      found(await tx.property.findFirst({ where: { id: data.propertyId, ...propertyScope(actor) }, select: { id: true } }));
      const saved = await tx.operatingExpense.create({ data: { ...data, actorId: actor.id } });
      await audit(tx, actor, 'OPERATING_EXPENSE_RECORDED', saved.id);
      return saved;
    });
  }
}
