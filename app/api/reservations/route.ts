import { api, jsonBody, sameOrigin, throttle } from '@/lib/http';
import { createReservation } from '@/lib/reservations';
export const runtime = 'nodejs';
export const POST = api(async request => { sameOrigin(request); await throttle(request, 'booking', 10, 3600); return Response.json(await createReservation(await jsonBody(request)), { status: 201 }); });
