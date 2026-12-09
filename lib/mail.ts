import nodemailer, { type SendMailOptions } from 'nodemailer';
import { DateTime } from 'luxon';
import { appOrigin } from './http';
import { createCalendarIcs } from './calendar';
import { getSmtpConfig, type SmtpConfig } from './smtp';
import type { Locale, Settings } from './types';

async function deliver(message: SendMailOptions, smtp: SmtpConfig) {
  if (!smtp.host || !smtp.from) throw new Error('SMTP_HOST and SMTP_FROM are not configured. Configure SMTP to send confirmation emails.');
  if (!Number.isInteger(smtp.port) || smtp.port < 1 || smtp.port > 65535) throw new Error('Configure a valid SMTP_PORT.');
  if ((smtp.user && !smtp.password) || (!smtp.user && smtp.password)) throw new Error('Configure both SMTP_USER and SMTP_PASSWORD.');
  const transport = nodemailer.createTransport({ host: smtp.host, port: smtp.port, secure: smtp.secure, auth: smtp.user ? { user: smtp.user, pass: smtp.password } : undefined, connectionTimeout: 10000, greetingTimeout: 10000, socketTimeout: 15000 });
  try { const result = await transport.sendMail({ ...message, from: smtp.from }); if (!result.accepted.length) throw new Error('SMTP server did not accept the confirmation email.'); }
  finally { transport.close(); }
}

export async function sendConfirmation(input: { email: string; firstName: string; token: string; start: string; end: string; expiresAt: string; tableName: string; locale: Locale; settings: Settings }) {
  const link = `${appOrigin()}/api/confirm?token=${encodeURIComponent(input.token)}`;
  const de = input.locale === 'de';
  const start = DateTime.fromISO(input.start).setZone(input.settings.timezone).setLocale(input.locale);
  const end = DateTime.fromISO(input.end).setZone(input.settings.timezone).setLocale(input.locale);
  const expires = DateTime.fromISO(input.expiresAt).setZone(input.settings.timezone).setLocale(input.locale);
  const text = de
    ? `Hallo ${input.firstName},\n\nbitte bestätige deine Reservierung bei ${input.settings.venueName}:\n${input.tableName}\n${start.toFormat('dd.MM.yyyy HH:mm')} – ${end.toFormat('dd.MM.yyyy HH:mm')} (${input.settings.timezone})\n\n${link}\n\nDer Link ist bis ${expires.toFormat('dd.MM.yyyy HH:mm:ss')} (${input.settings.timezone}) gültig, höchstens ${input.settings.holdMinutes} Minuten und längstens bis Reservierungsbeginn. Ohne Bestätigung wird der Tisch wieder freigegeben. Nach erfolgreicher Bestätigung erhältst du eine weitere E-Mail mit einer optionalen ICS-Datei für deinen Kalender.`
    : `Hello ${input.firstName},\n\nplease confirm your reservation at ${input.settings.venueName}:\n${input.tableName}\n${start.toFormat('dd LLL yyyy HH:mm')} – ${end.toFormat('dd LLL yyyy HH:mm')} (${input.settings.timezone})\n\n${link}\n\nThis link expires at ${expires.toFormat('dd LLL yyyy HH:mm:ss')} (${input.settings.timezone}), after at most ${input.settings.holdMinutes} minutes and no later than the reservation start. Without confirmation the table will be released. After confirming, you will receive another email with an optional ICS calendar attachment.`;
  await deliver({ to: input.email, subject: `${input.settings.venueName}: ${de ? 'Reservierung bestätigen' : 'Confirm your reservation'}`, text }, await getSmtpConfig());
}
export async function sendConfirmedReservation(input: { id: string; email: string; firstName: string; start: string; end: string; tableName: string; locale: Locale; settings: Settings }, smtp: SmtpConfig) {
  const de = input.locale === 'de';
  const start = DateTime.fromISO(input.start).setZone(input.settings.timezone).setLocale(input.locale);
  const end = DateTime.fromISO(input.end).setZone(input.settings.timezone).setLocale(input.locale);
  const text = de
    ? `Hallo ${input.firstName},\n\ndeine Reservierung bei ${input.settings.venueName} ist bestätigt:\n${input.tableName}\n${start.toFormat('dd.MM.yyyy HH:mm')} – ${end.toFormat('dd.MM.yyyy HH:mm')} (${input.settings.timezone})\n\nDu kannst die angehängte ICS-Datei optional in Apple Kalender, Google Kalender, Outlook oder einem anderen Kalender öffnen und übernehmen. Du kannst sie auch ignorieren; deine Reservierung bleibt gültig. Der importierte Termin wird bei späteren Änderungen oder Stornierungen nicht automatisch aktualisiert.`
    : `Hello ${input.firstName},\n\nyour reservation at ${input.settings.venueName} is confirmed:\n${input.tableName}\n${start.toFormat('dd LLL yyyy HH:mm')} – ${end.toFormat('dd LLL yyyy HH:mm')} (${input.settings.timezone})\n\nOptionally open and import the attached ICS file in Apple Calendar, Google Calendar, Outlook or another calendar. You may ignore it; your reservation remains valid. The imported event is not automatically updated after changes or cancellations.`;
  const content = createCalendarIcs({ id: input.id, title: `${input.settings.venueName} · ${de ? 'Billard' : 'Billiards'}`, location: input.settings.venueName, start: input.start, end: input.end, description: `${de ? 'Bestätigte Reservierung' : 'Confirmed reservation'} · ${input.tableName}\n${de ? 'Keine automatische Aktualisierung bei Änderungen oder Stornierung.' : 'Not automatically updated after changes or cancellation.'}`, status: 'CONFIRMED' });
  await deliver({ to: input.email, subject: `${input.settings.venueName}: ${de ? 'Reservierung bestätigt' : 'Reservation confirmed'}`, text, attachments: [{ filename: 'cueflow-reservation.ics', content, contentType: 'text/calendar; charset=utf-8; method=PUBLISH', contentDisposition: 'attachment' }] }, smtp);
}

export async function sendSmtpTest(to: string, locale: Locale) {
  const de = locale === 'de';
  await deliver({ to, subject: de ? 'CueFlow: SMTP-Test' : 'CueFlow: SMTP test', text: de ? 'Diese Test-E-Mail wurde mit den gespeicherten SMTP-Einstellungen von CueFlow versendet. Es wurde keine Reservierung angelegt.' : 'This test email was sent using the saved CueFlow SMTP settings. No reservation was created.' }, await getSmtpConfig());
}
