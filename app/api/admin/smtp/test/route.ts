import { requireRole } from '@/lib/auth';
import { HttpError, requireValue } from '@/lib/booking';
import { api, jsonBody, sameOrigin, throttle } from '@/lib/http';
import { sendSmtpTest } from '@/lib/mail';

export const runtime = 'nodejs';
export const POST = api(async request => {
  sameOrigin(request);
  requireRole(request, true);
  const body = await jsonBody(request);
  requireValue(typeof body.to === 'string' && body.to.length <= 254 && /^[^\s@<>,;:"\\]+@[^\s@<>,;:"\\]+\.[^\s@<>,;:"\\]+$/.test(body.to) && !/[\x00-\x1f\x7f-\x9f]/.test(body.to), 'Enter one valid recipient email address.');
  requireValue(body.locale === 'de' || body.locale === 'en', 'Choose German or English.');
  await throttle(request, 'smtp-test', 5, 60);
  try { await sendSmtpTest(body.to, body.locale); }
  catch { throw new HttpError(502, body.locale === 'de' ? 'Test-E-Mail konnte nicht versendet werden. Bitte prüfe die gespeicherten SMTP-Einstellungen und den Empfänger.' : 'Could not send test email. Check the saved SMTP settings and recipient.'); }
  return Response.json({ accepted: true });
});
