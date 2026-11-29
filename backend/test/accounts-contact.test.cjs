const { test } = require('node:test');
const assert = require('node:assert/strict');
const { RequestMethod } = require('@nestjs/common');
const { PATH_METADATA, METHOD_METADATA } = require('@nestjs/common/constants');
const { AccountManagement } = require('../dist/src/accounts.js');
const { db } = require('../dist/src/auth.js');

const controller = new AccountManagement();
const owner = { id: 'owner-test-id', role: 'OWNER' };

async function withTransactionMock(callback) {
  const original = db.$transaction;
  const writes = { user: [], audit: [] };
  db.$transaction = async work => work({
    user: { update: async args => { writes.user.push(args); return { phone: args.data.phone }; } },
    audit: { create: async args => { writes.audit.push(args); return {}; } },
  });
  try { return await callback(writes); }
  finally { db.$transaction = original; }
}

test('contact endpoint is POST account/contact', () => {
  assert.equal(Reflect.getMetadata(PATH_METADATA, AccountManagement.prototype.updateContact), 'account/contact');
  assert.equal(Reflect.getMetadata(METHOD_METADATA, AccountManagement.prototype.updateContact), RequestMethod.POST);
});

test('OWNER contact update accepts +84 and domestic phone numbers', async t => {
  for (const phone of ['+84912345678', '0912345678']) {
    await t.test(phone, async () => withTransactionMock(async writes => {
      const result = await controller.updateContact({ actor: owner }, { phone });
      assert.deepEqual(result, { phone });
      assert.equal(writes.user[0].where.id, owner.id);
      assert.equal(writes.user[0].data.phone, phone);
      assert.equal(writes.audit[0].data.action, 'PROFILE_CONTACT_UPDATED');
    }));
  }
});

test('OWNER can clear the phone with an empty value', async () => withTransactionMock(async writes => {
  const result = await controller.updateContact({ actor: owner }, { phone: '   ' });
  assert.deepEqual(result, { phone: null });
  assert.equal(writes.user[0].data.phone, null);
}));

test('invalid phone values are rejected before database writes', async t => {
  for (const phone of ['not-a-phone', '1234567', '+84 12AB 5678']) {
    await t.test(phone, async () => {
      await assert.rejects(controller.updateContact({ actor: owner }, { phone }), error => error.getStatus?.() === 400);
    });
  }
});

test('only OWNER can update contact details', async t => {
  for (const role of ['RENTER', 'STAFF', 'ACCOUNTANT']) {
    await t.test(role, async () => {
      await assert.rejects(controller.updateContact({ actor: { id: 'non-owner-id', role } }, { phone: '+84912345678' }),
        error => error.getStatus?.() === 403);
    });
  }
});