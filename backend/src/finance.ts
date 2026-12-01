import { ForbiddenException } from '@nestjs/common';
﻿import { Actor, Tx } from './auth';
import { documentLinks, makePaymentPdf } from './invoice-pdf';
import { atomic, audit, decimal, found, leaseScope, notify, requireCondition } from './rules';

export async function invoiceFor(tx: Tx, actor: Actor, invoiceId: string) {
  return found(await tx.invoice.findFirst({ where: { id: invoiceId, lease: leaseScope(actor), status: { notIn: ['DRAFT', 'CANCELLED'] } } }));
}

export async function requireLeaseFinance(tx: Tx, actor: Actor, leaseId: string, grant: 'canIssueInvoice' | 'canReviewPayment') {
  if (actor.role !== 'MANAGER') return;
  const allowed = await tx.lease.count({
    where: { id: leaseId, room: { property: { access: { some: { userId: actor.id, [grant]: true } } } } },
  });
  if (!allowed) throw new ForbiddenException('Chủ trọ chưa cấp quyền tài chính cho khu trọ này.');
}

export async function balance(tx: Tx, invoice: Awaited<ReturnType<typeof invoiceFor>>) {
  const result = await tx.payment.aggregate({
    where: { invoiceId: invoice.id, status: 'CONFIRMED' }, _sum: { amount: true },
  });
  const paid = result._sum.amount ?? decimal(0);
  requireCondition(paid.lte(invoice.totalAmount), 'Tổng thanh toán vượt giá trị hóa đơn');
  const remaining = invoice.totalAmount.minus(paid);
  return tx.invoice.update({
    where: { id: invoice.id },
    data: { paidAmount: paid, remainingAmount: remaining, status: remaining.isZero() ? 'PAID' : paid.isZero() ? 'ISSUED' : 'PARTIALLY_PAID' },
  });
}

export function changePayment(actor: Actor, paymentId: string, action: 'confirm' | 'reverse' | 'reject', reason?: string, verified?: { amount?: number; reference?: string }) {
  return atomic(async tx => {
    const payment = found(await tx.payment.findFirst({
      where: { id: paymentId, invoice: { lease: leaseScope(actor) } },
      include: { proof: { omit: { image: true } } },
    }));
    const invoice = await invoiceFor(tx, actor, payment.invoiceId);
    await requireLeaseFinance(tx, actor, invoice.leaseId, 'canReviewPayment');
    requireCondition(payment.method !== 'DEPOSIT', 'Khoản bù cọc thuộc quyết toán');
    const status = action === 'confirm' ? 'CONFIRMED' : action === 'reject' ? 'INVALID' : 'REVERSED';
    if (action === 'confirm' && payment.proof) {
      requireCondition(verified?.amount !== undefined && payment.amount.eq(verified.amount)
        && verified.reference?.trim().toUpperCase() === payment.proof.reference, 'Số tiền hoặc mã giao dịch đối soát không khớp');
    }
    if (payment.status === status) return invoice;
    if (action === 'confirm') {
      requireCondition(payment.status === 'PENDING' && payment.amount.lte(invoice.remainingAmount), 'Khoản thu không còn hợp lệ');
    } else if (action === 'reject') {
      requireCondition(payment.status === 'PENDING' && reason, 'Cần giao dịch đang chờ và lý do từ chối');
    } else {
      requireCondition(payment.status === 'CONFIRMED' && reason, 'Cần khoản đã xác nhận và lý do đảo');
    }
    const savedPayment = await tx.payment.update({ where: { id: payment.id }, data: {
      status, confirmedAt: action === 'confirm' ? new Date() : payment.confirmedAt,
      confirmedById: action === 'confirm' ? actor.id : payment.confirmedById, reviewReason: reason,
    } });
    const updated = await balance(tx, invoice);
    await audit(tx, actor, 'PAYMENT_' + status, payment.id, reason);
    if (action === 'confirm') {
      const receipt = {
        paymentId, issuedAt: savedPayment.confirmedAt ?? new Date(), amount: payment.amount,
        paidTotal: updated.paidAmount, remainingTotal: updated.remainingAmount, confirmedByName: actor.fullName,
      };
      const document = await tx.invoice.findUniqueOrThrow({ where: { id: invoice.id }, include: documentLinks });
      const pdf = await makePaymentPdf(document, {
        ...receipt, method: payment.method, transferredAt: payment.proof?.transferredAt ?? savedPayment.confirmedAt,
        reference: payment.proof?.reference, bankBin: payment.proof?.bankBin, accountNo: payment.proof?.accountNo,
        accountName: payment.proof?.accountName, transferNote: payment.proof?.transferNote,
      });
      await tx.paymentReceipt.create({ data: { ...receipt, pdf: Uint8Array.from(pdf) } });
      await notify(tx, invoice.leaseId, 'payment:' + payment.id, 'Khoản thanh toán đã được xác nhận và đã có biên lai.');
      const owner = await tx.property.findFirst({ where: { rooms: { some: { leases: { some: { id: invoice.leaseId } } } } }, select: { ownerId: true } });
      if (owner?.ownerId) await tx.notification.createMany({
        data: [{ userId: owner.ownerId, event: 'payment-owner:' + payment.id, message: 'Đã xác nhận một khoản thanh toán và phát hành biên lai.' }],
        skipDuplicates: true,
      });
    }
    if (action === 'reject') await notify(tx, invoice.leaseId, 'payment-invalid:' + payment.id, 'Giao dịch bị từ chối: ' + reason);
    return updated;
  });
}
