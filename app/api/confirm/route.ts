import { HttpError } from '@/lib/booking';
import { confirmationCookie, signConfirmation, validateConfirmationSigning } from '@/lib/confirmation';
import { api, appOrigin, throttle } from '@/lib/http';
import { confirmReservation } from '@/lib/reservations';
export const runtime = 'nodejs';
export const GET = api(async request => {
  await throttle(request, 'confirmation', 60, 3600);
  const origin = appOrigin();
  validateConfirmationSigning();
  let reservation;
  try { reservation = await confirmReservation(new URL(request.url).searchParams.get('token')); }
  catch (error) {
    if (!(error instanceof HttpError) || error.status !== 503) throw error;
    return redirect('/confirmation?error=delivery', confirmationCookie('', true));
  }
  return reservation
    ? redirect('/confirmation', confirmationCookie(signConfirmation(reservation.id)))
    : redirect('/confirmation?error=invalid', confirmationCookie('', true));

  function redirect(path: string, cookie: string) {
    return new Response(null, { status: 303, headers: { Location: origin + path, 'Set-Cookie': cookie, 'Referrer-Policy': 'no-referrer' } });
  }
});
