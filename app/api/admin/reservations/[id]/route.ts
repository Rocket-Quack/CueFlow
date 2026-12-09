import { api, jsonBody, sameOrigin } from '@/lib/http';
import { requireRole } from '@/lib/auth';
import { updateReservation } from '@/lib/reservations';
import { transaction } from '@/lib/db';
import { HttpError, requireValue } from '@/lib/booking';
export const runtime = 'nodejs';
export const PATCH = api(async (request, context) => { sameOrigin(request); requireRole(request, true); return Response.json(await updateReservation((await context.params).id, await jsonBody(request))); });
export const DELETE = api(async (request, context) => { sameOrigin(request); requireRole(request, true); const { id } = await context.params; requireValue(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id), 'Invalid reservation ID.'); await transaction(async client => { const result = await client.query('DELETE FROM reservations WHERE id=$1', [id]); if (!result.rowCount) throw new HttpError(404, 'Reservation not found.'); }); return Response.json({ ok: true }); });
