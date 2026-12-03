const assert = require('node:assert/strict')
const { readFile } = require('node:fs/promises')
const { join } = require('node:path')
const { setTimeout: delay } = require('node:timers/promises')

const http = require('node:http')
const { randomUUID } = require('node:crypto')

module.exports = function liveDemo(page, qaOrigin, verify) {
  const roles = new Map()
  const visitedRoles = new Set()
  const capability = randomUUID()
  let origin, listener, renterCookie
  let pointer = { x: 30, y: 120 }
  let presentationStarted = false

  async function mount(contexts) {
    for (const [role, context] of Object.entries(contexts)) {
      const tokens = (await context.cookies()).filter(cookie => cookie.name === 'rentflow_session')
      assert.equal(tokens.length, 1, 'Missing independent QA browser session')
      roles.set(role, tokens[0].name + '=' + tokens[0].value)
    }
    assert.equal(new Set(roles.values()).size, 6)
    const html = await readFile(join(__dirname, 'live.html'), 'utf8')
    listener = http.createServer((req, res) => {
      if (req.headers['x-rentflow-board'] !== capability) return res.writeHead(403).end()
      const path = new URL(req.url, origin)
      if (path.origin !== origin.origin) return res.writeHead(403).end()
      if (path.pathname === '/__rentflow_live_demo__') {
        return res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' }).end(html)
      }
      const headers = { ...req.headers, host: qaOrigin.host }
      for (const name of ['cookie', 'connection', 'x-rentflow-board']) delete headers[name]
      let login = false
      if (path.pathname.startsWith('/api/')) {
        let referrer
        try { referrer = new URL(req.headers.referer) } catch { return res.writeHead(403).end() }
        const role = referrer.pathname.match(/^\/(user|owner|manager|staff|accountant|admin)\/dashboard\/?$/)?.[1]
        if (referrer.origin !== origin.origin) return res.writeHead(403).end()
        const loginPage = referrer.pathname === '/login'
        login = loginPage && path.pathname === '/api/login' && req.method === 'POST' && !renterCookie
        if (loginPage && path.pathname === '/api/v10/me' && req.method === 'GET' && renterCookie) {
          headers.cookie = renterCookie
        } else if (roles.has(role) && !/^\/api\/(login|logout)\/?$/.test(path.pathname)) {
          headers.cookie = roles.get(role)
        } else if (!login) return res.writeHead(403).end()
        headers['x-rentflow-web'] = '1'
        headers.referer = new URL(referrer.pathname, qaOrigin).href
        if (headers.origin) headers.origin = qaOrigin.origin
      }
      const upstream = http.request(new URL(path.pathname + path.search, qaOrigin), { method: req.method, headers }, response => {
        const responseHeaders = { ...response.headers }
        if (login && response.statusCode >= 200 && response.statusCode < 300) {
          renterCookie = (responseHeaders['set-cookie'] ?? []).find(cookie => cookie.startsWith('rentflow_session='))?.split(';')[0]
          if (renterCookie) roles.set('user', renterCookie)
        }
        delete responseHeaders['set-cookie']
        if (path.pathname.startsWith('/api/')) responseHeaders['cache-control'] = 'no-store'
        res.writeHead(response.statusCode, responseHeaders)
        response.pipe(res)
      })
      upstream.setTimeout(20000, () => upstream.destroy(new Error('QA timed out')))
      upstream.on('error', () => {
        if (!res.headersSent) res.writeHead(502).end()
        else res.destroy()
      })
      res.once('close', () => { if (!res.writableFinished) upstream.destroy() })
      req.pipe(upstream)
    })
    await new Promise((resolve, reject) => {
      listener.once('error', reject)
      listener.listen(0, '127.0.0.1', resolve)
    })
    origin = new URL('http://127.0.0.1:' + listener.address().port)
    await page.context().setExtraHTTPHeaders({ 'X-RentFlow-Board': capability })
    await page.route(candidate => candidate.origin !== origin.origin, route => route.abort())
    await page.goto(new URL('/__rentflow_live_demo__', origin).href)
    await phone.locator('.portal-login .demo-mode-link').waitFor()
  }
  function close() {
    if (listener) { listener.close(); listener.closeAllConnections() }
  }
  const phone = page.frameLocator('iframe[name=mobile-user]')
  const desktop = role => page.frameLocator('iframe[name=desk-' + role + ']')

  async function actor(frame) {
    return frame.locator('body').evaluate(async () => {
      const res = await fetch('/api/overview', { headers: { 'X-RentFlow-Web': '1' } })
      if (!res.ok) throw Error('QA session unavailable')
      return (await res.json()).actor.role
    })
  }
  async function select(role, reload = false) {
    await gate()
    const frame = desktop(role)
    const button = page.locator('button[data-role="' + role + '"]')
    const existing = page.frame({ name: 'desk-' + role })
    await button.evaluate(element => { element.dataset.automated = 'true' })
    try { await click(button) }
    finally { await button.evaluate(element => { delete element.dataset.automated }) }
    if (reload) {
      if (existing) await Promise.all([existing.waitForNavigation({ waitUntil: 'domcontentloaded' }), click(page.getByRole('button', { name: 'Tải lại Web' }))])
    }
    await frame.locator('main h1').first().waitFor()
    const expected = { user: 'RENTER', owner: 'OWNER', manager: 'MANAGER', staff: 'STAFF', accountant: 'ACCOUNTANT', admin: 'ADMIN' }
    assert.equal(await actor(frame), expected[role])
    if (!verify) visitedRoles.add(expected[role])
    else if (presentationStarted) visitedRoles.add(expected[role])
    await hold(1250)
    return frame
  }
  async function gate() {
    while (await page.evaluate(() => document.documentElement.dataset.paused === 'true')) { await delay(150) }
  }
  const elapsed = () => page.evaluate(() => window.rentflowLive.elapsed())
  async function until(ms) {
    if (verify) return gate()
    while (true) {
      await gate()
      const remaining = ms - await elapsed()
      if (remaining <= 0) return
      await delay(Math.min(remaining, 180))
    }
  }
  async function controls() {
    await page.getByRole('button', { name: 'Tạm dừng', exact: true }).click()
    const before = await elapsed()
    await delay(220)
    assert.equal(await elapsed(), before, 'Clock must stop when paused')
    await page.getByRole('button', { name: 'Tiếp tục', exact: true }).click()
    await delay(100)
    assert(await elapsed() > before, 'Clock must resume')
    for (const [name, id] of [['Toàn màn hình điện thoại', 'mobile'], ['Toàn màn hình Web', 'desktop']]) {
      await page.getByRole('button', { name, exact: true }).click()
      await page.waitForFunction(id => document.fullscreenElement?.id === id, id)
      await page.getByRole('button', { name, exact: true }).click()
      await page.waitForFunction(() => !document.fullscreenElement)
    }
    for (const [role, expected] of [['user','RENTER'], ['manager','MANAGER'], ['staff','STAFF'], ['accountant','ACCOUNTANT'], ['admin','ADMIN']]) {
      assert.equal(await actor(await select(role)), expected)
      assert.equal(await actor(phone), 'RENTER')
    }
    await select('owner')
    presentationStarted = true
    console.log('PASS controls · pause/resume, both full-screen panes, six independent role sessions')
  }
  async function device(value) {
    await gate()
    await choose(page.getByLabel('Khung điện thoại'), value)
    await page.waitForFunction(width => document.querySelector('iframe[name=mobile-user]').contentWindow.innerWidth === width, value === 'ios' ? 390 : 412)
    await hold(1300)
  }
  async function go(label) {
    await gate()
    const quick = phone.getByRole('navigation', { name: /Điều hướng nhanh/ })
    const menu = phone.getByRole('navigation', { name: 'Quản lý', exact: true })
    const shortcutNames = { 'Tìm phòng': 'Trang chủ', 'Bảo trì': 'Báo sự cố', 'Hóa đơn & thanh toán': 'Hóa đơn', 'Hợp đồng': 'Hợp đồng' }
    const shortcut = quick.getByRole('button', { name: shortcutNames[label] || label, exact: true })
    if (await shortcut.isVisible()) await click(shortcut)
    else {
      if (!await menu.isVisible()) await click(quick.getByRole('button', { name: 'Menu', exact: true }))
      await click(menu.getByRole('button', { name: label, exact: true }))
    }
    const headings = { 'Tìm phòng': 'Tìm phòng phù hợp', 'Yêu cầu của tôi': 'Yêu cầu đặt phòng của tôi' }
    await phone.getByRole('heading', { name: headings[label] || label, level: 1, exact: true }).waitFor()
    await hold(1250)
  }
  async function scroll(locator) {
    await gate()
    await locator.waitFor()
    const moved = await locator.evaluate(element => {
      const rect = element.getBoundingClientRect()
      if (rect.top >= 0 && rect.bottom <= innerHeight) return false
      element.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'smooth' })
      return true
    })
    if (moved) await hold(420)
  }
  async function aim(locator) {
    await scroll(locator)
    if (verify) return null
    const rect = await locator.boundingBox()
    assert(rect, 'Không thấy vị trí thao tác')
    const start = pointer
    for (let step = 1; step <= 12; step++) {
      const t = step / 12
      const k = t * t * (3 - 2 * t)
      pointer = { x: start.x + (rect.x + rect.width / 2 - start.x) * k, y: start.y + (rect.y + rect.height / 2 - start.y) * k - 12 * Math.sin(Math.PI * t) }
      await page.mouse.move(pointer.x, pointer.y)
      await page.evaluate(({ x, y }) => {
        const icon = document.querySelector('.demo-pointer')
        icon.style.visibility = 'visible'
        icon.style.transform = 'translate(' + x + 'px,' + y + 'px)'
      }, pointer)
      await delay(14)
    }
    await hold(620)
    return pointer
  }
  async function click(locator) {
    const position = await aim(locator)
    if (position) await page.evaluate(({ x, y }) => {
      const touch = document.createElement('span')
      touch.className = 'demo-touch'
      Object.assign(touch.style, { left: x + 'px', top: y + 'px' })
      document.body.append(touch)
      touch.addEventListener('animationend', () => touch.remove(), { once: true })
    }, position)
    await locator.click()
  }
  async function playVideo(video) {
    await aim(video)
    await video.press('Space')
  }
  async function choose(locator, value) { await aim(locator); await locator.selectOption(value) }
  async function type(locator, value) {
    if (verify || await locator.getAttribute('type') === 'datetime-local') return locator.fill(value)
    await click(locator)
    await locator.fill('')
    await locator.pressSequentially(value, { delay: 23 })
  }
  async function login(account, password) {
    await hold(1500)
    await type(phone.locator('[name=identifier]'), account)
    assert.equal(await phone.locator('[name=password]').getAttribute('type'), 'password')
    await type(phone.locator('[name=password]'), password)
    await click(phone.getByRole('button', { name: 'Đăng nhập', exact: true }))
    await phone.locator('.rental-card').first().waitFor()
    assert.equal(await actor(phone), 'RENTER')
    visitedRoles.add('RENTER')
    await hold(2000)
  }
  async function hold(ms) { await until(await elapsed() + ms) }
  return { mount, close, visitedRoles, playVideo, get origin() { return origin }, phone, select, actor, go, device, controls, gate, hold, until, elapsed, login, click, choose, type, scroll }
}

