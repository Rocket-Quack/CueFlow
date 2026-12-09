import { api, appOrigin, throttle } from '@/lib/http';
import { confirmReservation } from '@/lib/reservations';
export const runtime = 'nodejs';
export const GET = api(async request => { await throttle(request, 'confirmation', 60, 3600); const success = await confirmReservation(new URL(request.url).searchParams.get('token')); return Response.redirect(appOrigin() + '/?confirmed=' + (success ? '1' : '0'), 303); });
