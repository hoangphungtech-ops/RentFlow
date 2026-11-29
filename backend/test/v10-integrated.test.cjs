const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { access } = require('node:fs/promises');
const { join } = require('node:path');
const sharp = require('sharp');
const { PrismaClient } = require('@prisma/client');

const db = new PrismaClient();
const base = process.env.RENTFLOW_TEST_ORIGIN ?? 'http://127.0.0.1:3004';
const tokens = [];
async function call(path, { token, method = 'GET', body, expected } = {}) {
  const response = await fetch(base + '/api/' + path, {
    method,
    headers: { 'X-RentFlow-Web': '1', ...(token ? { Authorization: 'Bearer ' + token } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(15000),
  });
  const value = await response.json().catch(() => null);
  if (expected !== undefined) assert.equal(response.status, expected, path + ': ' + JSON.stringify(value));
  return { response, value };
}
async function login(identifier) {
  const response = await fetch(base + '/api/login', { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ identifier, password: process.env.DEMO_PASSWORD }), signal: AbortSignal.timeout(15000) });
  const value = await response.json();
  assert.equal(response.status, 200, 'login: ' + JSON.stringify(value));
  assert.ok(value.token, 'Login must return a session token');
  tokens.push(value.token);
  return value.token;
}
after(async () => {
  for (const token of tokens) await call('logout', { token, method: 'POST', body: {}, expected: 200 }).catch(() => {});
  await db.$disconnect();
});

test('V10 Integrated | cluster, contact privacy, meter evidence, payment confirmation and revenue scope', async () => {
  assert.ok(process.env.DEMO_PASSWORD);
  const owner = await db.user.findUniqueOrThrow({ where: { username: 'testchutro' } });
  const renter = await db.user.findUniqueOrThrow({ where: { username: 'testnguoidung' } });
  const property = await db.property.findFirstOrThrow({ where: { ownerId: owner.id }, orderBy: { createdAt: 'asc' } });
  const lease = await db.lease.findFirstOrThrow({
    where: { room: { propertyId: property.id }, status: 'ACTIVE', tenants: { some: { representative: true, tenant: { userId: renter.id } } } },
    include: { room: true },
  });
  const ownerToken = await login('testchutro');
  const renterToken = await login('testnguoidung');
  const managerToken = await login('testquanly');

  const settings = await call('properties/' + property.id + '/settings', { token: ownerToken, method: 'POST', body: {
    clusterName: 'Cụm demo A', bankBin: '000000', bankAccount: '0000000000', bankAccountName: 'DEMO - KHONG GIAO DICH',
  }, expected: 201 });
  assert.equal(settings.value.clusterName, 'Cụm demo A');
  assert.equal(settings.value.bankBin, '000000');
  await call('properties/' + property.id + '/settings', { token: managerToken, method: 'POST', body: { clusterName: 'Không được phép' }, expected: 403 });
  await call('account/contact', { token: ownerToken, method: 'POST', body: { phone: '+84000000000' }, expected: 201 });
  await call('account/contact', { token: renterToken, method: 'POST', body: { phone: '0912345678' }, expected: 403 });
  const renterOverview = await call('overview', { token: renterToken, expected: 200 });
  assert.deepEqual(renterOverview.value.ownerContacts.map(item => item.propertyId), [property.id]);
  assert.equal(renterOverview.value.ownerContacts[0].phone, '+84000000000');
  for (const [serviceType, serviceName, unit, unitPrice] of [['ELECTRICITY', 'Demo điện', 'kWh', 1000], ['WATER', 'Demo nước', 'm³', 500]]) {
    const existingRate = await db.utilityRate.findFirst({ where: { propertyId: property.id, serviceType } });
    if (!existingRate) await call('properties/' + property.id + '/rates', { token: ownerToken, method: 'POST', body: { serviceType, serviceName, unit, unitPrice, effectiveFrom: '2027-01-01' }, expected: 201 });
  }

  let billingPeriod;
  for (const year of [2028, 2027]) {
    for (let month = 1; month <= 12; month++) {
      const candidate = `${year}-${String(month).padStart(2, '0')}`;
      const [reading, invoice] = await Promise.all([
        db.meterReading.findUnique({ where: { roomId_billingPeriod: { roomId: lease.roomId, billingPeriod: candidate } } }),
        db.invoice.findFirst({ where: { leaseId: lease.id, billingPeriod: candidate, status: { not: 'CANCELLED' } } }),
      ]);
      if (!reading && !invoice) { billingPeriod = candidate; break; }
    }
    if (billingPeriod) break;
  }
  assert.ok(billingPeriod, 'A free test billing period must exist on this fresh demo DB');
  async function uploadEvidence() {
    const png = await sharp({ create: { width: 8, height: 8, channels: 3, background: '#246e55' } }).png().toBuffer();
    const form = new FormData();
    for (const [key, value] of Object.entries({ billingPeriod, electricOld: '100', electricNew: '125', waterOld: '30', waterNew: '35' })) form.append(key, value);
    for (const key of ['electricStart', 'electricEnd', 'waterStart', 'waterEnd']) form.append(key, new Blob([png], { type: 'image/png' }), key + '.png');
    return fetch(base + '/api/v10/manager/rooms/' + lease.roomId + '/meter-reading-images', {
      method: 'POST', headers: { Authorization: 'Bearer ' + ownerToken, 'X-RentFlow-Web': '1' }, body: form,
    });
  }
  let uploaded = await uploadEvidence();
  assert.equal(uploaded.status, 201, await uploaded.text());
  const reading = await db.meterReading.findUniqueOrThrow({ where: { roomId_billingPeriod: { roomId: lease.roomId, billingPeriod } } });
  let images = await db.meterReadingImage.findMany({ where: { readingId: reading.id } });
  assert.deepEqual(images.map(image => image.kind).sort(), ['ELECTRIC_END', 'ELECTRIC_START', 'WATER_END', 'WATER_START']);
  const oldKeys = images.map(image => image.storageKey);
  for (const key of oldKeys) await access(join(process.env.UPLOAD_DIR, 'rooms', key));
  uploaded = await uploadEvidence();
  assert.equal(uploaded.status, 201, await uploaded.text());
  images = await db.meterReadingImage.findMany({ where: { readingId: reading.id } });
  assert.ok(images.every(image => !oldKeys.includes(image.storageKey)), 'Replacement must rotate physical file keys');
  for (const key of oldKeys) await assert.rejects(access(join(process.env.UPLOAD_DIR, 'rooms', key)));

  const dueDate = billingPeriod + '-28';
  const issued = await call('leases/' + lease.id + '/invoices', { token: ownerToken, method: 'POST', body: { billingPeriod, dueDate }, expected: 201 });
  const invoiceId = issued.value.id;
  const tenantImages = await call('v10/invoices/' + invoiceId + '/meter-reading-images', { token: renterToken, expected: 200 });
  assert.equal(tenantImages.value.length, 4);
  const photo = await fetch(base + '/api/v10/invoices/' + invoiceId + '/meter-reading-images/' + tenantImages.value[0].id, { headers: { Authorization: 'Bearer ' + renterToken, 'X-RentFlow-Web': '1' } });
  assert.equal(photo.status, 200);
  assert.equal(photo.headers.get('content-type'), 'image/webp');
  assert.equal((await call('v10/invoices/' + invoiceId + '/meter-reading-images', { token: managerToken, expected: 200 })).value.length, 4);
  await call('v10/invoices/' + invoiceId + '/meter-reading-images/' + tenantImages.value[0].id, { token: renterToken, method: 'DELETE', expected: 403 });

  const payment = await call('invoices/' + invoiceId + '/payments', { token: renterToken, method: 'POST', body: { amount: 1000, method: 'TRANSFER', requestKey: randomUUID() }, expected: 201 });
  await call('payments/' + payment.value.id + '/confirm', { token: managerToken, method: 'POST', body: {}, expected: 403 });
  await call('payments/' + payment.value.id + '/confirm', { token: ownerToken, method: 'POST', body: {}, expected: 201 });
  await call('payments/' + payment.value.id + '/confirm', { token: ownerToken, method: 'POST', body: {}, expected: 201 });
  const confirmed = await db.payment.findUniqueOrThrow({ where: { id: payment.value.id } });
  assert.equal(confirmed.confirmedById, owner.id);
  assert.ok(confirmed.confirmedAt);
  assert.equal(await db.audit.count({ where: { entityId: payment.value.id, action: 'PAYMENT_CONFIRMED' } }), 1, 'Repeated confirmation must not duplicate audit events');
  const afterPayment = await call('overview', { token: renterToken, expected: 200 });
  assert.ok(afterPayment.value.notifications.some(item => item.message.includes(lease.room.roomCode) && item.message.includes(billingPeriod) && item.message.includes('1000 VNĐ')));

  const report = await call('reports/revenue?year=' + billingPeriod.slice(0, 4), { token: ownerToken, expected: 200 });
  assert.equal(report.value.months.length, 12);
  for (const key of ['accrued', 'received', 'outstanding']) assert.equal(report.value.months.reduce((sum, row) => sum + row[key], 0), report.value.totals[key]);
  const direct = await db.invoice.findMany({ where: { lease: { room: { propertyId: property.id } }, billingPeriod: { startsWith: billingPeriod.slice(0, 4) }, status: { notIn: ['DRAFT', 'CANCELLED'] } }, select: { billingPeriod: true, totalAmount: true, payments: { where: { status: 'CONFIRMED', method: { not: 'DEPOSIT' } }, select: { amount: true } } } });
  const expectedAccrued = direct.filter(row => row.billingPeriod === billingPeriod).reduce((sum, row) => sum + Number(row.totalAmount), 0);
  const selectedMonth = report.value.months.find(row => row.month === billingPeriod.slice(5));
  assert.equal(selectedMonth.accrued, expectedAccrued);
  await call('reports/revenue?year=' + billingPeriod.slice(0, 4), { token: renterToken, expected: 403 });

  const deletedStorage = (await db.meterReadingImage.findUniqueOrThrow({ where: { id: tenantImages.value[0].id } })).storageKey;
  await call('v10/invoices/' + invoiceId + '/meter-reading-images/' + tenantImages.value[0].id, { token: ownerToken, method: 'DELETE', expected: 200 });
  const deletedImage = await db.meterReadingImage.findUnique({ where: { id: tenantImages.value[0].id } });
  assert.equal(deletedImage, null);
  await assert.rejects(access(join(process.env.UPLOAD_DIR, 'rooms', deletedStorage)), { code: 'ENOENT' });
});
