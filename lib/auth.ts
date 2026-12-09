import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import type { Role } from './types';
import { HttpError } from './booking';

export const SESSION_COOKIE = 'cueflow_session';
const SESSION_SECONDS = 8 * 60 * 60;
function secret() {
  const value = process.env.SESSION_SECRET;
  if (!value || value.length < 32) throw new Error('SESSION_SECRET must contain at least 32 characters.');
  return value;
}
function signature(value: string) { return createHmac('sha256', secret()).update(value).digest('base64url'); }
function equal(a: string, b: string) { return timingSafeEqual(createHash('sha256').update(a).digest(), createHash('sha256').update(b).digest()); }
export function signSession(role: Role, now = Date.now()) {
  const payload = Buffer.from(JSON.stringify({ role, exp: Math.floor(now / 1000) + SESSION_SECONDS })).toString('base64url');
  return `${payload}.${signature(payload)}`;
}
export function verifySession(token: string | undefined, now = Date.now()): Role | null {
  if (!token || token.length > 1024) return null;
  const parts = token.split('.');
  if (parts.length !== 2 || !equal(signature(parts[0]), parts[1])) return null;
  try { const data = JSON.parse(Buffer.from(parts[0], 'base64url').toString()); return (data.role === 'admin' || data.role === 'cashier') && Number.isInteger(data.exp) && data.exp > now / 1000 ? data.role : null; } catch { return null; }
}
export function authenticate(username: unknown, password: unknown): Role | null {
  if (typeof username !== 'string' || typeof password !== 'string' || username.length > 200 || password.length > 1000) return null;
  const adminUser = process.env.ADMIN_USERNAME, adminPassword = process.env.ADMIN_PASSWORD;
  const cashierUser = process.env.CASHIER_USERNAME, cashierPassword = process.env.CASHIER_PASSWORD;
  if (!adminUser || !adminPassword || !cashierUser || !cashierPassword) throw new Error('Configure ADMIN_USERNAME, ADMIN_PASSWORD, CASHIER_USERNAME and CASHIER_PASSWORD.');
  if (adminPassword.length < 12 || cashierPassword.length < 12) throw new Error('Configure account passwords with at least 12 characters.');
  if (adminUser === cashierUser) throw new Error('Configure different admin and cashier usernames.');
  if (equal(username, adminUser) && equal(password, adminPassword)) return 'admin';
  if (equal(username, cashierUser) && equal(password, cashierPassword)) return 'cashier';
  return null;
}
export function requestRole(request: Request) {
  const cookie = (request.headers.get('cookie') ?? '').split(';').map(x => x.trim()).find(x => x.startsWith(`${SESSION_COOKIE}=`));
  return verifySession(cookie?.slice(SESSION_COOKIE.length + 1));
}
export function requireRole(request: Request, adminOnly = false) {
  const role = requestRole(request);
  if (!role) throw new HttpError(401, 'Please sign in.');
  if (adminOnly && role !== 'admin') throw new HttpError(403, 'Administrator access is required.');
  return role;
}
export function sessionCookie(value: string, clear = false) {
  return `${SESSION_COOKIE}=${value}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${clear ? 0 : SESSION_SECONDS}${process.env.APP_URL?.startsWith('https://') ? '; Secure' : ''}`;
}
