import nodemailer, { type SendMailOptions } from 'nodemailer';
import { renderConfirmationRequest, renderConfirmedReservation, renderSmtpTest, type ConfirmationEmailInput, type ConfirmedEmailInput } from './email-templates';
import { appOrigin } from './http';
import { createCalendarIcs } from './calendar';
import { getSmtpConfig, type SmtpConfig } from './smtp';
import { getConfig } from './db';

async function deliver(message: SendMailOptions, smtp: SmtpConfig) {
  if (!smtp.host || !smtp.from) throw new Error('SMTP_HOST and SMTP_FROM are not configured. Configure SMTP to send confirmation emails.');
  if (!Number.isInteger(smtp.port) || smtp.port < 1 || smtp.port > 65535) throw new Error('Configure a valid SMTP_PORT.');
  if ((smtp.user && !smtp.password) || (!smtp.user && smtp.password)) throw new Error('Configure both SMTP_USER and SMTP_PASSWORD.');
  const transport = nodemailer.createTransport({ host: smtp.host, port: smtp.port, secure: smtp.secure, auth: smtp.user ? { user: smtp.user, pass: smtp.password } : undefined, connectionTimeout: 10000, greetingTimeout: 10000, socketTimeout: 15000 });
  try { const result = await transport.sendMail({ ...message, from: smtp.from }); if (!result.accepted.length) throw new Error('SMTP server did not accept the confirmation email.'); }
  finally { transport.close(); }
}

export async function sendConfirmation(input: ConfirmationEmailInput) {
  const smtp = await getSmtpConfig();
  const link = `${appOrigin()}/api/confirm?token=${encodeURIComponent(input.token)}`;
  await deliver({ to: input.email, ...renderConfirmationRequest(input, link, smtp.emailLanguage) }, smtp);
}

export async function sendConfirmedReservation(input: ConfirmedEmailInput, smtp: SmtpConfig) {
  const de = smtp.emailLanguage === 'de';
  const content = createCalendarIcs({ id: input.id, title: `${input.settings.venueName} · ${de ? 'Billard' : 'Billiards'}`, location: input.settings.venueName, start: input.start, end: input.end, description: `${de ? 'Bestätigte Reservierung' : 'Confirmed reservation'} · ${input.tableName}\n${de ? 'Keine automatische Aktualisierung bei Änderungen oder Stornierung.' : 'Not automatically updated after changes or cancellation.'}`, status: 'CONFIRMED' });
  await deliver({ to: input.email, ...renderConfirmedReservation(input, smtp.emailLanguage, appOrigin()), attachments: [{ filename: 'cueflow-reservation.ics', content, contentType: 'text/calendar; charset=utf-8; method=PUBLISH', contentDisposition: 'attachment' }] }, smtp);
}

export async function sendSmtpTest(to: string) {
  const smtp = await getSmtpConfig();
  const { settings } = await getConfig();
  await deliver({ to, ...renderSmtpTest(settings, appOrigin(), smtp.emailLanguage) }, smtp);
}
