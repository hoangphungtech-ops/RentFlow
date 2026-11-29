const { test } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { PrismaClient } = require('@prisma/client');

const origin = process.env.RENTFLOW_TEST_ORIGIN;
const password = process.env.DEMO_PASSWORD;

test('Rental order is scoped, approved, confirmed and stored in MySQL', async () => {
  assert.ok(origin && password, 'Use a dedicated demo stack with DEMO_PASSWORD');
  const db = new PrismaClient();
  const url = new URL(process.env.DATABASE_URL);
  assert.match(url.pathname, /^\/(rentflow_v10_demo|rentflow_v12_qa_[0-9a-f]{8})$/);
  const sessions = [];
  async function request(path, { token, body, status = body === undefined ? 200 : 201 } = {}) {
    const response = await fetch(origin + '/api/' + path, {
      method: body === undefined ? 'GET' : 'POST',
      headers: { ...(token ? { Authorization: 'Bearer ' + token } : {}),
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(15000),
    });
    assert.equal(response.status, status, path);
    return response.json();
  }
  async function login(identifier) {
    const { token } = await request('login', { body: { identifier, password }, status: 200 });
    sessions.push(token);
    return token;
  }
  try {
    const ownerToken = await login('testchutro');
    const adminToken = await login('testadmin');
    const renterToken = await login('testnguoidung');
    const outsideToken = await login('testnguoidung2');
    const { properties } = await request('overview', { token: ownerToken });
    const room = await request('properties/' + properties[0].id + '/rooms', {
      token: ownerToken, body: { roomCode: 'QA-' + randomUUID().slice(0, 8), baseRentPrice: 3000000, maxOccupants: 2 },
    });
    await request('v10/manager/rooms/' + room.id + '/listing', { token: ownerToken, body: { floorArea: 22 } });
    await request('v10/admin/rooms/' + room.id, { token: adminToken, body: { approve: true } });
    const path = 'v10/listings/' + room.id + '/bookings';
    const body = { kind: 'RENT', note: 'Kiểm thử yêu cầu thuê' };
    const order = await request(path, { token: renterToken, body });
    assert.equal(order.status, 'PENDING');
    await request(path, { token: renterToken, body, status: 409 });
    const review = 'v10/manager/bookings/' + order.id;
    const approved = await request(review, { token: ownerToken, body: { approve: true } });
    assert.equal(approved.status, 'APPROVED');
    const confirmation = 'v10/user/bookings/' + order.id + '/confirm';
    await request(confirmation, { token: outsideToken, body: {}, status: 404 });
    const confirmed = await request(confirmation, { token: renterToken, body: {} });
    assert.equal(confirmed.status, 'CONFIRMED');
    const stored = await db.bookingRequest.findUniqueOrThrow({ where: { id: order.id } });
    assert.equal(stored.status, 'CONFIRMED');
    assert.equal(stored.holdFlag, 1);
    assert.equal(await db.audit.count({ where: { entityId: order.id, action: 'BOOKING_REVIEWED' } }), 1);
  } finally {
    await Promise.allSettled(sessions.map(token => fetch(origin + '/api/logout', {
      method: 'POST', headers: { Authorization: 'Bearer ' + token }, signal: AbortSignal.timeout(3000),
    })));
    await db.$disconnect();
  }
});
