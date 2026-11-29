const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { PrismaClient, UserRoleStub } = require('@prisma/client');

const db = new PrismaClient();
const base = process.env.RENTFLOW_TEST_ORIGIN ?? 'http://127.0.0.1:3004';
const tokens = [];
async function api(path, { token, method = 'GET', body, expected } = {}) {
  const response = await fetch(base + '/api/' + path, {
    method,
    headers: { 'X-RentFlow-Web': '1', ...(token ? { Authorization: 'Bearer ' + token } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(12000),
  });
  const value = await response.json().catch(() => null);
  if (expected !== undefined) assert.equal(response.status, expected, path + ': ' + JSON.stringify(value));
  return { response, value };
}
async function login(username, password = process.env.DEMO_PASSWORD, expected = 200) {
  const response = await fetch(base + '/api/login', { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ identifier: username, password }), signal: AbortSignal.timeout(12000) });
  const value = await response.json();
  assert.equal(response.status, expected, 'login ' + username);
  if (expected === 200) { assert.ok(value.token); tokens.push(value.token); }
  return value;
}
after(async () => {
  for (const token of tokens) await api('logout', { token, method: 'POST', body: {}, expected: 200 }).catch(() => {});
  await db.$disconnect();
});

test('V10 RBAC | demo database, actual roles, login, scoped APIs and privilege denial', async () => {
  assert.ok(process.env.DEMO_PASSWORD);
  const target = new URL(process.env.DATABASE_URL);
  assert.equal(target.hostname, '127.0.0.1');
  assert.equal(target.port, '33318');
  assert.equal(target.pathname, '/rentflow');
  const enumRoles = Object.values(UserRoleStub);
  assert.deepEqual(enumRoles.sort(), ['ACCOUNTANT', 'ADMIN', 'MANAGER', 'OWNER', 'RENTER', 'STAFF']);

  const users = await db.user.findMany({ where: { username: { in: ['testchutro', 'testnguoidung', 'testquanly'] } },
    select: { id: true, username: true, role: true, lockedAt: true, isDemo: true, managedById: true,
      ownedProperties: { select: { id: true } }, access: { select: { propertyId: true } }, tenantProfiles: { select: { propertyId: true } } } });
  assert.equal(users.length, 3);
  const byName = Object.fromEntries(users.map(user => [user.username, user]));
  assert.equal(byName.testchutro.role, 'OWNER');
  assert.equal(byName.testnguoidung.role, 'RENTER');
  assert.equal(byName.testquanly.role, 'MANAGER');
  assert.ok(users.every(user => user.isDemo && !user.lockedAt));
  const mainProperty = 'a9261100-0000-4000-8000-000000000001';
  const otherProperty = 'a9261100-0000-4000-8000-000000000002';
  assert.ok(byName.testchutro.ownedProperties.some(item => item.id === mainProperty));
  assert.ok(byName.testnguoidung.tenantProfiles.some(item => item.propertyId === mainProperty));
  assert.deepEqual(byName.testquanly.access.map(item => item.propertyId), [mainProperty]);
  assert.equal(byName.testquanly.managedById, byName.testchutro.id);
  const mainRoom = await db.room.findFirstOrThrow({ where: { propertyId: mainProperty } });
  const foreignRoom = await db.room.findFirstOrThrow({ where: { propertyId: otherProperty } });
  const foreignLease = await db.lease.findFirstOrThrow({ where: { tenants: { some: { tenant: { user: { username: 'testnguoidung2' } } } } } });

  const owner = await login('testchutro');
  const renter = await login('testnguoidung');
  const manager = await login('testquanly');
  await login('testchutro', 'incorrect-demo-password', 401);
  const [ownerMe, renterMe, managerMe] = await Promise.all([
    api('v10/me', { token: owner.token, expected: 200 }), api('v10/me', { token: renter.token, expected: 200 }), api('v10/me', { token: manager.token, expected: 200 }),
  ]);
  assert.deepEqual([ownerMe.value.role, renterMe.value.role, managerMe.value.role], ['OWNER', 'RENTER', 'MANAGER']);
  assert.deepEqual([ownerMe.value.portal, renterMe.value.portal, managerMe.value.portal], ['owner', 'user', 'manager']);
  await api('overview', { token: owner.token, expected: 200 });
  const renterOverview = await api('overview', { token: renter.token, expected: 200 });
  assert.ok(renterOverview.value.leases.every(lease => lease.tenants.some(link => link.tenant.id)));
  assert.equal(renterOverview.value.properties.length, 0, 'Renter overview must not expose owner property administration data');
  assert.ok(renterOverview.value.ownerContacts.every(item => item.propertyId === mainProperty));
  const managerOverview = await api('overview', { token: manager.token, expected: 200 });
  assert.ok(managerOverview.value.properties.some(property => property.id === mainProperty));
  assert.ok(managerOverview.value.properties.every(property => property.id !== otherProperty));

  await api('overview', { expected: 401 });
  await api('reports/revenue?year=2026', { token: renter.token, expected: 403 });
  await api('leases/' + randomUUID() + '/invoices', { token: renter.token, method: 'POST', body: { billingPeriod: '2029-12', dueDate: '2029-12-28' }, expected: 403 });
  await api('payments/' + randomUUID() + '/confirm', { token: renter.token, method: 'POST', body: {}, expected: 403 });
  await api('payments/' + randomUUID() + '/confirm', { token: manager.token, method: 'POST', body: {}, expected: 403 });
  await api('v10/manager/rooms/' + mainRoom.id + '/meter-reading-images', { token: renter.token, method: 'POST', body: {}, expected: 403 });
  await api('leases/' + foreignLease.id + '/ledger', { token: renter.token, expected: 404 });
  await api('rooms/' + foreignRoom.id + '/history', { token: owner.token, expected: 404 });
  await api('rooms/' + foreignRoom.id + '/history', { token: manager.token, expected: 404 });
  await api('properties/' + otherProperty + '/rooms', { token: manager.token, method: 'POST', body: { roomCode: 'DENY', baseRentPrice: 1, maxOccupants: 1, status: 'AVAILABLE' }, expected: 404 });
  await api('accounts/' + byName.testquanly.id + '/profile', { token: manager.token, method: 'POST', body: { fullName: 'Không đổi role', username: 'testquanly', role: 'OWNER' }, expected: 403 });
  await api('accounts/' + byName.testnguoidung.id + '/profile', { token: renter.token, method: 'POST', body: { fullName: 'Không đổi role', username: 'testnguoidung', role: 'OWNER' }, expected: 403 });
  await api('properties/' + mainProperty + '/settings', { token: manager.token, method: 'POST', body: { clusterName: 'Không được sửa' }, expected: 403 });
});
