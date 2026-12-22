import { createHmac, timingSafeEqual } from 'node:crypto';

export const CONFIRMATION_COOKIE = 'cueflow_confirmation';
const RECEIPT_SECONDS = 30 * 60;
const PURPOSE = 'reservation-confirmation';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function secret() {
  const value = process.env.SESSION_SECRET;
  if (!value || value.length < 32) throw new Error('SESSION_SECRET must contain at least 32 characters.');
  return value;
}
export function validateConfirmationSigning() { secret(); }
function signature(payload: string) {
  return createHmac('sha256', secret()).update(`cueflow:${PURPOSE}:v1:`).update(payload).digest();
}
export function signConfirmation(id: string, now = Date.now()) {
  if (!UUID.test(id)) throw new Error('Invalid reservation ID.');
  const payload = Buffer.from(JSON.stringify({ id, exp: Math.floor(now / 1000) + RECEIPT_SECONDS })).toString('base64url');
  return `${PURPOSE}.${payload}.${signature(payload).toString('base64url')}`;
}
export function verifyConfirmation(token: string | undefined, now = Date.now()): string | null {
  if (!token || token.length > 512) return null;
  const parts = token.split('.');
  if (parts.length !== 3 || parts[0] !== PURPOSE || !/^[A-Za-z0-9_-]+$/.test(parts[1]) || !/^[A-Za-z0-9_-]{43}$/.test(parts[2])) return null;
  const supplied = Buffer.from(parts[2], 'base64url');
  if (supplied.length !== 32 || supplied.toString('base64url') !== parts[2] || !timingSafeEqual(signature(parts[1]), supplied)) return null;
  try {
    const data: unknown = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
    if (!data || typeof data !== 'object' || Array.isArray(data)) return null;
    const receipt = data as Record<string, unknown>;
    return Object.keys(receipt).length === 2 && typeof receipt.id === 'string' && UUID.test(receipt.id)
      && Number.isSafeInteger(receipt.exp) && (receipt.exp as number) > now / 1000
      && (receipt.exp as number) <= Math.floor(now / 1000) + RECEIPT_SECONDS ? receipt.id : null;
  } catch { return null; }
}
export function requestConfirmation(request: Request) {
  const cookie = (request.headers.get('cookie') ?? '').split(';').map(value => value.trim()).find(value => value.startsWith(`${CONFIRMATION_COOKIE}=`));
  return verifyConfirmation(cookie?.slice(CONFIRMATION_COOKIE.length + 1));
}
export function confirmationCookie(value: string, clear = false) {
  return `${CONFIRMATION_COOKIE}=${value}; Path=/api/confirmation; HttpOnly; SameSite=Lax; Max-Age=${clear ? 0 : RECEIPT_SECONDS}${process.env.APP_URL?.startsWith('https://') ? '; Secure' : ''}`;
}
