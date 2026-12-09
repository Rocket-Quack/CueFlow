import { api, sameOrigin } from '@/lib/http';
import { sessionCookie } from '@/lib/auth';
export const runtime = 'nodejs';
export const POST = api(async request => { sameOrigin(request); return Response.json({ ok: true }, { headers: { 'Set-Cookie': sessionCookie('', true) } }); });
