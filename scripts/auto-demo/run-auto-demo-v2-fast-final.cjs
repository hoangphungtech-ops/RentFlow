const assert = require('node:assert/strict')
const { execFileSync } = require('node:child_process')
const { readFile, mkdir, writeFile } = require('node:fs/promises')
const { appendFileSync } = require('node:fs')
const { join } = require('node:path')
const { setTimeout: delay } = require('node:timers/promises')

function loadPlaywright() {
  if (process.env.RENTFLOW_PLAYWRIGHT) return require(process.env.RENTFLOW_PLAYWRIGHT)
  try { return require('../../web/node_modules/playwright-core') }
  catch (error) { if (error.code !== 'MODULE_NOT_FOUND') throw error }
  try { return require('playwright-core') }
  catch (error) { if (error.code !== 'MODULE_NOT_FOUND') throw error }
  try {
    const directory = execFileSync('python', ['-c', 'import playwright; print(playwright.__path__[0])'], { encoding: 'utf8' }).trim()
    return require(join(directory, 'driver', 'package'))
  } catch {
    throw new Error('Playwright is required. Install the web dependencies or provide RENTFLOW_PLAYWRIGHT.')
  }
}

const { runBrowserSync, runNativeSync } = require('./booking-sync.cjs')
const verify = process.argv.includes('--verify')
const tour = process.argv.includes('--tour')
const final = process.argv.includes('--final')
const live = process.argv.includes('--live')
const android = process.argv.includes('--android')
const native = process.argv.includes('--native')
const index = process.argv.indexOf('--evidence')
const evidence = index === -1 ? null : process.argv[index + 1]
const password = process.env.DEMO_PASSWORD
const origin = new URL(process.env.RENTFLOW_DEMO_ORIGIN || 'http://127.0.0.1:32516')
assert(['127.0.0.1', 'localhost', '[::1]'].includes(origin.hostname), 'Use the local RentFlow demo origin.')
if (!tour) {
  assert.equal(origin.port, '32516', 'Luồng ghi yêu cầu chỉ chạy trên QA cổng 32516.')
  assert.equal(process.env.RENTFLOW_QA_VERIFIED, '1', 'Chạy qua RUN-AUTO-DEMO.ps1 để xác minh đúng container QA.')
}
assert(password, 'Set DEMO_PASSWORD or run the PowerShell launcher to enter it.')

async function main() {
  const { chromium } = loadPlaywright()
  const html = await readFile(join(__dirname, 'phone.html'), 'utf8')
  if (evidence) {
    await mkdir(evidence, { recursive: true })
    if (live) {
      const logfile = join(evidence, 'demo.log')
      await writeFile(logfile, '')
      for (const method of ['log', 'error']) {
        const output = console[method].bind(console)
        console[method] = (...args) => {
          output(...args)
          appendFileSync(logfile, args.map(String).join(' ') + '\n')
        }
      }
    }
  }
  const browser = await chromium.launch({
    channel: 'msedge', headless: verify, args: ['--mute-audio', ...(live ? ['--start-fullscreen'] : ['--window-size=1440,1000'])],
  })
  async function capturePage(page, name) {
    if (evidence) await page.screenshot({ path: join(evidence, name + '.png'), animations: 'disabled' })
  }
  let leaveOpen = false
  let board
  try {
    if (native) {
      await runNativeSync({ browser, origin, password, verify, capturePage })
      return
    }
    const page = await browser.newPage({ viewport: verify ? { width: 1440, height: 900 } : null, serviceWorkers: 'block', reducedMotion: 'reduce' })
    const errors = []
    page.on('pageerror', error => errors.push(error.message))
    page.on('response', response => {
      if (response.status() >= 500 && response.url().includes('/api/')) errors.push(response.status() + ' ' + response.url())
    })
    page.setDefaultTimeout(15000)
    const shellUrl = new URL('/__rentflow_auto_demo__', origin).href
    await page.addInitScript(() => {
      window.addEventListener('submit', event => {
        if (location.pathname === '/login' && event.target instanceof HTMLFormElement) event.preventDefault()
      })
    })
    await page.route(url => url.origin === origin.origin && url.pathname === '/login' && url.searchParams.has('password'),
      route => route.abort())
    if (live) await page.route(url => url.pathname === '/login' && url.searchParams.has('password'), route => route.abort())
    await page.route(shellUrl, route => route.fulfill({ contentType: 'text/html; charset=utf-8', body: html }))
    if (!live) await page.goto(shellUrl)
    const frame = page.frameLocator('iframe')
    const device = page.locator('.device')
    const icon = page.getByRole('button', { name: 'RentFlow', exact: true })
    const quick = frame.getByRole('navigation', { name: /Điều hướng nhanh/ })
    const menu = frame.getByRole('navigation', { name: 'Quản lý', exact: true })
    const start = performance.now()

    async function scene(label, end, act, clock = start) {
      await act()
      assert.deepEqual(errors, [])
      console.log('PASS', label, ((performance.now() - clock) / 1000).toFixed(2) + 's')
      if (!verify) await delay(Math.max(0, end * 1000 - (performance.now() - clock)))
    }
    async function capture(name) {
      if (evidence) await page.screenshot({ path: join(evidence, name + '.png'), animations: 'disabled' })
    }
    async function hold(milliseconds) {
      if (!verify) await delay(milliseconds)
    }
    async function home(mode) {
      const button = page.getByRole('button', { name: 'Home' })
      if (await button.isVisible()) await button.click()
      await page.evaluate(mode => window.setRentFlowDevice(mode), mode)
      await icon.waitFor()
      assert(await icon.locator('img').evaluate(async image => { await image.decode(); return image.naturalWidth > 0 }))
      assert.equal(await device.getAttribute('data-open'), 'false')
      assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
    }
    async function open() {
      const area = await icon.boundingBox()
      assert(area, 'RentFlow icon is visible')
      const pointer = page.locator('.pointer')
      await page.mouse.move(area.x + 95, area.y + 115)
      await pointer.evaluate(element => { element.dataset.show = 'true' })
      await page.mouse.move(area.x + area.width / 2, area.y + area.height / 2, { steps: 28 })
      if (!verify) await delay(450)
      await page.mouse.click(area.x + area.width / 2, area.y + area.height / 2)
      await pointer.evaluate(element => { element.dataset.show = 'false' })
      await frame.locator('[name=identifier]').waitFor()
      const dimensions = await frame.locator('body').evaluate(() => [innerWidth, innerHeight])
      assert.deepEqual(dimensions, await device.getAttribute('data-device') === 'ios' ? [390, 844] : [412, 915])
    }
    async function login(account, portal) {
      // The link appears after the login page has hydrated and installed its form handler.
      await frame.locator('.portal-login .demo-mode-link').waitFor()
      await frame.locator('[name=identifier]').fill(account)
      await frame.locator('[name=password]').fill(password)
      const child = page.mainFrame().childFrames()[0]
      await Promise.all([
        child.waitForURL('**/' + portal + '/dashboard'),
        frame.getByRole('button', { name: 'Đăng nhập', exact: true }).click(),
      ])
      await frame.locator('main h1').waitFor()
    }
    async function logout() {
      await frame.getByRole('button', { name: 'Đăng xuất', exact: true }).click()
      await frame.locator('[name=identifier]').waitFor()
    }
    async function go(label) {
      if (!await menu.isVisible()) await quick.getByRole('button', { name: 'Menu', exact: true }).click()
      await menu.getByRole('button', { name: label, exact: true }).click()
    }
    async function api(path) {
      return (live ? page.frameLocator('iframe[name=mobile-user]') : frame).locator('body').evaluate(async (_, path) => {
        const response = await fetch('/api/' + path, { headers: { 'X-RentFlow-Web': '1' } })
        if (!response.ok) throw new Error(path + ' ' + response.status)
        return response.json()
      }, path)
    }
    async function unpaidInvoice() {
      const overview = await api('overview')
      for (const lease of overview.leases) {
        const ledger = await api('leases/' + lease.id + '/ledger')
        const unpaid = ledger.invoices.find(invoice => invoice.vietQr?.payload && Number(invoice.remainingAmount) > 0)
        if (unpaid) return unpaid
      }
    }
    async function showInvoice(invoice) {
      await go('Hóa đơn & thanh toán')
      await frame.locator('#invoice-row-' + invoice.id).getByRole('button', { name: 'Xem sổ' }).click()
      const card = frame.locator('#invoice-' + invoice.id)
      const qr = card.locator('.vietqr-box svg')
      if (!await qr.isVisible()) await card.getByText('Thanh toán qua VietQR', { exact: true }).click()
      await qr.scrollIntoViewIfNeeded()
      await qr.waitFor()
    }

    if (final || live) {
      board = live ? require('./live-fast-final.cjs')(page, origin, verify) : null
      await require('./final-demo-v2-fast-final.cjs')({ browser, origin, password, page, frame: board?.phone ?? frame, home, open, login, logout,
        go: board?.go ?? go, api, scene, hold: board?.hold ?? hold, capturePage, verify, board })
      leaveOpen = !verify && process.env.RENTFLOW_DEMO_REPEAT_FIRST !== '1'
      if (live && !verify && !leaveOpen) await delay(4500)
      if (leaveOpen && browser.isConnected() && !page.isClosed()) {
        await new Promise(resolve => {
          page.once('close', resolve)
          browser.once('disconnected', resolve)
        })
      }
      return
    }
    if (!tour) {
      await runBrowserSync({ browser, origin, password, page, frame, shortcut: home, open, login, go, api, scene, capturePage, android, verify })
      return
    }

    await scene('iPhone home', 8, async () => { await home('ios'); await capture('01-ios-home') })
    await scene('iPhone opens real login', 15, async () => { await open(); await capture('02-ios-login') })
    await scene('Renter dashboard', 26, () => login('testnguoidung', 'user'))
    await scene('iPhone district and monthly rent filters', 46, async () => {
      await frame.locator('.rental-card').first().waitFor()
      await hold(2600)
      await frame.getByRole('combobox', { name: 'Khu vực', exact: true }).selectOption({ label: 'Phú Nhuận' })
      await hold(2400)
      await frame.locator('.rental-price-filter select').selectOption({ label: 'Từ 7 – dưới 10 triệu' })
      await frame.getByLabel('Tìm phòng, tuyến đường, khu vực').fill('PDL083')
      await frame.locator('.rental-card').filter({ hasText: 'PDL083' }).locator('.rental-cover img').waitFor()
      await capture('03-ios-filter')
    })
    await scene('iPhone room photo and video', 73, async () => {
      await frame.locator('.rental-card').filter({ hasText: 'PDL083' }).getByRole('button', { name: 'Xem chi tiết' }).click()
      const dialog = frame.getByRole('dialog')
      await dialog.locator('.room-photo-viewer img').first().waitFor()
      await hold(3000)
      await dialog.getByRole('button', { name: /^Ảnh 2\// }).click()
      await dialog.locator('.room-photo-viewer img').first().evaluate(image => image.decode())
      await capture('04-ios-gallery')
      await hold(3000)
      const video = dialog.locator('video')
      await video.scrollIntoViewIfNeeded()
      await video.evaluate(async element => { element.muted = true; await element.play(); if (!element.videoWidth) throw new Error('Video unavailable') })
      if (!verify) await delay(4500)
      await video.evaluate(element => element.pause())
    })
    await scene('iPhone rental request and existing requests', 90, async () => {
      const dialog = frame.getByRole('dialog')
      await dialog.getByRole('button', { name: 'Gửi yêu cầu xem/đặt phòng' }).click()
      await dialog.getByRole('button', { name: 'Gửi yêu cầu', exact: true }).waitFor()
      if (!verify) await delay(3000)
      await dialog.getByRole('button', { name: 'Đóng', exact: true }).click()
      await go('Yêu cầu của tôi')
    })
    await scene('iPhone active contract', 109, async () => {
      await go('Hợp đồng')
      await frame.getByRole('button', { name: /^101 ·/ }).click()
      await frame.getByRole('heading', { name: 'Phòng 101', exact: true }).waitFor()
    })
    await scene('iPhone invoice and live VietQR', 135, async () => {
      let invoice = await unpaidInvoice()
      if (!invoice) {
        await logout()
        await login(process.env.RENTFLOW_VIETQR_ACCOUNT || 'testnguoidung2', 'user')
        invoice = await unpaidInvoice()
      }
      assert(invoice, 'No existing unpaid demo invoice has VietQR.')
      await showInvoice(invoice)
      await capture('05-ios-vietqr')
      await frame.locator('.vietqr-box').scrollIntoViewIfNeeded()
    })
    await scene('iPhone returns to Home', 144, async () => {
      await home('ios')
      await capture('06-ios-return')
    })
    await scene('Android home', 155, async () => {
      await home('android')
      await capture('07-android-home')
    })
    await scene('Android opens real login as owner', 176, async () => {
      const response = await page.request.post(new URL('/api/logout', origin).href, {
        headers: { 'X-RentFlow-Web': '1' }, data: {},
      })
      assert(response.ok() || response.status() === 401)
      await page.mainFrame().childFrames()[0].goto(new URL('/login', origin).href)
      await open()
      await capture('08-android-login')
      await login('testchutro2', 'owner')
    })
    await scene('Android owner room list', 192, async () => {
      await go('Khu trọ & phòng')
      await frame.getByLabel('Tìm phòng', { exact: true }).fill('PDL083')
      await frame.getByText('PDL083', { exact: true }).waitFor()
    })
    await scene('Android add-room form', 207, async () => {
      await frame.getByRole('button', { name: '+ Thêm phòng mới', exact: true }).click()
      const dialog = frame.getByRole('dialog', { name: 'Thêm phòng mới' })
      await dialog.getByLabel('Chọn nhiều ảnh').waitFor()
      await capture('09-android-add-room')
      if (!verify) await delay(6000)
      await dialog.getByRole('button', { name: 'Đóng', exact: true }).click()
    })
    await scene('Android existing album, cover and video', 227, async () => {
      await frame.getByRole('button', { name: 'Chỉnh sửa phòng & album', exact: true }).click()
      const dialog = frame.getByRole('dialog', { name: 'Chỉnh sửa phòng & album' })
      const cover = dialog.locator('figcaption').filter({ hasText: /^Ảnh bìa$/ }).locator('..')
      await cover.locator('img').scrollIntoViewIfNeeded()
      await cover.locator('img').evaluate(image => image.decode())
      await capture('10-android-cover')
      await hold(4200)
      const video = dialog.locator('video')
      await video.scrollIntoViewIfNeeded()
      await video.evaluate(async element => { element.muted = true; await element.play(); if (!element.videoWidth) throw new Error('Video unavailable') })
      if (!verify) await delay(3000)
      await dialog.getByRole('button', { name: 'Đóng', exact: true }).click()
    })
    for (const [account, portal, tab, time] of [
      ['testquanly', 'manager', 'Yêu cầu thuê', 245],
      ['testadmin', 'admin', 'Duyệt tin phòng', 262],
      ['testnhanvien', 'staff', 'Bảo trì', 279],
      ['testketoan', 'accountant', 'Hóa đơn & thanh toán', 295],
    ]) {
      await scene('Android ' + portal + ' · ' + tab, time, async () => {
        await logout()
        await login(account, portal)
        await go(tab)
        await frame.getByRole('heading', { name: tab, exact: true, level: 1 }).waitFor()
        await capture('android-' + portal)
      })
    }
    await scene('Android returns to Home', 300, () => home('android'))
  } finally {
    board?.close()
    if (browser.isConnected()) await browser.close()
  }
}

main().catch(error => {
  const variants = new Set([password, encodeURIComponent(password), new URLSearchParams({password}).toString().slice(9)])
  let message = error.message
  for (const value of variants) message = message.replaceAll(value, '[redacted]')
  console.error(message)
  process.exitCode = 1
})
