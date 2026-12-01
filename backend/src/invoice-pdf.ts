import { Prisma } from '@prisma/client';
import PDFDocument from 'pdfkit';
import QRCode from 'qrcode';
import { invoiceVietQr } from './invoice-qr';
export const documentLinks = {
  items: { orderBy: [{ itemType: 'asc' }, { id: 'asc' }] },
  lease: { include: {
    tenants: { include: { tenant: { select: { fullName: true } } } },
    room: { include: { property: { include: { owner: { select: { fullName: true } } } } } },
  } },
} satisfies Prisma.InvoiceInclude;
type Invoice = Prisma.InvoiceGetPayload<{ include: typeof documentLinks }>;
type Receipt = {
  paymentId: string; issuedAt: Date; transferredAt: Date | null; confirmedByName: string;
  amount: Prisma.Decimal; paidTotal: Prisma.Decimal; remainingTotal: Prisma.Decimal;
  method: string; reference?: string; bankBin?: string; accountNo?: string; accountName?: string | null; transferNote?: string;
};
const statuses: Record<string, string> = { ISSUED: 'Chưa thanh toán', PARTIALLY_PAID: 'Thanh toán một phần', PAID: 'ĐÃ THANH TOÁN', CANCELLED: 'Đã hủy' };
const methods: Record<string, string> = { TRANSFER: 'Chuyển khoản', CASH: 'Tiền mặt', DEPOSIT: 'Bù trừ tiền cọc' };
const banks: Record<string, string> = { '970422': 'MBBank', '970415': 'VietinBank', '970436': 'Vietcombank' };
const local = new Intl.DateTimeFormat('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', dateStyle: 'short', timeStyle: 'short' });
const format = (date: Date) => local.format(date);
const money = (value: Prisma.Decimal) => new Intl.NumberFormat('vi-VN').format(Number(value)) + ' ₫';
const normal = '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf';
const bold = '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf';

export async function makePaymentPdf(invoice: Invoice, receipt?: Receipt) {
  const room = invoice.lease.room;
  const property = room.property;
  const payment = invoiceVietQr(invoice, property);
  const bankBin = receipt ? receipt.bankBin : payment.bankBin;
  const bankAccountNo = receipt ? receipt.accountNo : payment.bankAccountNo;
  const bankAccountName = receipt ? receipt.accountName : payment.bankAccountName;
  const invoiceCode = payment.transferNote;
  const qr = !receipt && payment.payload
    ? await QRCode.toBuffer(payment.payload, { width: 360, margin: 4 })
    : undefined;
  return new Promise<Buffer>((resolve, reject) => {
    const pdf = new PDFDocument({ size: 'A4', margin: 42, info: { Title: receipt ? 'Biên lai thanh toán RentFlow' : 'Hóa đơn thuê trọ RentFlow' } });
    const chunks: Buffer[] = [];
    pdf.on('data', chunk => chunks.push(chunk));
    pdf.on('end', () => resolve(Buffer.concat(chunks)));
    pdf.on('error', reject);
    pdf.font(bold).fontSize(16).fillColor('#08704f').text('RentFlow');
    pdf.moveDown(.5).fontSize(20).fillColor('#17352c').text(receipt ? 'BIÊN LAI THANH TOÁN' : 'HÓA ĐƠN THUÊ TRỌ');
    pdf.font(normal).fontSize(9).fillColor('#486459').text('Chứng từ nội bộ RentFlow · Dùng để đối chiếu thu chi');
    pdf.moveDown();
    const field = (label: string, value: string) => {
      pdf.font(bold).fontSize(9).fillColor('#24473c').text(label + '  ', { continued: true });
      pdf.font(normal).fillColor('#18312a').text(value);
    };
    field('Mã hóa đơn', invoiceCode);
    if (receipt) field('Mã biên lai', 'BL' + receipt.paymentId.replace(/-/g, '').toUpperCase());
    field('Bên cho thuê', property.owner?.fullName ?? property.name);
    field('Người thuê', invoice.lease.tenants.map(row => row.tenant.fullName).join(', ') || 'Chưa ghi nhận');
    field('Khu trọ và phòng', property.name + ' · ' + property.address + ' · ' + room.roomCode);
    field('Mã hợp đồng', invoice.leaseId);
    field('Kỳ thanh toán', invoice.billingPeriod);
    field('Phát hành hóa đơn', format(invoice.issuedAt ?? invoice.createdAt));
    field('Hạn thanh toán', format(invoice.dueDate));
    pdf.moveDown(.8).font(bold).fontSize(11).text('Chi tiết các khoản phí');
    for (const item of invoice.items) {
      field(item.description, [
        item.meterStart !== null && item.meterEnd !== null ? item.meterStart + ' → ' + item.meterEnd : '',
        item.quantity + ' × ' + money(item.snapshotUnitPrice), money(item.lineTotal),
      ].filter(Boolean).join('   ·   '));
    }
    pdf.moveDown(.8);
    field('Tổng hóa đơn', money(invoice.totalAmount));
    field('Đã thanh toán', money(receipt?.paidTotal ?? invoice.paidAmount));
    field('Còn phải trả', money(receipt?.remainingTotal ?? invoice.remainingAmount));
    field('Trạng thái', receipt ? (receipt.remainingTotal.isZero() ? 'ĐÃ THANH TOÁN' : 'Đã xác nhận thanh toán một phần') : (statuses[invoice.status] ?? invoice.status));
    if (receipt) {
      pdf.moveDown(.8);
      field('Số tiền giao dịch', money(receipt.amount));
      field('Phương thức', methods[receipt.method] ?? receipt.method);
      field('Ngày thanh toán', format(receipt.transferredAt ?? receipt.issuedAt));
      field('Ngày phát hành biên lai', format(receipt.issuedAt));
      field('Người xác nhận', receipt.confirmedByName);
      if (receipt.reference) field('Mã giao dịch', receipt.reference);
    }
    if ((receipt?.method === 'TRANSFER' || qr) && bankBin && bankAccountNo) {
      pdf.moveDown(.8);
      field('Tài khoản nhận', [banks[bankBin] ?? bankBin, bankAccountNo, bankAccountName].filter(Boolean).join(' · '));
      field('Nội dung chuyển khoản', receipt?.transferNote ?? invoiceCode);
      if (!receipt && payment.bankNameVerified === false) {
        pdf.font(normal).fontSize(8).text('Tên tài khoản chưa được xác minh qua ngân hàng.');
      }
    }
    if (qr) {
      if (pdf.y + 125 > pdf.page.height - 42) pdf.addPage();
      pdf.moveDown(.4).image(qr, { width: 112, height: 112 });
    }
    pdf.end();
  });
}
