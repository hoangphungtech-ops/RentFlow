export function demoPassword() {
  const url = new URL(process.env.DATABASE_URL ?? '');
  const password = process.env.DEMO_PASSWORD;
  if (process.env.RENTFLOW_V10_DEMO !== '1' || process.env.NODE_ENV === 'production' || process.env.PUBLIC_ORIGIN ||
      !['mysql', 'localhost', '127.0.0.1'].includes(url.hostname) || url.pathname !== '/rentflow_v10_demo') {
    throw new Error('Tác vụ chỉ được chạy trong cơ sở dữ liệu rentflow_v10_demo khi bật chế độ demo.');
  }
  if (!password || (password.length < 12 && password !== 'Demo@2026!')) {
    throw new Error('Hãy đặt DEMO_PASSWORD theo gói demo hoặc dùng mật khẩu ít nhất 12 ký tự.');
  }
  return password;
}

export function configuredDemoPayee() {
  const bankBin = process.env.RENTFLOW_DEMO_PAYEE_BIN?.trim();
  const bankAccountNo = process.env.RENTFLOW_DEMO_PAYEE_ACCOUNT?.trim();
  const bankAccountName = process.env.RENTFLOW_DEMO_PAYEE_NAME?.trim();
  if (!bankBin && !bankAccountNo && !bankAccountName) return undefined;
  if (!bankBin || !/^\d{6}$/.test(bankBin) || !bankAccountNo || !/^[A-Za-z0-9]{6,25}$/.test(bankAccountNo)
    || !bankAccountName || bankAccountName.length > 120) {
    throw new Error('Cấu hình tài khoản demo không đầy đủ hoặc không hợp lệ.');
  }
  return { bankBin, bankAccountNo, bankAccountName, bankNameVerified: false };
}
