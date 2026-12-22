import { DateTime } from 'luxon';
import type { Locale, Settings } from './types';

export interface RenderedEmail { subject: string; html: string; text: string }
export interface ReservationEmailInput {
  email: string;
  firstName: string;
  start: string;
  end: string;
  tableName: string;
  settings: Settings;
}
export interface ConfirmationEmailInput extends ReservationEmailInput { token: string; expiresAt: string }
export interface ConfirmedEmailInput extends ReservationEmailInput { id: string }

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character]!);
}
function paragraph(value: string): string { return `<p style="margin:0 0 20px;line-height:1.65;">${escapeHtml(value)}</p>`; }

function layout(locale: Locale, settings: Settings, websiteOrigin: string, title: string, preview: string, body: string, textBody: string[]): Pick<RenderedEmail, 'html' | 'text'> {
  const slogan = settings.venueSlogan?.trim();
  const privacyUrl = `${websiteOrigin}/#datenschutz`;
  const repositoryUrl = 'https://github.com/Rocket-Quack/CueFlow';
  const privacyLabel = locale === 'de' ? 'Datenschutz' : 'Privacy';
  const repositoryLabel = locale === 'de' ? 'CueFlow auf GitHub' : 'CueFlow on GitHub';
  const notice = locale === 'de' ? 'Diese E-Mail wurde automatisch versendet.' : 'This email was sent automatically.';
  const html = `<!doctype html>
<html lang="${locale}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${escapeHtml(title)}</title></head>
<body style="margin:0;padding:0;width:100%;background-color:#f1f5f9;color:#334155;font-family:Arial,Helvetica,sans-serif;font-size:16px;-webkit-text-size-adjust:100%;">
<div style="display:none;font-size:1px;line-height:1px;color:#f1f5f9;max-height:0;max-width:0;opacity:0;overflow:hidden;mso-hide:all;">${escapeHtml(preview)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:#f1f5f9;"><tr><td align="center" style="padding:24px 12px;">
<!--[if mso]><table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0"><tr><td><![endif]-->
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:600px;background-color:#ffffff;border:1px solid #dce4ee;border-radius:20px;">
<tr><td style="padding:28px 24px;background-color:#14243b;border-radius:20px 20px 0 0;word-break:break-word;"><p style="margin:0;color:#ffffff;font-size:22px;font-weight:bold;line-height:1.35;">${escapeHtml(settings.venueName)}</p>${slogan ? `<p style="margin:10px 0 0;color:#a8c9ef;font-size:14px;line-height:1.5;">${escapeHtml(slogan)}</p>` : ''}</td></tr>
<tr><td style="padding:28px 24px;word-break:break-word;"><h1 style="margin:0 0 24px;color:#14243b;font-size:26px;line-height:1.25;">${escapeHtml(title)}</h1>${body}</td></tr>
<tr><td style="padding:20px 24px;border-top:1px solid #e2e8f0;color:#64748b;font-size:12px;line-height:1.6;word-break:break-word;">${notice}<br><a href="${escapeHtml(privacyUrl)}" style="color:#2563eb;text-decoration:underline;">${privacyLabel}</a> &middot; <a href="${escapeHtml(repositoryUrl)}" style="color:#2563eb;text-decoration:underline;">${repositoryLabel}</a></td></tr>
</table>
<!--[if mso]></td></tr></table><![endif]-->
</td></tr></table></body></html>`;
  return { html, text: [settings.venueName, ...(slogan ? [slogan] : []), ...textBody, notice, `${privacyLabel}: ${privacyUrl}\n${repositoryLabel}: ${repositoryUrl}`].join('\n\n') };
}

function reservationDetails(input: ReservationEmailInput, locale: Locale): { html: string; text: string } {
  const de = locale === 'de';
  const start = DateTime.fromISO(input.start).setZone(input.settings.timezone).setLocale(locale);
  const end = DateTime.fromISO(input.end).setZone(input.settings.timezone).setLocale(locale);
  const dateFormat = de ? 'dd.MM.yyyy' : 'dd LLL yyyy';
  const rows = [
    [de ? 'Datum' : 'Date', start.toFormat(dateFormat)],
    [de ? 'Beginn' : 'Start', `${start.toFormat(`${dateFormat} HH:mm`)} (UTC${start.toFormat('ZZ')})`],
    [de ? 'Ende' : 'End', `${end.toFormat(`${dateFormat} HH:mm`)} (UTC${end.toFormat('ZZ')})`],
    [de ? 'Tisch' : 'Table', input.tableName],
    [de ? 'Zeitzone' : 'Time zone', input.settings.timezone],
  ];
  return {
    html: `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="table-layout:fixed;margin:0 0 24px;background-color:#f8fafc;border:1px solid #e2e8f0;border-radius:12px;">${rows.map(([label, value]) => `<tr><td width="30%" style="padding:10px 12px;vertical-align:top;color:#64748b;font-size:14px;line-height:1.5;word-break:break-word;">${escapeHtml(label)}</td><td style="padding:10px 12px;vertical-align:top;color:#14243b;font-size:14px;font-weight:bold;line-height:1.5;word-break:break-word;">${escapeHtml(value)}</td></tr>`).join('')}</table>`,
    text: rows.map(([label, value]) => `${label}: ${value}`).join('\n'),
  };
}

export function renderConfirmationRequest(input: ConfirmationEmailInput, confirmationUrl: string, locale: Locale): RenderedEmail {
  const de = locale === 'de';
  const title = de ? 'Reservierung bestätigen' : 'Confirm your reservation';
  const greeting = `${de ? 'Hallo' : 'Hello'} ${input.firstName},`;
  const intro = de ? `danke für deine Anfrage bei ${input.settings.venueName}! Bestätige jetzt mit einem Klick, damit dein Tisch fest für dich reserviert ist.` : `thanks for your request at ${input.settings.venueName}! Confirm with one click to secure your table.`;
  // The actual deadline can never extend beyond the reservation start.
  const deadline = DateTime.fromMillis(Math.min(DateTime.fromISO(input.expiresAt).toMillis(), DateTime.fromISO(input.start).toMillis()), { zone: input.settings.timezone }).setLocale(locale);
  const expires = deadline.toFormat(de ? 'dd.MM.yyyy HH:mm:ss' : 'dd LLL yyyy HH:mm:ss');
  const expiry = de ? `Bitte bestätige bis ${expires} (${input.settings.timezone}). Ohne Bestätigung wird der Tisch wieder freigegeben.` : `Please confirm by ${expires} (${input.settings.timezone}). Without confirmation, the table will be released.`;
  const next = de ? 'Nach der Bestätigung erhältst du eine weitere E-Mail mit deinen Buchungsdetails und einem optionalen Kalenderanhang.' : 'After confirming, you will receive another email with your booking details and an optional calendar attachment.';
  const fallback = de ? 'Falls die Schaltfläche nicht funktioniert, öffne diesen Link:' : 'If the button does not work, open this link:';
  const details = reservationDetails(input, locale);
  const button = `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 24px;"><tr><td align="center" bgcolor="#2563eb" style="border-radius:8px;mso-padding-alt:16px 20px;"><a href="${escapeHtml(confirmationUrl)}" style="display:inline-block;padding:16px 20px;border:1px solid #2563eb;border-radius:8px;color:#ffffff;font-size:16px;font-weight:bold;line-height:1.4;text-align:center;text-decoration:none;">${title}</a></td></tr></table>`;
  const body = paragraph(greeting) + paragraph(intro) + details.html + button + paragraph(expiry) + paragraph(next) + paragraph(fallback) + `<p style="margin:0;font-size:13px;line-height:1.6;word-break:break-all;"><a href="${escapeHtml(confirmationUrl)}" style="color:#2563eb;text-decoration:underline;">${escapeHtml(confirmationUrl)}</a></p>`;
  return {
    subject: `${input.settings.venueName}: ${title}`.replace(/[\r\n]+/g, ' '),
    ...layout(locale, input.settings, new URL(confirmationUrl).origin, title, expiry, body, [greeting, intro, details.text, `${title}:\n${confirmationUrl}`, expiry, next, `${fallback}\n${confirmationUrl}`]),
  };
}

export function renderConfirmedReservation(input: ConfirmedEmailInput, locale: Locale, websiteOrigin: string): RenderedEmail {
  const de = locale === 'de';
  const title = de ? 'Reservierung bestätigt' : 'Reservation confirmed';
  const greeting = `${de ? 'Hallo' : 'Hello'} ${input.firstName},`;
  const intro = de ? `deine Reservierung bei ${input.settings.venueName} ist bestätigt. Wir freuen uns auf deinen Besuch!` : `your reservation at ${input.settings.venueName} is confirmed. We look forward to seeing you!`;
  const calendarTitle = de ? 'Optional: In deinen Kalender übernehmen' : 'Optional: Add to your calendar';
  const calendar = de ? 'Mit dem Anhang kannst du den Termin in deinen Kalender übernehmen. Das ist freiwillig: Deine Reservierung ist bereits bestätigt. Bei Änderungen oder Stornierungen wird der Kalendereintrag nicht automatisch aktualisiert.' : 'Use the attachment to add the event to your calendar if you wish. Your reservation is already confirmed. The calendar event is not automatically updated after changes or cancellations.';
  const details = reservationDetails(input, locale);
  return {
    subject: `${input.settings.venueName}: ${title}`.replace(/[\r\n]+/g, ' '),
    ...layout(locale, input.settings, websiteOrigin, title, intro, paragraph(greeting) + paragraph(intro) + details.html + `<h2 style="margin:0 0 12px;color:#14243b;font-size:18px;line-height:1.4;">${calendarTitle}</h2>` + paragraph(calendar), [title, greeting, intro, details.text, calendarTitle, calendar]),
  };
}

export function renderSmtpTest(settings: Settings, websiteOrigin: string, locale: Locale): RenderedEmail {
  const de = locale === 'de';
  const title = de ? 'Test-E-Mail angekommen' : 'Your test email has arrived';
  const message = de ? `Der E-Mail-Versand für ${settings.venueName} funktioniert mit den gespeicherten Einstellungen.` : `Email delivery for ${settings.venueName} is working with the saved settings.`;
  const notice = de ? 'Dies ist nur ein Test, keine Reservierung. Du musst nichts weiter tun.' : 'This is only a test, not a reservation. You do not need to do anything else.';
  return {
    subject: `${settings.venueName}: ${de ? 'Test-E-Mail' : 'Test email'}`.replace(/[\r\n]+/g, ' '),
    ...layout(locale, settings, websiteOrigin, title, message, paragraph(message) + paragraph(notice), [title, message, notice]),
  };
}
