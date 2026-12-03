const assert = require('node:assert/strict')
const { execFileSync } = require('node:child_process')
const { setTimeout: delay } = require('node:timers/promises')
const { appendFile, mkdir, readFile } = require('node:fs/promises')
const { join } = require('node:path')
const { randomUUID } = require('node:crypto')
const { approveOnDesktop, bookingCard, eligibleRooms, openOwner, waitForStatus } = require('./booking-sync.cjs')

const decodeQr = [
  'import sys, cv2, numpy as np',
  'image = cv2.imdecode(np.frombuffer(sys.stdin.buffer.read(), dtype=np.uint8), cv2.IMREAD_GRAYSCALE)',
  'print(cv2.QRCodeDetector().detectAndDecode(image)[0])',
].join('\n')

function readQrFields(payload) {
  const fields = new Map()
  for (let offset = 0; offset < payload.length;) {
    const header = payload.slice(offset, offset + 4)
    assert.match(header, /^\d{4}$/, 'VietQR TLV header')
    const tag = header.slice(0, 2)
    const length = Number(header.slice(2))
    const end = offset + 4 + length
    assert(end <= payload.length && !fields.has(tag), 'VietQR TLV length or duplicate tag')
    fields.set(tag, payload.slice(offset + 4, end))
    offset = end
  }
  return fields
}

const demoPayee = { bankBin: '970422', bankAccountNo: process.env.RENTFLOW_DEMO_PAYEE_ACCOUNT, bankAccountName: process.env.RENTFLOW_DEMO_PAYEE_NAME }
const demoLeaseId = process.env.RENTFLOW_DEMO_MB_LEASE_ID
assert(demoPayee.bankAccountNo && demoPayee.bankAccountName && demoLeaseId,
  'Configure the private RentFlow QA payee and lease environment before running this demo.')
const demoBillingPeriod = '2027-01'
const matchesPayee = account => account && Object.entries(demoPayee).every(([field, value]) => account[field] === value)

async function rotation(eligible, verify) {
  const folder = process.env.RENTFLOW_FINAL_HISTORY
  assert(folder, 'Cần thư mục lịch sử do launcher Final cấu hình.')
  await mkdir(folder, { recursive: true })
  const path = join(folder, verify ? 'verify.jsonl' : 'presentation.jsonl')
  const history = (await readFile(path, 'utf8').catch(error => {
    if (error.code !== 'ENOENT') throw error
    return ''
  })).split('\n').filter(Boolean).map(line => JSON.parse(line))
  const last = history.at(-1)
  const unused = eligible.filter(room => !history.some(entry => entry.cycle === last?.cycle && entry.catalogueKey === room.catalogueKey))
  const candidates = (unused.length ? unused : eligible).filter(room => room.catalogueKey !== last?.catalogueKey)
  assert(candidates.length || (verify && eligible.length === 1),
    'Chỉ còn phòng vừa trình chiếu trong danh sách đủ điều kiện. Chờ phòng khác mở nhận yêu cầu.')
  const sorted = [...(candidates.length ? candidates : eligible)].sort((a, b) =>
    a.catalogueKey.localeCompare(b.catalogueKey))
  const room = sorted.find(item => item.property.regionCode !== last?.region) ?? sorted[0]
  const cycle = unused.length ? (last?.cycle ?? 1) : (last?.cycle ?? 0) + 1
  const address = room.roomAddress || room.property.address
  const details = { cycle, catalogueKey: room.catalogueKey, roomCode: room.roomCode,
    roomId: room.id, region: room.property.regionCode, address, rent: Number(room.baseRentPrice) }
  return { room, details, save: result => appendFile(path, JSON.stringify({ ...details, ...result }) + '\n', 'utf8') }
}

const webHeaders = { 'X-RentFlow-Web': '1' }
const expectedAlbums = { DBP001: 8, DTT202: 7, XVNT202: 14, PDL083: 11, PDL150: 6, TQD125: 8, THT180: 14 }

module.exports = async function finalDemo({
  browser, origin, password, page, frame, home, open, login, logout, go, api, scene, hold, capturePage, verify, board,
}) {
  const contexts = []
  const paymentHold = verify ? delay : hold
  const money = value => new Intl.NumberFormat('vi-VN').format(value) + ' đ'
  const debt = card => card.getByText(/Tổng .*Đã thu .*Còn nợ/).first()
  const runCode = randomUUID().slice(0, 8).toUpperCase()
  const reference = 'QA-FAST-NO-BANK-' + runCode
  const renterAccount = 'testnguoidung'
  let owner, accountant, booking, payment, invoice, activeLease, manager, ticket, startBalance, saveVerified
  let passed = false
  let currentScene = 'Chuẩn bị QA'
  const click = locator => board ? board.click(locator) : locator.click()
  const choose = (locator, value) => board ? board.choose(locator, value) : locator.selectOption(value)
  const type = (locator, value) => board ? board.type(locator, value) : locator.fill(value)
  const scroll = locator => board ? board.scroll(locator) : locator.scrollIntoViewIfNeeded()

  async function request(context, path, data) {
    const response = await context.request.fetch(new URL('/api/' + path, origin).href, {
      method: data ? 'POST' : 'GET', headers: webHeaders, data,
    })
    assert(response.ok(), path + ' HTTP ' + response.status())
    return response.json()
  }
  async function session(account, role) {
    const context = await browser.newContext({ viewport: { width: 1366, height: 900 } })
    contexts.push(context)
    const login = await request(context, 'login', { identifier: account, password })
    assert.equal(login.actor.role, role)
    return { context, actor: login.actor }
  }
  async function desktop(user, portal) {
    if (board) return board.select(portal, true)
    user.page = await user.context.newPage()
    await user.page.goto(new URL('/' + portal + '/dashboard', origin).href)
    await user.page.locator('main h1').waitFor()
    await user.page.bringToFront()
    return user.page
  }
  async function navigate(target, label, heading = label) {
    const button = target.getByRole('button', { name: label, exact: true }).filter({ visible: true }).first()
    if (!board) await scroll(button)
    if (!board && !verify) {
      const bounds = await button.boundingBox()
      if (bounds) await (board ? page : target).mouse.move(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2, { steps: 14 })
      await hold(112)
    }
    await click(button)
    await target.getByRole('heading', { name: heading, level: 1, exact: true }).waitFor()
  }
  async function postThroughUi(target, path, button) {
    if (board) await board.gate()
    const [response] = await Promise.all([
      (board ? page : target).waitForResponse(res => res.url() === new URL('/api/' + path, board?.origin ?? origin).href && res.request().method() === 'POST'),
      click(button),
    ])
    assert(response.ok(), path + ' HTTP ' + response.status())
    return response.json()
  }
  async function showVideo(dialog) {
    const video = dialog.locator('video')
    await scroll(video)
    await video.evaluate(element => { element.muted = true })
    if (board) await board.playVideo(video)
    else await video.press('Space')
    await video.evaluate(async element => {
      if (!element.paused && element.readyState >= 2) return
      await new Promise((resolve, reject) => {
        const timeout = setTimeout(() => reject(Error('Video phòng không phát')), 6500)
        element.addEventListener('playing', () => { clearTimeout(timeout); resolve() }, { once: true })
      })
    })
    await hold(1170)
  }
  async function openInvoice(target) {
    await click(target.locator('#invoice-row-' + invoice.id).getByRole('button', { name: 'Xem sổ' }))
    const card = target.locator('#invoice-' + invoice.id)
    await card.waitFor()
    const details = card.locator('details').filter({ has: target.getByText('Xem cách tính', { exact: true }) })
    if (!await details.evaluate(element => element.open)) await click(details.locator('summary'))
    return card
  }
  try {
    // All preparation uses test identities on the launcher-verified QA origin.
    const owners = []
    for (const account of board ? ['testchutro2', 'testchutro'] : ['testchutro2']) {
      const candidate = await openOwner(browser, origin, password, account)
      owners.push(candidate)
      contexts.push(candidate.context)
    }
    owner = owners[0]
    const renter = await session(renterAccount, 'RENTER')
    manager = await session('testquanly', 'MANAGER')
    const staff = await session('testnhanvien', 'STAFF')
    accountant = await session('testketoan', 'ACCOUNTANT')
    const admin = await session('testadmin', 'ADMIN')
    const renterOverview = await request(renter.context, 'overview')
    const staffOverview = board ? await request(staff.context, 'overview') : null
    const managers = board ? [manager, await session('testquanly2', 'MANAGER')] : []
    if (board) {
      for (const candidate of managers) candidate.overview = await request(candidate.context, 'overview')
    }
    const financeOverview = await request(accountant.context, 'overview')
    for (const lease of renterOverview.leases.filter(row => row.id === demoLeaseId && row.status === 'ACTIVE')) {
      const scopedManager = managers.find(candidate => candidate.overview.properties.some(property => property.id === lease.room.propertyId))
      if (board && (!scopedManager || !staffOverview.properties.some(property => property.id === lease.room.propertyId))) continue
      const ledger = await request(renter.context, 'leases/' + lease.id + '/ledger')
      assert(matchesPayee(ledger.room.property), 'Cấu hình tài khoản nhận tiền của khu trọ QA không khớp.')
      invoice = ledger.invoices.find(row => row.billingPeriod === demoBillingPeriod && row.vietQr?.payload &&
        matchesPayee(row.vietQr) && row.vietQr.amount >= 100000 &&
        financeOverview.invoices.some(other => other.id === row.id))
      if (invoice) { activeLease = lease; manager = scopedManager ?? manager; break }
    }
    assert(activeLease && invoice, 'Cần hóa đơn MB kỳ 2027-01 trên đúng hợp đồng QA, cùng phạm vi người thuê và kế toán.')
    startBalance = Number(invoice.remainingAmount)
    assert.equal(invoice.vietQr.amount, startBalance)
    const transferNote = 'RF' + BigInt('0x' + invoice.id.replace(/-/g, '')).toString(36).toUpperCase()
    assert.equal(invoice.vietQr.transferNote, transferNote)
    const existingLeaseIds = renterOverview.leases.map(row => row.id).sort()
    const amount = 100000
    const listings = await request(renter.context, 'v10/listings?catalogue=1')
    const renterBookings = (await request(renter.context, 'v10/user')).bookings
    const real = listings.filter(row => Object.hasOwn(expectedAlbums, row.catalogueKey))
    assert.equal(real.length, 7)
    assert.equal(real.filter(row => row.property.regionCode === 'BINH_THANH').length, 3)
    assert.equal(real.filter(row => row.property.regionCode === 'PHU_NHUAN').length, 4)
    for (const row of real) {
      assert.equal(row.images.length, expectedAlbums[row.catalogueKey])
      assert.equal(row.videos.length, row.catalogueKey === 'PDL083' ? 1 : 0)
    }
    if (!board || verify) await Promise.all(real.map(async row => {
      for (const image of row.images) {
        const response = await renter.context.request.get(new URL('/api/v10/listing-photos/' + row.id + '/' + image.id, origin).href,
          { headers: webHeaders })
        assert(response.ok(), 'Không tải được ảnh ' + row.catalogueKey)
        const bytes = await response.body()
        assert.equal(bytes.toString('ascii', 8, 12), 'WEBP', 'Sai định dạng ảnh ' + row.catalogueKey)
        await response.dispose()
      }
    }))
    const pdl = real.find(row => row.catalogueKey === 'PDL083')
    const videoCheck = await renter.context.request.get(new URL('/api/v10/listing-videos/' + pdl.id + '/' + pdl.videos[0].id, origin).href,
      { headers: { ...webHeaders, Range: 'bytes=0-63' } })
    assert([200, 206].includes(videoCheck.status()))
    assert.match(videoCheck.headers()['content-type'], /^video\/mp4/)
    await videoCheck.dispose()
    const ownedProperties = new Set(owners.flatMap(candidate => [...candidate.properties]))
    const eligible = eligibleRooms(real, renterBookings, ownedProperties)
      .filter(room => room.status === 'AVAILABLE' && room.listingStatus === 'PUBLISHED')
    assert(eligible.length, 'Không còn phòng AVAILABLE đã đăng, nhận yêu cầu và thuộc chủ trọ QA.')
    const selected = await rotation(eligible, verify)
    const { room } = selected
    console.log('ROOM_SELECTED', JSON.stringify({ ...selected.details, eligible: eligible.map(row => row.catalogueKey), verify }))
    owner = owners.find(candidate => candidate.properties.has(room.property.id))
    const ticketData = {
      title: 'Đèn hành lang không sáng · QA FAST ' + runCode,
      description: 'Đèn hành lang không sáng. Nhờ kiểm tra công tắc và bóng đèn.',
    }
    const maintenancePath = 'v10/user/leases/' + activeLease.id + '/maintenance'
    if (board) {
      await board.mount({ user: renter.context, owner: owner.context, manager: manager.context, staff: staff.context,
        accountant: accountant.context, admin: admin.context })
      if (!verify) await page.evaluate(() => window.rentflowLive.start())
    } else {
      ticket = await request(renter.context, maintenancePath, ticketData)
      await request(manager.context, 'v10/manager/maintenance/' + ticket.id + '/assign', { assigneeId: staff.actor.id })
    }

    const clock = performance.now()
    const readClock = () => board ? board.elapsed() : Promise.resolve(performance.now() - clock)
    const shot = (target, name) => capturePage(board ? page : target, name)
    const act = async (name, end, work) => {
      if (!board) return scene(name, end, work, clock)
      currentScene = name
      await board.gate()
      const measure = verify ? () => performance.now() : readClock
      const startedAt = new Date().toISOString()
      const started = await measure()
      await board.status(name)
      await work()
      const verified = await measure()
      console.log('PASS', name, ((await readClock()) / 1000).toFixed(2) + 's')
      await board.until(end * 1000)
      const completed = await measure()
      console.log('FAST_STEP', JSON.stringify({
        step: Number(name.slice(0, 2)), startedAt, endedAt: new Date().toISOString(), workSeconds: (verified - started) / 1000,
        sceneSeconds: (completed - started) / 1000, totalSeconds: (await readClock()) / 1000,
      }))
    }

    await act(board ? '01 · Đăng nhập người thuê trên điện thoại' : '01 iPhone · Mở ứng dụng và đăng nhập người thuê', board ? 10 : 15, async () => {
      if (board) {
        await shot(page, '00-dang-nhap-that')
        await board.login(renterAccount, password)
        if (verify) {
          await board.controls()
          await page.evaluate(() => window.rentflowLive.start())
        }
      }
      else {
        await home('ios')
        await hold(1125)
        await open()
        await login(renterAccount, 'user')
      }
      await frame.locator('.rental-card').first().waitFor()
      await shot(page, '01-iphone')
    })
    await act('02 iPhone · Tìm phòng, xem album và gửi yêu cầu thuê', board ? 42 : 55, async () => {
      if (board) await go('Tìm phòng')
      const cards = frame.locator('.rental-card')
      for (const row of real) await cards.and(frame.locator('[data-room-id="' + row.id + '"]')).waitFor()
      const area = frame.getByLabel('Khu vực', { exact: true })
      const price = frame.locator('.rental-price-filter select')
      await choose(area, { label: room.property.regionCode === 'PHU_NHUAN' ? 'Phú Nhuận' : 'Bình Thạnh' })
      const rent = Number(room.baseRentPrice)
      await choose(price, rent < 7000000 ? '3' : rent < 10000000 ? '4' : rent < 15000000 ? '5' : '6')
      const featured = frame.locator('[data-room-id="' + room.id + '"]')
      await featured.waitFor()
      await hold(810)
      await click(featured.getByRole('button', { name: 'Xem chi tiết' }))
      const dialog = frame.getByRole('dialog')
      const photo = dialog.locator('.room-photo-viewer img').first()
      await photo.waitFor()
      await photo.evaluate(img => img.decode())
      assert((await dialog.innerText()).includes(selected.details.address), 'Địa chỉ phòng cần xuất hiện trong chi tiết.')
      assert((await dialog.innerText()).includes(money(rent)), 'Giá thuê cần xuất hiện trong chi tiết.')
      await shot(page, '02-album')
      await hold(855)
      await click(dialog.getByRole('button', { name: /^Ảnh 2\// }))
      await photo.evaluate(img => img.decode())
      await hold(765)
      if (room.videos.length) await showVideo(dialog)
      await click(dialog.getByRole('button', { name: 'Gửi yêu cầu xem/đặt phòng' }))
      await hold(585)
      await choose(dialog.locator('[name=kind]'), 'RENT')
      await type(dialog.locator('[name=note]'), 'Em muốn thuê phòng này · QA FAST ' + runCode)
      await type(dialog.locator('[name=contactPhone]'), '0900000000')
      await shot(page, '02a-noi-dung-yeu-cau')
      booking = await postThroughUi(page, 'v10/listings/' + room.id + '/bookings', dialog.getByRole('button', { name: 'Gửi yêu cầu', exact: true }))
      assert.equal(booking.status, 'PENDING')
      assert.equal(booking.roomId, room.id)
      await dialog.getByRole('button', { name: 'Xem yêu cầu của tôi' }).waitFor()
      await shot(page, '02b-gui-yeu-cau-thanh-cong')
      await hold(3000)
      await click(dialog.getByRole('button', { name: 'Xem yêu cầu của tôi' }))
      await waitForStatus(bookingCard(frame, booking.id), 'PENDING')
      await shot(page, '03-yeu-cau-cho-duyet')
      console.log('BOOKING', booking.id)
    })
    await act('03 Chủ trọ · Duyệt và đồng bộ đúng mã yêu cầu', board ? 68 : 95, async () => {
      if (board) {
        const target = await board.select('owner', true)
        await navigate(target, 'Tổng quan', 'Tổng quan vận hành')
        await shot(target, '04-tong-quan-chu-tro')
        await hold(3000)
        await navigate(target, 'Yêu cầu thuê')
        const record = bookingCard(target, booking.id)
        await waitForStatus(record, 'PENDING')
        await scroll(record)
        await shot(target, '04-chu-tro-nhan-yeu-cau')
        await hold(1170)
        const form = record.locator('form').filter({ hasText: 'Duyệt yêu cầu' })
        await type(form.locator('[name=response]'), 'Anh đồng ý với yêu cầu thuê phòng.')
        const reviewed = await postThroughUi(target, 'v10/manager/bookings/' + booking.id, form.getByRole('button', { name: 'Duyệt', exact: true }))
        assert.equal(reviewed.id, booking.id)
        assert.equal(reviewed.status, 'APPROVED')
        await waitForStatus(record, 'APPROVED')
        await hold(1710)
        await click(frame.getByRole('button', { name: 'Tải lại yêu cầu' }))
        const renterRecord = bookingCard(frame, booking.id)
        await waitForStatus(renterRecord, 'APPROVED')
        await scroll(renterRecord)
        await shot(page, '04a-hai-ben-cung-ma-da-duyet')
        await hold(3000)
      } else {
        await approveOnDesktop(owner, booking.id, origin, () => hold(3500), shot)
        await hold(1575)
        await navigate(owner.page, 'Tổng quan', 'Tổng quan vận hành')
        await shot(owner.page, '04-dashboard-chu-tro')
      }
    })
    await act(board ? '04 Người thuê · Báo sự cố từ hợp đồng đang hoạt động' : '04 Quản lý · Khu trọ, điện nước và bảo trì', board ? 88 : 120, async () => {
      if (board) {
        await go('Hợp đồng')
        await click(frame.getByRole('button', { name: new RegExp('^' + activeLease.room.roomCode + ' ·') }).first())
        await frame.getByRole('heading', { name: 'Phòng ' + activeLease.room.roomCode, exact: true }).waitFor()
        await hold(810)
        await go('Bảo trì')
        const form = frame.locator('form').filter({ hasText: 'Phòng ' + activeLease.room.roomCode + ' · Gửi yêu cầu' })
        await type(form.locator('[name=title]'), ticketData.title)
        await type(form.locator('[name=description]'), ticketData.description)
        ticket = await postThroughUi(page, maintenancePath, form.getByRole('button', { name: 'Lưu' }))
        assert.equal(ticket.leaseId, activeLease.id)
        assert.equal(ticket.status, 'OPEN')
        await scroll(frame.getByText(ticket.title + ' · Mới', { exact: true }))
        await shot(page, '05-nguoi-thue-bao-su-co')
        await hold(3000)
        return
      }
      const target = await desktop(manager, 'manager')
      await navigate(target, 'Bảo trì')
      await target.getByRole('heading', { name: ticket.title }).waitFor()
    })
    await act('05 Quản lý và nhân viên · Giao việc, cập nhật và đồng bộ', board ? 121 : 145, async () => {
      if (board) {
        const target = await desktop(manager, 'manager')
        await navigate(target, 'Bảo trì')
        const card = target.locator('article').filter({ has: target.getByRole('heading', { name: ticket.title, exact: true }) })
        const assign = card.locator('form').filter({ hasText: 'Giao việc' })
        await choose(assign.locator('[name=assigneeId]'), staff.actor.id)
        const assigned = await postThroughUi(target, 'v10/manager/maintenance/' + ticket.id + '/assign', assign.getByRole('button', { name: 'Lưu' }))
        assert.equal(assigned.assigneeId, staff.actor.id)
        await shot(page, '05a-quan-ly-phan-cong')
        await hold(3000)
      }
      const target = await desktop(staff, 'staff')
      await navigate(target, 'Bảo trì')
      const card = target.locator('article').filter({ has: target.getByRole('heading', { name: ticket.title }) })
      const action = card.locator('form').filter({ hasText: 'Cập nhật tiến độ' })
      await action.waitFor()
      await hold(1395)
      const saved = await postThroughUi(target, 'v10/manager/maintenance/' + ticket.id, action.getByRole('button', { name: 'Lưu' }))
      assert.equal(saved.status, 'IN_PROGRESS')
      const data = await request(manager.context, 'v10/manager')
      assert(data.maintenance.some(row => row.id === ticket.id && row.status === 'IN_PROGRESS'))
      await action.getByRole('status').filter({ hasText: 'Đã lưu.' }).waitFor()
      await shot(target, '06-nhan-vien-tien-do')
      if (board) {
        await hold(3000)
        const done = await postThroughUi(target, 'v10/manager/maintenance/' + ticket.id, action.getByRole('button', { name: 'Lưu' }))
        assert.equal(done.status, 'DONE')
        await card.getByText('Hoàn thành', { exact: true }).first().waitFor()
        const synced = await request(manager.context, 'v10/manager')
        assert(synced.maintenance.some(row => row.id === ticket.id && row.status === 'DONE'))
        await shot(target, '06a-nhan-vien-hoan-thanh')
        await hold(3000)
        await go('Yêu cầu của tôi')
        await waitForStatus(bookingCard(frame, booking.id), 'APPROVED')
        await go('Bảo trì')
        await scroll(frame.getByText(ticket.title + ' · Hoàn thành', { exact: true }))
        await shot(page, '06b-dong-bo-hoan-thanh')
        await hold(3000)
      }
    })
    await act('06 iPhone · Hóa đơn, VietQR và chứng từ chờ đối soát', board ? 157 : 205, async () => {
      await page.bringToFront()
      await go('Hợp đồng')
      await click(frame.getByRole('button', { name: new RegExp('^' + activeLease.room.roomCode + ' ·') }).first())
      await frame.getByRole('heading', { name: 'Phòng ' + activeLease.room.roomCode, exact: true }).waitFor()
      assert.deepEqual((await api('overview')).leases.map(row => row.id).sort(), existingLeaseIds)
      await hold(1575)
      await go('Hóa đơn & thanh toán')
      const card = await openInvoice(frame)
      const balance = debt(card)
      assert((await balance.innerText()).includes('Còn nợ ' + money(startBalance)))
      await scroll(balance)
      await shot(page, '06a-chi-tiet-hoa-don')
      await hold(1350)
      const qr = card.locator('.vietqr-box svg')
      if (!await qr.isVisible()) await click(card.getByText('Thanh toán qua VietQR', { exact: true }))
      const qrBox = card.locator('.vietqr-box')
      await qrBox.evaluate(box => {
        Object.assign(box.style, { display: 'grid', gap: '6px', padding: '8px' })
        box.querySelector('.vietqr-info').style.lineHeight = '1.35'
        for (const detail of box.querySelectorAll('.vietqr-info p, .vietqr-info h4')) detail.style.margin = '4px 0'
        for (const button of box.querySelectorAll('.vietqr-info button')) button.hidden = true
        const hint = box.querySelector('.vietqr-hint')
        hint.textContent = 'Trình chiếu QA · Không quét hoặc chuyển tiền.'
        hint.style.fontWeight = '700'
        box.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' })
      })
      await qr.waitFor()
      const fullyVisible = await qrBox.evaluate(box => {
        const nav = document.querySelector('nav[aria-label*="Điều hướng nhanh"]')
        const bottom = nav ? Math.min(nav.getBoundingClientRect().top, innerHeight) : innerHeight
        return [...box.querySelectorAll('svg, .vietqr-info h4, .vietqr-info p')].every(element => {
          const rect = element.getBoundingClientRect()
          return rect.width > 0 && rect.height > 0 && rect.top >= 0 && rect.bottom <= bottom &&
            rect.left >= 0 && rect.right <= innerWidth
        })
      })
      assert(fullyVisible, 'VietQR và toàn bộ thông tin chuyển khoản phải cùng hiển thị trên điện thoại.')
      const png = await qr.evaluate(async svg => {
        const image = new Image()
        image.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(new XMLSerializer().serializeToString(svg))
        await image.decode()
        const canvas = document.createElement('canvas')
        const size = svg.viewBox.baseVal.width * 8
        canvas.width = canvas.height = size
        canvas.getContext('2d').drawImage(image, 0, 0, size, size)
        return canvas.toDataURL('image/png').split(',')[1]
      })
      const payload = execFileSync('python', ['-c', decodeQr], {
        input: Buffer.from(png, 'base64'), encoding: 'utf8', timeout: 15000,
      }).trim()
      assert(payload && payload === invoice.vietQr.payload, 'Mã QR hiển thị phải khớp dữ liệu hóa đơn.')
      const fields = readQrFields(payload)
      assert.equal(fields.get('54'), String(startBalance))
      assert.equal(fields.get('53'), '704')
      const napas = readQrFields(fields.get('38'))
      const beneficiary = readQrFields(napas.get('01'))
      assert.equal(napas.get('00'), 'A000000727')
      assert.equal(napas.get('02'), 'QRIBFTTA')
      assert.equal(beneficiary.get('00'), demoPayee.bankBin)
      assert.equal(beneficiary.get('01'), demoPayee.bankAccountNo)
      assert.equal(readQrFields(fields.get('62')).get('08'), transferNote)
      const info = card.locator('.vietqr-info')
      const infoText = await info.innerText()
      for (const text of ['Ngân hàng: MBBank (970422)', 'Số tài khoản: ' + demoPayee.bankAccountNo,
        'Chủ tài khoản: ' + demoPayee.bankAccountName, 'Số tiền cần chuyển: ' + money(startBalance), transferNote]) {
        assert(infoText.includes(text), 'Thiếu thông tin VietQR trên điện thoại: ' + text)
      }
      console.log('VIETQR_CHECK', JSON.stringify({ amount: startBalance, bankBin: invoice.vietQr.bankBin, currency: 'VND' }))
      await shot(page, '07-vietqr-thu-nghiem')
      const qrShownAt = await readClock()
      await paymentHold(15000)
      console.log('VIETQR_DISPLAY_MS', Math.round(await readClock() - qrShownAt))
      const form = card.locator('form').filter({ hasText: 'Gửi chứng từ chuyển khoản' })
      await type(form.locator('[name=amount]'), String(amount))
      await type(form.locator('[name=reference]'), reference)
      const time = new Date(Date.now() - 60000 + 7 * 3600000).toISOString().slice(0, 16)
      await type(form.locator('[name=transferredAt]'), time)
      const image = await page.evaluate(({reference, amount}) => {
        const canvas = document.createElement('canvas')
        canvas.width = 960
        canvas.height = 360
        const ctx = canvas.getContext('2d')
        ctx.fillStyle = '#e7f5ef'; ctx.fillRect(0, 0, 960, 360)
        ctx.fillStyle = '#124d3e'
        ctx.font = 'bold 42px sans-serif'; ctx.fillText('RENTFLOW · CHỨNG TỪ QA', 48, 90)
        ctx.font = '28px sans-serif'
        ctx.fillText('Dữ liệu mô phỏng · Không có giao dịch ngân hàng', 48, 157)
        ctx.fillText('Mã QA: ' + reference, 48, 220)
        ctx.fillText('Số tiền kiểm thử: ' + amount.toLocaleString('vi-VN') + ' đ', 48, 280)
        return canvas.toDataURL().split(',')[1]
      }, { reference, amount })
      await form.locator('[name=proof]').setInputFiles({ name: 'rentflow-qa-no-bank.png', mimeType: 'image/png', buffer: Buffer.from(image, 'base64') })
      const send = form.getByRole('button', { name: 'Gửi đối soát' })
      if (board) {
        await board.gate()
        await click(send)
        await form.getByRole('status').filter({ hasText: 'Đã lưu.' }).waitFor()
      } else {
        payment = await postThroughUi(page, 'invoices/' + invoice.id + '/transfer-proof', send)
        assert.equal(payment.invoiceId, invoice.id)
      }
      const updated = (await request(renter.context, 'leases/' + activeLease.id + '/ledger')).invoices.find(row => row.id === invoice.id)
      if (board) payment = updated.payments.find(row => row.proof?.reference === reference)
      assert(payment && payment.status === 'PENDING')
      assert.equal(Number(updated.remainingAmount), startBalance)
      assert(updated.payments.some(row => row.id === payment.id && row.status === 'PENDING'))
      await form.getByRole('status').filter({ hasText: 'Đã lưu.' }).waitFor()
      const calculation = card.locator('details').filter({ hasText: 'Xem cách tính' })
      if (!await calculation.evaluate(element => element.open)) await click(calculation.locator('summary'))
      const record = card.getByText('Mã giao dịch ' + reference, { exact: false }).locator('..')
      await scroll(record.getByText(/Chờ xác nhận/))
      await shot(page, '08-chung-tu-cho-doi-soat')
      await hold(3000)
      console.log('INVOICE', invoice.id, 'PAYMENT', payment.id)
    })
    await act('07 Kế toán · Xác nhận, hiển thị công nợ và biên lai PDF', board ? 192 : 245, async () => {
      const target = await desktop(accountant, 'accountant')
      await navigate(target, 'Hóa đơn & thanh toán')
      const card = await openInvoice(target)
      const prior = debt(card)
      assert((await prior.innerText()).includes('Còn nợ ' + money(startBalance)))
      await scroll(prior)
      await shot(target, '09-cong-no-truoc')
      await hold(3000)
      const record = card.getByText('Mã giao dịch ' + reference, { exact: false }).locator('..')
      await click(record.getByRole('button', { name: 'Xem ảnh chứng từ', exact: true }))
      const proof = record.locator('img')
      await proof.waitFor()
      await proof.evaluate(img => img.decode())
      await scroll(proof)
      await shot(target, '09-ke-toan-chung-tu-qa')
      await hold(3000)
      const confirm = record.locator('form').filter({ hasText: 'Đối chiếu tiền thực nhận trên sao kê ngân hàng' })
      await type(confirm.locator('[name=amount]'), String(amount))
      await type(confirm.locator('[name=reference]'), reference)
      const saved = await postThroughUi(target, 'payments/' + payment.id + '/confirm', confirm.getByRole('button', { name: 'Xác nhận khoản thu' }))
      assert.equal(saved.id, invoice.id)
      assert.equal(Number(saved.remainingAmount), startBalance - amount)
      if (board) {
        const balance = debt(card)
        await balance.filter({ hasText: 'Còn nợ ' + money(startBalance - amount) }).waitFor()
        await scroll(balance)
        await shot(target, '09a-cong-no-sau-thanh-toan')
        await hold(3000)
      }
      const [pdf] = await Promise.all([
        (board ? page : target).waitForResponse(res => res.url() === new URL('/api/payments/' + payment.id + '/receipt.pdf', board?.origin ?? origin).href),
        click(record.getByRole('button', { name: 'Xem biên lai', exact: true })),
      ])
      assert(pdf.ok())
      assert.match(pdf.headers()['content-type'], /^application\/pdf/)
      assert.equal((await pdf.body()).subarray(0, 5).toString(), '%PDF-')
      const receipt = record.locator('iframe[title="biên lai"]')
      await receipt.waitFor()
      await scroll(receipt)
      await shot(target, '10-ke-toan-bien-lai')
      if (board || !verify) {
        const readerContext = board ? page.context() : accountant.context
        const [reader] = await Promise.all([
          readerContext.waitForEvent('page'),
          click(record.getByRole('link', { name: 'Mở biên lai PDF', exact: true })),
        ])
        try {
          await reader.waitForURL(url => url.protocol === 'blob:')
          await reader.bringToFront()
          const pdfShownAt = await readClock()
          await paymentHold(10000)
          console.log('RECEIPT_DISPLAY_MS', Math.round(await readClock() - pdfShownAt))
          await capturePage(reader, '10b-ke-toan-pdf-edge')
        } finally {
          await reader.close()
          await (board ? page : target).bringToFront()
        }
      }
    })
    const adminScene = () => act(board ? '08 Admin · Tài khoản, tin phòng và nhật ký nghiệp vụ'
      : '08 Admin · Tổng quan, kho phòng, kiểm duyệt và phân quyền', board ? 214 : 275, async () => {
      const target = await desktop(admin, 'admin')
      if (board) {
        const { users } = await request(admin.context, 'v10/admin')
        for (const role of ['RENTER', 'OWNER', 'MANAGER', 'STAFF', 'ACCOUNTANT', 'ADMIN']) {
          assert(users.some(user => user.role === role), 'Thiếu tài khoản ' + role + ' trong Admin')
        }
        await navigate(target, 'Tài khoản')
        await target.getByText('Cập nhật vai trò vận hành', { exact: true }).first().waitFor()
        await shot(target, '12-admin-phan-quyen')
        await hold(3000)
      } else await hold(1350)
      await navigate(target, 'Duyệt tin phòng')
      const adminData = await request(admin.context, 'v10/admin')
      const pending = adminData.rooms.find(row => row.listingStatus === 'PENDING')
      assert(pending, 'Cần một tin QA đang chờ để trình bày màn hình kiểm duyệt.')
      assert.equal(await target.locator('article[data-room-id]').count(), adminData.rooms.length)
      const card = target.locator('[data-room-id="' + pending.id + '"]')
      await scroll(card.getByRole('button', { name: 'Duyệt', exact: true }))
      await shot(target, '11-admin-kiem-duyet')
      await hold(3000)
      if (!board) {
        await navigate(target, 'Tài khoản')
        await target.getByText('Cập nhật vai trò vận hành', { exact: true }).first().waitFor()
        await shot(target, '12-admin-phan-quyen')
      }
      if (board) {
        await navigate(target, 'Nhật ký')
        const audit = (await request(admin.context, 'v10/admin')).auditTrail
        for (const [action, id] of [['BOOKING_REVIEWED', booking.id], ['MAINTENANCE_ASSIGNED', ticket.id], ['MAINTENANCE_STATUS_CHANGED', ticket.id], ['PAYMENT_CONFIRMED', payment.id]]) {
          assert(audit.some(row => row.action === action && row.entityId === id), 'Thiếu nhật ký ' + action)
        }
        await target.getByText('PAYMENT_CONFIRMED', { exact: false }).first().waitFor()
        await scroll(target.getByRole('heading', { name: 'Nhật ký', level: 1, exact: true }))
        await hold(3000)
        await shot(target, '12a-admin-nhat-ky')
      }
    })
    const renterScene = () => act(board ? '09 Android · Giữ kết quả người thuê và Web Desktop'
      : '09 Android · Cùng mã yêu cầu đã duyệt và cùng hóa đơn có biên lai', 227, async () => {
      await page.bringToFront()
      if (board) await board.device('android')
      else {
        await logout()
        await home('android')
        await hold(1125)
        await open()
        await login(renterAccount, 'user')
      }
      await go('Yêu cầu của tôi')
      if (!board) await click(frame.getByRole('button', { name: 'Tải lại yêu cầu', exact: true }))
      const record = bookingCard(frame, booking.id)
      await waitForStatus(record, 'APPROVED')
      await scroll(record)
      await shot(page, '13-android-cung-ma-da-duyet')
      await hold(1350)
      if (board) {
        await go('Bảo trì')
        await scroll(frame.getByText(ticket.title + ' · Hoàn thành', { exact: true }))
        await hold(1350)
      }
      await go('Hóa đơn & thanh toán')
      const card = await openInvoice(frame)
      const invoiceLedger = (await api('leases/' + activeLease.id + '/ledger')).invoices.find(row => row.id === invoice.id)
      assert.equal(Number(invoiceLedger.remainingAmount), startBalance - amount)
      assert(invoiceLedger.payments.some(row => row.id === payment.id && row.status === 'CONFIRMED' && row.receipt))
      const paymentRecord = card.getByText('Mã giao dịch ' + reference, { exact: false }).locator('..')
      const receipt = paymentRecord.getByRole('button', { name: 'Xem biên lai', exact: true })
      await scroll(receipt)
      await shot(page, '14-android-cung-hoa-don')
    })
    await adminScene()
    await renterScene()
    if (board) assert.equal(board.visitedRoles.size, 6, 'Chưa hiển thị đủ sáu vai trò')
    const seconds = (await readClock()) / 1000
    if (!verify) assert(seconds <= 240, 'Demo Fast Final vượt 240 giây.')
    const result = { ...selected.details, seconds: Number(seconds.toFixed(2)), verify,
      roles: board?.visitedRoles.size, booking: booking.id, invoice: invoice.id, payment: payment.id,
      maintenance: ticket.id, before: startBalance, confirmed: amount, after: startBalance - amount,
      realRooms: real.length, images: real.reduce((total, room) => total + room.images.length, 0), videos: 1 }
    const saveResult = () => selected.save({ ...result, endedAt: new Date().toISOString(), result: 'PASS 9/9' })
    if (verify) saveVerified = saveResult
    else await saveResult()
    if (board) {
      await page.evaluate(() => window.rentflowLive.finish())
      await board.status('PASS 9/9 · 6 vai trò · ' + room.catalogueKey + ' · ' + seconds.toFixed(2) + ' giây')
      await shot(page, '15-final-pass-9-9')
    }
    console.log('DEMO_RESULT', JSON.stringify(result))
    passed = true
  } catch (error) {
    throw new Error(currentScene + ': ' + error.message, { cause: error })
  } finally {
    try {
      const results = await Promise.allSettled([
        (async () => {
          if ((!passed || verify) && booking) await request(owner.context, 'v10/manager/bookings/' + booking.id,
            { approve: false, reason: 'Kết thúc yêu cầu mẫu RentFlow Fast QA' })
        })(),
        (async () => {
          if ((passed && !verify) || !payment) return
          const ledger = await request(accountant.context, 'leases/' + activeLease.id + '/ledger')
          const current = ledger.invoices.find(row => row.id === invoice.id)?.payments.find(row => row.id === payment.id)
          const action = { CONFIRMED: 'reverse', PENDING: 'reject' }[current?.status]
          if (action) await request(accountant.context, 'payments/' + payment.id + '/' + action,
            { reason: 'Kết thúc khoản thu mẫu RentFlow Fast QA' })
        })(),
      ])
      const failed = results.find(result => result.status === 'rejected')
      if (failed) throw failed.reason
      if ((!passed || verify) && (booking || payment || ticket)) {
        if (booking) {
          const data = await request(owner.context, 'v10/manager')
          assert(data.bookings.some(row => row.id === booking.id && row.status === 'REJECTED'), 'Yêu cầu QA phải được giải phóng.')
        }
        if (payment) {
          const ledger = await request(accountant.context, 'leases/' + activeLease.id + '/ledger')
          const clean = ledger.invoices.find(row => row.id === invoice.id)
          assert.equal(Number(clean.remainingAmount), startBalance)
          assert(clean.payments.some(row => row.id === payment.id && ['REVERSED', 'REJECTED'].includes(row.status)))
        }
        if (ticket && !passed) {
          const data = await request(manager.context, 'v10/manager')
          if (data.maintenance.some(row => row.id === ticket.id && row.status !== 'DONE')) {
            await request(manager.context, 'v10/manager/maintenance/' + ticket.id, { status: 'DONE' })
          }
        }
        if (passed && saveVerified) await saveVerified()
        console.log('FAST_QA_CLEANUP PASS')
      }
    } finally {
      await Promise.all(contexts.map(context => context.close()))
    }
  }
}
