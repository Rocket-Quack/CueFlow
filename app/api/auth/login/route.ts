import { api, jsonBody, sameOrigin, throttle } from '@/lib/http';
import { authenticate, sessionCookie, signSession } from '@/lib/auth';
import { HttpError } from '@/lib/booking';
export const runtime = 'nodejs';
export const POST = api(async request => { sameOrigin(request); await throttle(request, 'login', 10, 900); const body = await jsonBody(request); const role = authenticate(body.username, body.password); if (!role) throw new HttpError(401, 'Invalid username or password.'); return Response.json({ role }, { headers: { 'Set-Cookie': sessionCookie(signSession(role)) } }); });
