import { api, jsonBody, sameOrigin } from '@/lib/http';
import { requireRole } from '@/lib/auth';
import { createManualReservation, listReservations } from '@/lib/reservations';
export const runtime = 'nodejs';
export const GET = api(async request => { requireRole(request); return Response.json(await listReservations(new URL(request.url).searchParams.get('date') ?? '')); });
export const POST = api(async request => { sameOrigin(request); requireRole(request); return Response.json(await createManualReservation(await jsonBody(request)), { status: 201 }); });
