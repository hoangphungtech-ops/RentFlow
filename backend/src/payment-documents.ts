import { BadRequestException, Body, Controller, Get, Param, ParseUUIDPipe, Post, Query, Req, Res, StreamableFile, UploadedFile, UseGuards, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import type { Response } from 'express';
import { z } from 'zod';
import { db, SessionGuard, SessionRequest } from './auth';
import { invoiceFor } from './finance';
import { optimizeImage, UploadedImage } from './room-images';
import { allow, atomic, audit, found, id, label, leaseScope, money, parse, notify, propertyScope, requireCondition } from './rules';
import { documentLinks, makePaymentPdf, transferCode } from './invoice-pdf';

@UseGuards(SessionGuard)
@Controller()
export class PaymentDocumentsController {
  @Get('regions/summary')
  async summary(@Req() { actor }: SessionRequest) {
    allow(actor, 'ADMIN', 'OWNER', 'MANAGER');
    return Promise.all((await db.region.findMany({
      where: { properties: { some: actor.role === 'ADMIN' ? {} : propertyScope(actor) } },
      orderBy: { code: 'asc' },
      select: { code: true, name: true, coordinator: true },
    })).map(async region => {
      const property = { regionCode: region.code, ...(actor.role === 'ADMIN' ? {} : propertyScope(actor)) };
      const lease = { room: { property } };
      const [properties, rooms, tenants, leases, debt, revenue] = await Promise.all([
        db.property.count({ where: property }),
        db.room.count({ where: { property } }),
        db.tenant.count({ where: { property } }),
        db.lease.count({ where: lease }),
        db.invoice.aggregate({ where: { lease, status: { in: ['ISSUED', 'PARTIALLY_PAID'] } }, _sum: { remainingAmount: true } }),
        db.payment.aggregate({ where: { invoice: { lease }, status: 'CONFIRMED', method: { not: 'DEPOSIT' } }, _sum: { amount: true } }),
      ]);
      return { ...region, properties, rooms, tenants, leases,
        debt: debt._sum.remainingAmount?.toString() ?? '0', revenue: revenue._sum.amount?.toString() ?? '0' };
    }));
  }

  @Post('invoices/:id/transfer-proof')
  @UseInterceptors(FileInterceptor('proof', { limits: { fileSize: 8 * 1024 * 1024, files: 1 } }))
  async submitProof(@Req() { actor }: SessionRequest, @Param('id', ParseUUIDPipe) invoiceId: string,
    @Body() input: unknown, @UploadedFile() file?: UploadedImage) {
    allow(actor, 'RENTER');
    const data = parse(z.object({
      requestKey: id, amount: z.coerce.number().pipe(money.refine(amount => amount > 0)),
      reference: label(80).transform(value => value.toUpperCase()),
      transferNote: label(50).transform(value => value.toUpperCase()),
      transferredAt: z.iso.datetime({ offset: true }).transform(value => new Date(value)),
    }).strict(), input);
    if (data.transferNote !== transferCode(invoiceId) || data.transferredAt.getTime() > Date.now() + 60_000) {
      throw new BadRequestException('Nội dung chuyển khoản hoặc thời điểm giao dịch không hợp lệ.');
    }
    const { buffer } = await optimizeImage(file);
    return atomic(async tx => {
      const invoice = await invoiceFor(tx, actor, invoiceId);
      const lease = found(await tx.lease.findFirst({
        where: { id: invoice.leaseId, tenants: { some: { representative: true, tenant: { userId: actor.id } } } },
        include: { room: { include: { property: true } } },
      }));
      const existing = await tx.payment.findUnique({
        where: { invoiceId_requestKey: { invoiceId, requestKey: data.requestKey } },
        include: { proof: { select: { reference: true, transferNote: true, transferredAt: true } } },
      });
      if (existing) {
        requireCondition(existing.amount.eq(data.amount) && existing.proof?.reference === data.reference
          && existing.proof.transferredAt.getTime() === data.transferredAt.getTime(), 'Mã yêu cầu đã dùng cho giao dịch khác');
        return existing;
      }
      const property = lease.room.property;
      const bankBin = invoice.payeeCapturedAt ? invoice.payeeBankBin : property.bankBin;
      const accountNo = invoice.payeeCapturedAt ? invoice.payeeAccountNo : property.bankAccountNo;
      const accountName = invoice.payeeCapturedAt ? invoice.payeeAccountName : property.bankAccountName;
      requireCondition(bankBin && accountNo, 'Hóa đơn chưa có tài khoản nhận tiền');
      requireCondition(invoice.remainingAmount.gte(data.amount), 'Khoản thu vượt số còn nợ');
      const payment = await tx.payment.create({ data: {
        invoiceId, amount: data.amount, requestKey: data.requestKey, method: 'TRANSFER',
        proof: { create: {
          image: Uint8Array.from(buffer), bankBin, accountNo, accountName, reference: data.reference,
          transferNote: data.transferNote, transferredAt: data.transferredAt,
        } },
      } });
      await audit(tx, actor, 'TRANSFER_PROOF_REPORTED', payment.id);
      return payment;
    });
  }

  @Get('payments/:id/proof')
  async proof(@Req() { actor }: SessionRequest, @Param('id', ParseUUIDPipe) paymentId: string, @Res({ passthrough: true }) res: Response) {
    allow(actor, 'OWNER', 'MANAGER', 'ACCOUNTANT', 'RENTER');
    const proof = found(await db.transferProof.findFirst({
      where: { paymentId, payment: { invoice: { lease: leaseScope(actor) } } }, select: { image: true },
    }));
    res.set({ 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' });
    return new StreamableFile(Buffer.from(proof.image), { type: 'image/webp', disposition: 'inline' });
  }

  @Post('invoices/:id/remind')
  async remind(@Req() { actor }: SessionRequest, @Param('id', ParseUUIDPipe) invoiceId: string) {
    allow(actor, 'OWNER', 'MANAGER');
    return atomic(async tx => {
      const invoice = await invoiceFor(tx, actor, invoiceId);
      requireCondition(invoice.remainingAmount.gt(0), 'Hóa đơn không còn công nợ.');
      const day = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Ho_Chi_Minh', dateStyle: 'short' }).format(new Date());
      await notify(tx, invoice.leaseId, 'manual-due:' + invoice.id + ':' + day, 'Nhắc thanh toán hóa đơn kỳ ' + invoice.billingPeriod + '.');
      await audit(tx, actor, 'INVOICE_REMINDER', invoice.id);
      return { ok: true };
    });
  }

  @Get('invoices/:id/pdf')
  async invoicePdf(@Req() { actor }: SessionRequest, @Param('id', ParseUUIDPipe) invoiceId: string,
    @Query('download') download: string | undefined, @Res({ passthrough: true }) res: Response) {
    allow(actor, 'OWNER', 'MANAGER', 'ACCOUNTANT', 'RENTER');
    const invoice = found(await db.invoice.findFirst({
      where: { id: invoiceId, lease: leaseScope(actor), status: { not: 'DRAFT' } }, include: documentLinks,
    }));
    res.set({ 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' });
    return new StreamableFile(await makePaymentPdf(invoice), {
      type: 'application/pdf', disposition: (download === '1' ? 'attachment' : 'inline') + '; filename="invoice-' + invoice.id + '.pdf"',
    });
  }

  @Get('payments/:id/receipt.pdf')
  async receiptPdf(@Req() { actor }: SessionRequest, @Param('id', ParseUUIDPipe) paymentId: string,
    @Query('download') download: string | undefined, @Res({ passthrough: true }) res: Response) {
    allow(actor, 'OWNER', 'MANAGER', 'ACCOUNTANT', 'RENTER');
    const payment = found(await db.payment.findFirst({
      where: { id: paymentId, status: 'CONFIRMED', invoice: { lease: leaseScope(actor) }, receipt: { isNot: null } },
      include: { receipt: true, proof: { omit: { image: true } }, invoice: { include: documentLinks } },
    }));
    res.set({ 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' });
    const receipt = found(payment.receipt);
    return new StreamableFile(receipt.pdf ? Buffer.from(receipt.pdf) : await makePaymentPdf(payment.invoice, {
      ...receipt, method: payment.method, transferredAt: payment.proof?.transferredAt ?? payment.confirmedAt,
      reference: payment.proof?.reference, bankBin: payment.proof?.bankBin, accountNo: payment.proof?.accountNo,
      accountName: payment.proof?.accountName, transferNote: payment.proof?.transferNote,
    }), {
      type: 'application/pdf', disposition: (download === '1' ? 'attachment' : 'inline') + '; filename="receipt-' + payment.id + '.pdf"',
    });
  }
}
