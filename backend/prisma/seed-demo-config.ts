export function demoPassword() {
  const url = new URL(process.env.DATABASE_URL ?? '');
  const password = process.env.DEMO_PASSWORD;
  const legacyDemoDatabase = url.pathname === '/rentflow_v10_demo' && ['mysql', 'localhost', '127.0.0.1'].includes(url.hostname);
  const integratedDatabase = url.pathname === '/rentflow' && url.hostname === '127.0.0.1' && url.port === '33318';
  if (process.env.RENTFLOW_V10_DEMO !== '1' || process.env.NODE_ENV === 'production' || process.env.PUBLIC_ORIGIN ||
      !(legacyDemoDatabase || integratedDatabase)) {
    throw new Error('Tác vụ chỉ được chạy trong cơ sở dữ liệu demo V10 được cho phép.');
  }
  if (!password || (password.length < 12 && password !== 'Demo@2026!')) {
    throw new Error('Hãy đặt DEMO_PASSWORD theo gói demo hoặc dùng mật khẩu ít nhất 12 ký tự.');
  }
  return password;
}
