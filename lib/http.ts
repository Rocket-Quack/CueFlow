import { createHash } from 'node:crypto';
import { HttpError } from './booking';
import { rateLimit } from './db';

export function appOrigin() {
  const value = process.env.APP_URL;
  if (!value) throw new Error('APP_URL must be the public application URL, for example https://cueflow.example.com.');
  const url = new URL(value);
  if (!['http:', 'https:'].includes(url.protocol)) throw new Error('APP_URL must use HTTP or HTTPS.');
  return url.origin;
}
export function sameOrigin(request: Request) {
  if (request.headers.get('origin') !== appOrigin()) throw new HttpError(403, 'Request origin is not allowed.');
}
export async function jsonBody(request: Request, maximum = 65536): Promise<Record<string, unknown>> {
  if (!request.headers.get('content-type')?.includes('application/json')) throw new HttpError(415, 'Send application/json.');
  const reader = request.body?.getReader();
  if (!reader) throw new HttpError(400, 'A JSON body is required.');
  const chunks: Uint8Array[] = []; let size = 0;
  try { for (;;) { const { done, value } = await reader.read(); if (done) break; size += value.byteLength; if (size > maximum) { await reader.cancel(); throw new HttpError(413, 'Request body is too large.'); } chunks.push(value); } }
  finally { reader.releaseLock(); }
  try { const body = JSON.parse(Buffer.concat(chunks).toString('utf8')); if (!body || typeof body !== 'object' || Array.isArray(body)) throw new Error(); return body; }
  catch { throw new HttpError(400, 'Invalid JSON body.'); }
}
export async function throttle(request: Request, action: string, maximum: number, seconds: number) {
  // Only trust the proxy header when deployment explicitly guarantees it is overwritten.
  const address = process.env.TRUST_PROXY === 'true' ? request.headers.get('x-forwarded-for')?.split(',')[0].trim() ?? 'unknown' : 'shared';
  const key = createHash('sha256').update(`${action}:${address}`).digest('hex');
  await rateLimit(key, maximum, seconds);
}
export function api(handler: (request: Request, context: { params: Promise<Record<string, string>> }) => Promise<Response>) {
  return async (request: Request, context: { params: Promise<Record<string, string>> }) => {
    try { const response = await handler(request, context); const headers = new Headers(response.headers); headers.set('Cache-Control', 'no-store'); return new Response(response.body, { status: response.status, statusText: response.statusText, headers }); }
    catch (error) {
      if (error instanceof HttpError) return Response.json({ error: error.message }, { status: error.status, headers: { 'Cache-Control': 'no-store' } });
      const code = error !== null && typeof error === 'object' && 'code' in error ? error.code : undefined;
      if (code === '23P01') return Response.json({ error: 'This table was just booked. Please choose another time or table.' }, { status: 409 });
      console.error('CueFlow API error:', error);
      const configuration = error instanceof Error && /not configured|Configure |must contain|APP_URL|initialized/.test(error.message);
      return Response.json({ error: configuration && error instanceof Error ? error.message : 'The service is unavailable. Check the PostgreSQL and SMTP configuration and server logs.' }, { status: 503 });
    }
  };
}
