import { HttpError } from '@/lib/booking';
import { requestConfirmation } from '@/lib/confirmation';
import { api } from '@/lib/http';
import { getReservationConfirmation } from '@/lib/reservations';

export const runtime = 'nodejs';
export const GET = api(async request => {
  const id = requestConfirmation(request);
  if (!id) throw new HttpError(401, 'Reservation confirmation access has expired.');
  return Response.json(await getReservationConfirmation(id));
});
