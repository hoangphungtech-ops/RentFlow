const { test } = require('node:test');
const assert = require('node:assert/strict');
const { chromium } = require('playwright-core');
const { randomUUID } = require('node:crypto');
const { deflateSync } = require('node:zlib');
const { join } = require('node:path');

function pngPixel(r = 24, g = 110, b = 85) {
  const crc32 = buffer => {
    let crc = 0xffffffff;
    for (const byte of buffer) {
      crc ^= byte;
      for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
    }
    return (crc ^ 0xffffffff) >>> 0;
  };
  const chunk = (type, data) => {
    const name = Buffer.from(type);
    const length = Buffer.alloc(4); length.writeUInt32BE(data.length);
    const checksum = Buffer.alloc(4); checksum.writeUInt32BE(crc32(Buffer.concat([name, data])));
    return Buffer.concat([length, name, data, checksum]);
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(1, 0); header.writeUInt32BE(1, 4);
  header[8] = 8; header[9] = 2;
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', header), chunk('IDAT', deflateSync(Buffer.from([0, r, g, b]))), chunk('IEND', Buffer.alloc(0)),
  ]);
}

const base = process.env.RENTFLOW_TEST_ORIGIN ?? 'http://127.0.0.1:3000';
const password = process.env.DEMO_PASSWORD;
async function login(page, email) {
  await page.goto(base + '/quan-ly');
  await page.getByRole('textbox', { name: 'Email hoặc tên đăng nhập' }).fill(email + '@rentflow.test');
  await page.getByLabel('Mật khẩu').fill(password);
  await page.getByRole('button', { name: 'Đăng nhập' }).click();
  await page.getByRole('heading', { name: 'Tổng quan' }).waitFor();
}
async function noOverflow(page) {
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
}

async function action(page, title, values, path) {
  const form = page.locator('form').filter({ has: page.getByRole('heading', { name: title, exact: true }) });
  for (const [name,value] of Object.entries(values)) {
    const input = form.locator('[name="' + name + '"]');
    if (await input.evaluate(element => element.tagName === 'SELECT')) await input.selectOption(value);
    else await input.fill(value);
  }
  const response = page.waitForResponse(res => new URL(res.url()).pathname === '/api/' + path && res.request().method() === 'POST');
  await form.getByRole('button').click();
  const result = await response;
  assert.equal(result.status(), 201, path);
  return result.json();
}

test('Browser | admin, renter at 360/768/1366px, trial form and offline recovery', async t => {
  assert.ok(password, 'Set DEMO_PASSWORD in backend/.env and seed demo fixtures');
  const executablePath = process.env.RENTFLOW_BROWSER_EXECUTABLE;
  const browser = await chromium.launch({ ...(executablePath ? { executablePath } : { channel: 'msedge' }), headless: true });
  try {
    for (const width of [360, 768, 1366]) {
      await t.test('RF15 | renter ledger at ' + width + 'px', async () => {
        const page = await browser.newPage({ viewport: { width, height: 900 } });
        try {
          await login(page, 'renter.a');
          await page.getByRole('button', { name: /R101/ }).click();
          await page.getByText('Xem cách tính').click();
          await page.getByText(/220 − 100/).waitFor();
          await page.getByText(/Còn nợ 1\.620\.000/).last().waitFor();
          if (width === 1366 && process.env.RENTFLOW_CAPTURE === '1') {
            await page.locator('.invoice').screenshot({ path: 'public/so-doi-chieu-r101.png' });
          }
          await page.getByRole('button', { name: /R110/ }).click();
          await page.getByText('Xem quyết toán').click();
          await page.getByText(/Hoàn cọc 1\.200\.000/).waitFor();
          await noOverflow(page);
          await page.getByRole('button', { name: 'Đăng xuất' }).click();
          await page.getByRole('heading', { name: 'Đăng nhập RentFlow' }).waitFor();
        } finally { await page.close(); }
      });
    }

    await t.test('RF15 | owner sees scoped rooms and payment forms', async () => {
      const page = await browser.newPage({ viewport: { width: 1366, height: 900 } });
      try {
        await login(page, 'owner.a');
        const tasks = page.getByRole('region', { name: 'Việc cần xử lý' });
        await tasks.getByRole('heading', { name: '1 khoản chờ xác nhận' }).waitFor();
        await tasks.getByRole('button', { name: 'Đối chiếu' }).click();
        await page.getByRole('heading', { name: 'Xác nhận khoản thu' }).waitFor();
        await page.getByRole('button', { name: 'Tổng quan' }).click();
        const evidence = process.env.RENTFLOW_BILLING_CAPTURE_DIR;
        if (evidence) {
          await page.setViewportSize({ width: 360, height: 900 });
          await noOverflow(page);
          await page.screenshot({ path: join(evidence, 'rentflow-dien-thoai.png') });
          await page.setViewportSize({ width: 1366, height: 900 });
        }
        await page.getByRole('button', { name: 'Khu trọ & phòng' }).click();
        await page.getByRole('heading', { name: 'Cập nhật phòng' }).waitFor();
        await page.getByLabel('Tìm phòng').fill('r103');
        await page.getByText('R103', { exact: true }).waitFor();
        assert.equal(await page.getByText('R101', { exact: true }).count(), 0);
        await page.getByRole('button', { name: 'Hóa đơn & thanh toán' }).click();
        await page.getByRole('heading', { name: 'Phát hành hóa đơn' }).waitFor();
        await page.getByRole('button', { name: 'Cài đặt' }).click();
        await page.getByRole('heading', { name: 'Phân quyền theo khu trọ' }).waitFor();
        await noOverflow(page);
      } finally { await page.close(); }
    });

    await t.test('ADMIN UI | role-gated V10 operations at 360px', async () => {
      const page = await browser.newPage({ viewport: { width: 360, height: 900 } });
      const adminPassword = process.env.DEMO_ADMIN_PASSWORD;
      assert.ok(adminPassword, 'Configure backend/.env.admin-demo');
      try {
        await page.goto(base + '/quan-ly');
        await page.getByRole('textbox', { name: 'Email hoặc tên đăng nhập' }).fill('testadmin');
        await page.getByLabel('Mật khẩu', { exact: true }).fill(adminPassword);
        await page.getByRole('button', { name: 'Đăng nhập' }).click();
        await page.getByRole('heading', { name: 'Tổng quan' }).waitFor();
        assert((await page.context().cookies()).some(cookie => cookie.name === 'rentflow_session' && cookie.httpOnly));
        await page.getByRole('button', { name: 'Tài khoản' }).click();
        await page.getByRole('heading', { name: 'Tài khoản' }).waitFor();
        await page.getByRole('button', { name: 'Duyệt tin phòng' }).click();
        await page.getByRole('heading', { name: 'Duyệt tin phòng' }).waitFor();
        await noOverflow(page);
      } finally { await page.close(); }
    });

    await t.test('V10 Integrated | owner revenue, tenant contact/QR, manager scope and meter image preview', async () => {
      const evidence = process.env.RENTFLOW_CAPTURE_DIR;
      const ownerPage = await browser.newPage({ viewport: { width: 1366, height: 950 } });
      try {
        await login(ownerPage, 'testchutro');
        assert.match(ownerPage.url(), /\/owner\/dashboard$/);
        const setup = await ownerPage.evaluate(async () => {
          const headers = { 'X-RentFlow-Web': '1', 'Content-Type': 'application/json' };
          const overview = await fetch('/api/overview', { headers }).then(response => response.json());
          const property = overview.properties[0];
          const saved = await fetch('/api/properties/' + property.id + '/settings', { method: 'POST', headers, body: JSON.stringify({ clusterName: 'Cụm demo A', bankBin: '000000', bankAccount: '0000000000', bankAccountName: 'DEMO - KHONG GIAO DICH' }) });
          if (!saved.ok) throw new Error('Không lưu được dữ liệu demo thử nghiệm: ' + saved.status);
          const phone = await fetch('/api/account/contact', { method: 'POST', headers, body: JSON.stringify({ phone: '+84000000000' }) });
          if (!phone.ok) throw new Error('Không lưu được số điện thoại demo: ' + phone.status);
          return property.id;
        });
        await ownerPage.getByRole('button', { name: 'Báo cáo doanh thu' }).click();
        await ownerPage.getByRole('heading', { name: 'Báo cáo doanh thu', level: 2 }).waitFor();
        await ownerPage.waitForFunction(() => document.querySelectorAll('.revenue-month').length === 12);
        assert.equal(await ownerPage.locator('.revenue-month').count(), 12);
        await ownerPage.locator('.revenue-month').first().click();
        await ownerPage.getByRole('status').getByText(/Tháng 01/).waitFor();
        if (evidence) await ownerPage.screenshot({ path: join(evidence, 'owner-revenue.png'), fullPage: true });
        await ownerPage.getByRole('button', { name: 'Cài đặt' }).click();
        assert.equal(await ownerPage.getByLabel('Số điện thoại').inputValue(), '+84000000000');
        const foreignOwnerRoom = 'a9261100-0000-4000-8000-000000000002';
        const crossOwner = await ownerPage.evaluate(async propertyId => fetch('/api/properties/' + propertyId + '/rooms', { method: 'POST', headers: { 'X-RentFlow-Web': '1', 'Content-Type': 'application/json' }, body: JSON.stringify({ roomCode: 'DENY', baseRentPrice: 1, maxOccupants: 1, status: 'AVAILABLE' }) }).then(response => response.status), foreignOwnerRoom);
        assert.equal(crossOwner, 404);
        assert.ok(setup);
      } finally { await ownerPage.close(); }

      const renterPage = await browser.newPage({ viewport: { width: 768, height: 900 } });
      try {
        await login(renterPage, 'testnguoidung');
        assert.match(renterPage.url(), /\/user\/dashboard$/);
        await renterPage.getByRole('heading', { name: /Liên hệ chủ trọ/ }).waitFor();
        await renterPage.getByRole('link', { name: '+84000000000' }).waitFor();
        await renterPage.getByRole('button', { name: 'Hóa đơn & thanh toán' }).click();
        await renterPage.getByRole('region', { name: 'Bảng kê hóa đơn' }).getByRole('button', { name: 'Xem sổ' }).first().click();
        await renterPage.locator('.payment-qr img').first().waitFor();
        if (evidence) await renterPage.locator('.invoice').first().screenshot({ path: join(evidence, 'tenant-invoice-qr.png') });
        const denied = await renterPage.evaluate(async () => {
          const [overview, report, createInvoice, confirm] = await Promise.all([
            fetch('/api/overview', { headers: { 'X-RentFlow-Web': '1' } }),
            fetch('/api/reports/revenue?year=2026', { headers: { 'X-RentFlow-Web': '1' } }),
            fetch('/api/leases/00000000-0000-4000-8000-000000000000/invoices', { method: 'POST', headers: { 'X-RentFlow-Web': '1', 'Content-Type': 'application/json' }, body: JSON.stringify({ billingPeriod: '2029-12', dueDate: '2029-12-28' }) }),
            fetch('/api/payments/00000000-0000-4000-8000-000000000000/confirm', { method: 'POST', headers: { 'X-RentFlow-Web': '1', 'Content-Type': 'application/json' }, body: '{}' }),
          ]);
          return [report.status, createInvoice.status, confirm.status];
        });
        assert.deepEqual(denied, [403, 403, 403]);
        await renterPage.goto(base + '/owner/dashboard');
        await renterPage.getByRole('heading', { name: 'Không có quyền truy cập' }).waitFor();
        const anonymous = await fetch(base + '/api/overview').then(response => response.status);
        assert.equal(anonymous, 401);
      } finally { await renterPage.close(); }

      const managerPage = await browser.newPage({ viewport: { width: 768, height: 900 } });
      try {
        await login(managerPage, 'testquanly');
        assert.match(managerPage.url(), /\/manager\/dashboard$/);
        const scope = await managerPage.evaluate(async () => {
          const headers = { 'X-RentFlow-Web': '1' };
          const data = await fetch('/api/overview', { headers }).then(response => response.json());
          const foreign = await fetch('/api/properties/a9261100-0000-4000-8000-000000000002/rooms', { method: 'POST', headers: { ...headers, 'Content-Type': 'application/json' }, body: JSON.stringify({ roomCode: 'DENY', baseRentPrice: 1, maxOccupants: 1, status: 'AVAILABLE' }) });
          return { properties: data.properties.map(property => property.id), foreignStatus: foreign.status };
        });
        assert.ok(scope.properties.includes('a9261100-0000-4000-8000-000000000001'));
        assert.ok(!scope.properties.includes('a9261100-0000-4000-8000-000000000002'));
        assert.equal(scope.foreignStatus, 404);
        await managerPage.getByRole('button', { name: 'Điện nước' }).click();
        const meterForm = managerPage.locator('form').filter({ has: managerPage.getByRole('heading', { name: 'Ghi chỉ số và ảnh · Phòng 101' }) });
        for (const [key, value] of Object.entries({ billingPeriod: '2028-12', electricOld: '100', electricNew: '120', waterOld: '20', waterNew: '25' })) await meterForm.locator(`[name="${key}"]`).fill(value);
        const pixel = pngPixel();
        for (const key of ['electricStart', 'electricEnd', 'waterStart', 'waterEnd']) await meterForm.locator(`[name="${key}"]`).setInputFiles({ name: key + '.png', mimeType: 'image/png', buffer: pixel });
        assert.equal(await meterForm.locator('.meter-preview').count(), 4);
        await noOverflow(managerPage);
      } finally { await managerPage.close(); }
    });

    await t.test('RF17/RF19 | trial submission retains inputs on lost connection and succeeds after retry', async () => {
      const page = await browser.newPage({ viewport: { width: 360, height: 800 } });
      try {
        await page.goto(base);
        await page.getByRole('link', { name: 'Quyền riêng tư' }).waitFor();
        const name = 'Khách thử ' + randomUUID().slice(0, 8);
        const button = page.getByRole('button', { name: 'Gửi đăng ký' });
        await page.getByLabel('Họ tên').fill(name);
        await page.getByLabel('Email hoặc số điện thoại').fill('edge-demo@rentflow.test');
        await page.getByLabel('Số phòng').fill('10');
        await page.context().setOffline(true);
        await button.click();
        await page.getByRole('alert').getByText(/Mất kết nối/).waitFor();
        assert.equal(await page.getByLabel('Họ tên').inputValue(), name);
        await page.context().setOffline(false);
        const completion = page.waitForResponse(res => res.url().endsWith('/api/trials') && res.status() === 201);
        await button.click();
        await completion;
        await page.getByRole('status').getByText('Đã lưu.').waitFor();
        await noOverflow(page);
      } finally { await page.close(); }
    });
  } finally { await browser.close(); }
});
