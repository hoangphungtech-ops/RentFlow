const assert = require('node:assert/strict')
const { mkdir } = require('node:fs/promises')
const { join } = require('node:path')
const { chromium } = require('playwright-core')

const origin = process.env.RENTFLOW_TEST_ORIGIN
const password = process.env.DEMO_PASSWORD
const screenshots = process.env.RENTFLOW_SCREENSHOTS
const headers = { 'X-RentFlow-Web': '1' }
const sizes = [360, 390, 768, 1366, 1920]

async function run() {
  assert.ok(origin && password)
  if (screenshots) await mkdir(screenshots, { recursive: true })
  const browser = await chromium.launch({ executablePath: process.env.RENTFLOW_BROWSER_EXECUTABLE, headless: true })
  const contexts = []
  async function login(identifier, portal) {
    const context = await browser.newContext({ viewport: { width: 1366, height: 900 } })
    contexts.push(context)
    const page = await context.newPage()
    await page.goto(origin + '/login')
    await page.locator('input[name=identifier]').fill(identifier)
    await page.locator('input[name=password]').fill(password)
    await page.getByRole('button', { name: 'Đăng nhập', exact: true }).click()
    await page.waitForURL('**/' + portal + '/dashboard')
    return page
  }
  async function responsive(page, label) {
    for (const width of sizes) {
      await page.setViewportSize({ width, height: 900 })
      await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
      assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), label + ' overflow at ' + width)
      if (screenshots && [390, 1366].includes(width)) await page.screenshot({ path: join(screenshots, label + '-' + width + '.png') })
    }
  }
  async function json(page, path) {
    const response = await page.request.get(origin + '/api/' + path, { headers })
    assert.equal(response.status(), 200, path)
    return response.json()
  }
  try {
    const owner2 = await login('testchutro2', 'owner')
    const foreign = (await json(owner2, 'overview')).properties[0].id
    await owner2.context().close()
    for (const [account, role] of [['testchutro', 'owner'], ['testquanly', 'manager']]) {
      const page = await login(account, role)
      const operations = page.getByRole('region', { name: 'Vận hành theo khu trọ' })
      await operations.getByRole('heading', { name: 'Phòng đang thuê' }).waitFor()
      const own = (await json(page, 'overview')).properties[0].id
      const selector = operations.getByLabel('Khu trọ')
      await selector.selectOption(own)
      const summary = await json(page, 'operations/summary?propertyId=' + own)
      assert.equal(Boolean(summary.finances), role === 'owner')
      const forbidden = await page.request.get(origin + '/api/operations/summary?propertyId=' + foreign, { headers })
      assert.equal(forbidden.status(), 404)
      if (role === 'manager') {
        const room = (await json(page, 'overview')).properties[0].rooms[0]
        const denied = await page.request.post(origin + '/api/rooms/' + room.id + '/settings', {
          headers, data: { baseRentPrice: Number(room.baseRentPrice) + 1, maxOccupants: room.maxOccupants, status: room.status },
        })
        assert.equal(denied.status(), 403)
      }
      await operations.getByRole('button', { name: 'Bảng', exact: true }).click()
      await operations.getByRole('table').first().waitFor()
      await responsive(page, role)
      await page.context().close()
      console.log('PASS ' + role + ' scope, operations dashboard and responsive')
    }
    const renter = await login('testnguoidung', 'user')
    await renter.locator('.rental-card').first().waitFor()
    const forbidden = await renter.request.get(origin + '/api/operations/summary', { headers })
    assert.equal(forbidden.status(), 403)
    const first = renter.locator('.rental-card').first()
    const title = await first.getByRole('heading').innerText()
    await renter.getByLabel('Tìm phòng, tuyến đường, khu vực').fill(title.normalize('NFD').replace(/\p{M}/gu, '').replace(/[đĐ]/g, 'd'))
    await renter.locator('.rental-card').first().waitFor()
    await first.getByRole('button', { name: 'Lưu yêu thích' }).click()
    await first.getByRole('button', { name: 'So sánh' }).click()
    await renter.getByRole('heading', { name: 'So sánh 1/3 phòng' }).waitFor()
    await renter.getByRole('navigation', { name: 'Điều hướng người thuê' }).getByRole('button', { name: 'Yêu thích' }).click()
    await renter.getByRole('button', { name: 'Bỏ lưu' }).waitFor()
    await responsive(renter, 'renter')
    await renter.locator('.rental-card').first().getByRole('link', { name: 'Xem chi tiết' }).click()
    await renter.waitForURL('**/user/rooms/*')
    await renter.getByRole('heading', { name: 'Ước tính chi phí mỗi tháng' }).waitFor()
    await responsive(renter, 'room-detail')
    console.log('PASS renter search, favorite, compare, detail and responsive')
    await renter.context().close()
    const staff = await login('testnhanvien', 'staff')
    await staff.getByRole('heading', { name: 'Công việc được giao' }).waitFor()
    const staffStats = await json(staff, 'workspace/staff')
    assert.equal(typeof staffStats.metersMissing, 'number')
    assert.equal((await staff.request.get(origin + '/api/workspace/accountant', { headers })).status(), 403)
    await responsive(staff, 'staff')
    await staff.context().close()
    console.log('PASS staff assigned dashboard, finance restriction and responsive')

    const accountant = await login('testketoan', 'accountant')
    await accountant.getByRole('heading', { name: 'Tổng quan tài chính' }).waitFor()
    const finances = await json(accountant, 'workspace/accountant')
    assert.match(finances.received, /^\d+(\.\d+)?$/)
    assert.equal((await accountant.request.get(origin + '/api/workspace/accountant?propertyId=' + foreign, { headers })).status(), 404)
    assert.equal((await accountant.request.get(origin + '/api/workspace/admin/accounts', { headers })).status(), 403)
    await responsive(accountant, 'accountant')
    await accountant.context().close()
    console.log('PASS accountant dashboard, property isolation and responsive')

    const admin = await login('testadmin', 'admin')
    await admin.getByRole('button', { name: 'Xem tài khoản', exact: true }).click()
    await admin.getByLabel('Tìm tài khoản').fill('testnhanvien')
    await admin.getByRole('button', { name: 'Tìm', exact: true }).click()
    await admin.getByText('testnhanvien@rentflow.test', { exact: false }).waitFor()
    const result = await json(admin, 'workspace/admin/accounts?role=STAFF&status=active&page=1')
    assert(result.rows.length && result.rows.every(row => row.role === 'STAFF' && !row.lockedAt))
    assert(result.rows.every(row => !('passwordHash' in row) && !('sessionToken' in row)))
    assert.equal((await admin.request.get(origin + '/api/workspace/accountant', { headers })).status(), 403)
    await admin.getByRole('button', { name: 'Sức khỏe dịch vụ', exact: true }).click()
    await admin.getByRole('button', { name: 'Kiểm tra ngay' }).click()
    await admin.getByText('API và MySQL đang phản hồi.').waitFor()
    await responsive(admin, 'admin')
    console.log('PASS admin accounts filter, scoped access, service health and responsive')
  } finally {
    await Promise.allSettled(contexts.map(context => context.close()))
    await browser.close()
  }
}

run().catch(error => { console.error(error); process.exitCode = 1 })
