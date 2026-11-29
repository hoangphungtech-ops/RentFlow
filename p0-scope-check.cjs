const assert = require('node:assert/strict');
const { chromium } = require('./web/node_modules/playwright-core');

const origin = process.env.RENTFLOW_TEST_ORIGIN;
const password = process.env.DEMO_PASSWORD;

async function main() {
  const browser = await chromium.launch({
    executablePath: process.env.RENTFLOW_BROWSER_EXECUTABLE,
    headless: true
  });

  const contexts = {};

  try {
    for (const account of ['testquanly', 'testquanly2', 'testadmin']) {
      const context = await browser.newContext();
      contexts[account] = context;

      const page = await context.newPage();
      await page.goto(origin + '/login');
      await page.locator('input[name=identifier]').fill(account);
      await page.locator('input[name=password]').fill(password);
      await page.getByRole('button', {name:'Đăng nhập'}).click();

      const portal = account === 'testadmin' ? 'admin' : 'manager';
      await page.waitForURL('**/' + portal + '/dashboard');
    }

    async function overview(account) {
      const response = await contexts[account].request.get(
        origin + '/api/overview',
        {headers:{'X-RentFlow-Web':'1'}}
      );
      assert.equal(response.status(), 200);
      return response.json();
    }

    const minh = await overview('testquanly');
    const an = await overview('testquanly2');

    const minhNames = minh.properties.map(p => p.name);
    const anNames = an.properties.map(p => p.name);

    console.log('QUAN LY MINH:', minhNames);
    console.log('QUAN LY AN:', anNames);

    assert(minhNames.includes('Khu trọ Minh'));
    assert(!minhNames.includes('Khu trọ An'));
    assert(!minhNames.includes('Nguyễn Minh Hiếu'));

    assert(anNames.includes('Khu trọ An'));
    assert(!anNames.includes('Khu trọ Minh'));
    assert(!anNames.includes('Nguyễn Minh Hiếu'));

    const managerAdmin = await contexts.testquanly.request.get(
      origin + '/api/v10/admin',
      {headers:{'X-RentFlow-Web':'1'}}
    );

    const adminManager = await contexts.testadmin.request.get(
      origin + '/api/v10/manager',
      {headers:{'X-RentFlow-Web':'1'}}
    );

    assert.equal(managerAdmin.status(), 403);
    assert.equal(adminManager.status(), 403);

    console.log('PASS - Manager Minh chỉ thấy Khu trọ Minh');
    console.log('PASS - Manager An chỉ thấy Khu trọ An');
    console.log('PASS - Hai quản lý không truy cập chéo khu trọ');
    console.log('PASS - API phân quyền Admin/Manager');
    console.log('RESULT: P0.6 PASS');
  } finally {
    for (const context of Object.values(contexts)) {
      await context.close();
    }
    await browser.close();
  }
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});