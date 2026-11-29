import { Prisma } from '@prisma/client';
import { Actor, Tx } from './auth';
import { audit } from './rules';

export function activeHold(now = new Date()): Prisma.BookingRequestWhereInput {
  return { holdFlag: 1, OR: [{ holdUntil: null }, { holdUntil: { gt: now } }] };
}

export async function expireHolds(tx: Tx, actor: Actor, scope: Prisma.BookingRequestWhereInput) {
  const expired = await tx.bookingRequest.findMany({
    where: { AND: [scope, { holdFlag: 1, holdUntil: { lte: new Date() } }] },
    select: { id: true, deposit: { select: { status: true } } },
  });
  for (const booking of expired) {
    await tx.bookingRequest.update({ where: { id: booking.id }, data: { status: 'EXPIRED', holdFlag: null } });
    if (booking.deposit) await tx.orderDeposit.update({
      where: { bookingId: booking.id },
      data: { status: booking.deposit.status === 'CONFIRMED' ? 'REFUND_DUE' : 'EXPIRED' },
    });
    await audit(tx, actor, 'BOOKING_HOLD_EXPIRED', booking.id);
  }
}
