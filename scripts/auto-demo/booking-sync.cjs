const assert = require('node:assert/strict')
const { randomUUID } = require('node:crypto')
const { setTimeout: delay } = require('node:timers/promises')

const ownerAccount = 'testchutro'
const renterAccount = 'testnguoidung'
const ownerResponse = 'Anh đồng ý với yêu cầu thuê phòng.'
const webHeaders = { 'X-RentFlow-Web': '1' }

function bookingCard(page, id) {
  return page.locator('.booking-record').filter({ hasText: 'Mã yêu cầu ' + id })
}

async function waitForStatus(card, status) {
  await card.locator('[data-booking-status="' + status + '"]').waitFor()
}

async function openOwner(browser, origin, password, account = ownerAccount) {
  const context = await browser.newContext({ viewport: { width: 1366, height: 900 } })
  const login = await context.request.post(new URL('/api/login', origin).href, {
    headers: webHeaders, data: { identifier: account, password },
  })
  assert(login.ok(), 'Không đăng nhập được tài khoản chủ trọ trên QA.')
  const response = await context.request.get(new URL('/api/overview', origin).href, { headers: webHeaders })
  assert(response.ok(), 'Không đọc được phạm vi khu trọ của chủ trọ.')
  const overview = await response.json()
  assert.equal(overview.actor.role, 'OWNER')
  const properties = new Set(overview.properties.map(property => property.id))
  return { context, properties }
}

function eligibleRooms(listings, bookings, properties) {
  const blocked = new Set(bookings.filter(row => row.kind === 'RENT' && row.status === 'PENDING')
    .map(row => row.room.id))
  return listings.filter(room => room.canRequest && properties.has(room.property.id) && !blocked.has(room.id))
}

async function approveOnDesktop(owner, id, origin, afterOpen, capture) {
  if (!owner.page) {
    owner.page = await owner.context.newPage()
    owner.page.setDefaultTimeout(15000)
    await owner.page.goto(new URL('/owner/dashboard', origin).href)
  } else await owner.page.reload()
  const { page } = owner
  await page.bringToFront()
  await page.getByRole('navigation', { name: 'Quản lý', exact: true }).getByRole('button', { name: 'Yêu cầu thuê', exact: true }).click()
  const card = bookingCard(page, id)
  await waitForStatus(card, 'PENDING')
  await card.scrollIntoViewIfNeeded()
  await capture(page, 'web-owner-pending')
  await afterOpen()
  const form = card.locator('form').filter({ has: page.getByRole('heading', { name: 'Duyệt yêu cầu', exact: true }) })
  await form.locator('[name=response]').fill(ownerResponse)
  const [response] = await Promise.all([
    page.waitForResponse(res => res.url() === new URL('/api/v10/manager/bookings/' + id, origin).href && res.request().method() === 'POST'),
    form.getByRole('button', { name: 'Duyệt', exact: true }).click(),
  ])
  assert(response.ok(), 'Web từ chối duyệt yêu cầu ' + id + ' (HTTP ' + response.status() + ').')
  const approved = await response.json()
  assert.equal(approved.id, id)
  assert.equal(approved.status, 'APPROVED')
  await waitForStatus(card, 'APPROVED')
  await capture(page, 'web-owner-approved')
}

async function runBrowserSync({ browser, origin, password, page, frame, shortcut, open, login, go, api, scene, capturePage, android, verify }) {
  const owner = await openOwner(browser, origin, password)
  const capture = (target, name) => capturePage(target, prefix + '-' + name)
  let prefix = 'ios'
  const created = []
  try {
    const cycles = android ? ['ios', 'android'] : ['ios']
    for (const [index, mode] of cycles.entries()) {
      prefix = mode
      const step = (single, first, second) => android ? (index === 0 ? first : second) : single
      await scene(mode + ' · Người thuê Hiếu đăng nhập', step(35, 20, 160), async () => {
        await page.bringToFront()
        await shortcut(mode)
        await open()
        await login(renterAccount, 'user')
      })
      const snapshot = await api('v10/user')
      const rooms = eligibleRooms(await api('v10/listings?catalogue=1'), snapshot.bookings, owner.properties)
      if (index === 1 && !rooms.length) {
        console.log('NOT TESTED Android: không còn phòng Phùng nhận yêu cầu mới trong QA.')
        break
      }
      const room = rooms[0]
      assert(room, 'Không còn phòng của Phùng đang nhận yêu cầu thuê trong QA.')
      const note = 'Em muốn thuê phòng ' + room.roomCode + ' · QA ' + randomUUID().slice(0, 8)
      let booked
      await scene(mode + ' · Gửi yêu cầu thuê thật trên QA', step(115, 60, 204), async () => {
        const code = room.catalogueKey ?? room.roomCode
        await frame.getByLabel('Tìm phòng, tuyến đường, khu vực').fill(code)
        const listing = frame.locator('.rental-card').filter({ hasText: room.property.address })
          .filter({ hasText: room.catalogueKey ? 'Mã tin ' + code : 'Phòng ' + code })
        await listing.waitFor()
        await listing.getByRole('button', { name: 'Gửi yêu cầu xem/đặt phòng', exact: true }).click()
        const dialog = frame.getByRole('dialog')
        await dialog.locator('[name=kind]').selectOption('RENT')
        await dialog.locator('[name=contactPhone]').fill('0900000000')
        await dialog.locator('[name=note]').fill(note)
        const [response] = await Promise.all([
          page.waitForResponse(res => res.url() === new URL('/api/v10/listings/' + room.id + '/bookings', origin).href && res.request().method() === 'POST'),
          dialog.getByRole('button', { name: 'Gửi yêu cầu', exact: true }).click(),
        ])
        assert(response.ok(), 'Không gửi được yêu cầu thuê (HTTP ' + response.status() + ').')
        booked = await response.json()
        created.push(booked.id)
        assert.equal(booked.roomId, room.id)
        assert.equal(booked.status, 'PENDING')
        assert.equal(booked.kind, 'RENT')
        await dialog.getByRole('button', { name: 'Xem yêu cầu của tôi', exact: true }).click()
        const card = bookingCard(frame, booked.id)
        await waitForStatus(card, 'PENDING')
        await card.scrollIntoViewIfNeeded()
        await capture(page, 'hieu-pending')
      })
      await scene('Web Desktop Phùng · Nhận và duyệt ' + booked.id, step(232, 116, 271), async () => {
        await approveOnDesktop(owner, booked.id, origin, () => scene('Web Desktop Phùng · Cùng mã đang chờ', step(175, 86, 239), async () => {}), capture)
      })
      await scene(mode + ' · Hiếu tải lại và thấy đã duyệt ' + booked.id, step(300, 145, 300), async () => {
        await page.bringToFront()
        await frame.getByRole('button', { name: 'Tải lại yêu cầu', exact: true }).click()
        const card = bookingCard(frame, booked.id)
        await waitForStatus(card, 'APPROVED')
        await card.getByText(ownerResponse, { exact: true }).waitFor()
        await card.scrollIntoViewIfNeeded()
        const data = await api('v10/user')
        assert(data.bookings.some(row => row.id === booked.id && row.status === 'APPROVED'))
        await capture(page, 'hieu-approved')
      })
      if (index === 0 && android) {
        await frame.getByRole('button', { name: 'Đăng xuất', exact: true }).click()
        await frame.locator('[name=identifier]').waitFor()
      }
    }
  } finally {
    try {
      if (verify) {
        for (const id of created) {
          const released = await owner.context.request.post(new URL('/api/v10/manager/bookings/' + id, origin).href, {
            headers: webHeaders, data: { approve: false, reason: 'Kết thúc ca kiểm thử đồng bộ QA' },
          })
          assert(released.ok(), 'Không giải phóng được phòng sau kiểm thử ' + id)
          console.log('PASS giải phóng phòng QA sau kiểm thử', id)
        }
      }
    } finally { await owner.context.close() }
  }
}

async function runNativeSync({ browser, origin, password, verify, capturePage }) {
  assert(!verify, 'Chế độ thiết bị thật cần người thao tác trên điện thoại.')
  const owner = await openOwner(browser, origin, password)
  let token
  try {
    async function nativeApi(path, body) {
      const response = await fetch(new URL('/api/' + path, origin), {
        method: body ? 'POST' : 'GET',
        headers: { ...(token ? { Authorization: 'Bearer ' + token } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}) },
        body: body ? JSON.stringify(body) : undefined,
        signal: AbortSignal.timeout(8000),
      })
      assert(response.ok(), 'QA API ' + path + ' HTTP ' + response.status)
      return response.json()
    }
    const session = await nativeApi('login', { identifier: renterAccount, password })
    token = session.token
    assert(token && session.actor.role === 'RENTER', 'Không có phiên QA dành cho Người thuê Hiếu.')
    const initial = await nativeApi('v10/user')
    const room = eligibleRooms(await nativeApi('v10/listings?catalogue=1'), initial.bookings, owner.properties)[0]
    assert(room, 'Không còn phòng của Phùng đang nhận yêu cầu thuê.')
    const note = 'Em muốn thuê phòng ' + room.roomCode + ' · QA ' + randomUUID().slice(0, 8)
    console.log('Trên App đã cấu hình QA, đăng nhập testnguoidung và tìm phòng', room.catalogueKey ?? room.roomCode)
    console.log('Gửi yêu cầu với lời nhắn:', note)
    let booked
    const deadline = Date.now() + 130000
    while (Date.now() < deadline && !booked) {
      const { bookings } = await nativeApi('v10/user')
      booked = bookings.find(row => row.note === note && row.room.id === room.id && row.kind === 'RENT' && row.status === 'PENDING')
      if (!booked) await delay(1800)
    }
    assert(booked, 'Hết thời gian chờ yêu cầu được ghi vào database QA.')
    await approveOnDesktop(owner, booked.id, origin, () => delay(5000), capturePage)
    console.log('Quay lại App và bấm Tải lại yêu cầu. Mã yêu cầu:', booked.id)
    const { bookings } = await nativeApi('v10/user')
    assert(bookings.some(row => row.id === booked.id && row.status === 'APPROVED'))
    console.log('PASS QA API của Người thuê Hiếu trả APPROVED. Màn hình thiết bị cần người trình chiếu xác nhận trực tiếp.')
    await delay(25000)
  } finally {
    if (token) await fetch(new URL('/api/logout', origin), {
      method: 'POST', headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' }, body: '{}',
      signal: AbortSignal.timeout(5000),
    }).catch(() => undefined)
    await owner.context.close()
  }
}

module.exports = { runBrowserSync, runNativeSync, approveOnDesktop, bookingCard, eligibleRooms, openOwner, waitForStatus }
