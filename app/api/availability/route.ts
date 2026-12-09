import { api, throttle } from '@/lib/http';
import { availability } from '@/lib/reservations';
export const runtime = 'nodejs';
export const GET = api(async request => { await throttle(request, 'availability', 240, 60); const url = new URL(request.url); return Response.json(await availability(url.searchParams.get('date') ?? '', Number(url.searchParams.get('duration')))); });
