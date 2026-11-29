import type { Request, Response } from 'express';
export const sessionCookie = 'rentflow_session';
export const webRequest = (request: Request) => request.get('x-rentflow-web') === '1';
function liteDemo() {
  if (process.env.RENTFLOW_LITE_DEMO !== '1' || process.env.NODE_ENV !== 'development') return false;
  const url = new URL(process.env.DATABASE_URL ?? 'mysql://invalid');
  return url.hostname === 'mysql' && url.pathname === '/rentflow_v10_demo';
}
export const production = () => process.env.NODE_ENV === 'production' || Boolean(process.env.PUBLIC_ORIGIN && !liteDemo());
export function setBrowserSession(response: Response, token?: string) {
  const options = { httpOnly: true, sameSite: 'strict' as const, secure: production() || Boolean(process.env.PUBLIC_ORIGIN), path: '/api' };
  if (token) response.cookie(sessionCookie, token, { ...options, maxAge: 8 * 3600_000 });
  else response.clearCookie(sessionCookie, options);
}
