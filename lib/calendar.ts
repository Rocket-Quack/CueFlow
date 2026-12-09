export interface CalendarEvent {
  id: string;
  title: string;
  location: string;
  start: string;
  end: string;
  description: string;
  status?: 'TENTATIVE' | 'CONFIRMED';
}

function utcDate(value: string | Date): string {
  return new Date(value).toISOString();
}

function calendarDate(value: string | Date): string {
  return utcDate(value).replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
}

function escapeText(value: string): string {
  return value
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '')
    .replace(/\\/g, '\\\\')
    .replace(/\r\n|\r|\n/g, '\\n')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,');
}

// RFC 5545 limits physical lines to 75 UTF-8 octets, including continuation whitespace.
function foldLine(line: string): string {
  let folded = '';
  let bytes = 0;
  for (const character of line) {
    const point = character.codePointAt(0)!;
    const width = point <= 0x7f ? 1 : point <= 0x7ff ? 2 : point <= 0xffff ? 3 : 4;
    if (bytes + width > 75) {
      folded += '\r\n ';
      bytes = 1;
    }
    folded += character;
    bytes += width;
  }
  return folded;
}

export function createCalendarIcs(event: CalendarEvent, now: Date = new Date()): string {
  return [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//CueFlow//Reservation Calendar//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    'BEGIN:VEVENT',
    `UID:${encodeURIComponent(event.id)}@cueflow`,
    `DTSTAMP:${calendarDate(now)}`,
    `DTSTART:${calendarDate(event.start)}`,
    `DTEND:${calendarDate(event.end)}`,
    `SUMMARY:${escapeText(event.title)}`,
    `LOCATION:${escapeText(event.location)}`,
    `DESCRIPTION:${escapeText(event.description)}`,
    `STATUS:${event.status ?? 'TENTATIVE'}`,
    'END:VEVENT',
    'END:VCALENDAR',
  ].map(foldLine).join('\r\n') + '\r\n';
}

export function googleCalendarUrl(event: CalendarEvent): string {
  const url = new URL('https://calendar.google.com/calendar/render');
  url.search = new URLSearchParams({
    action: 'TEMPLATE',
    text: event.title,
    dates: `${calendarDate(event.start)}/${calendarDate(event.end)}`,
    details: event.description,
    location: event.location,
    ctz: 'UTC',
  }).toString();
  return url.toString();
}

export function outlookCalendarUrl(event: CalendarEvent): string {
  const url = new URL('https://outlook.live.com/calendar/0/deeplink/compose');
  url.search = new URLSearchParams({
    path: '/calendar/action/compose',
    rru: 'addevent',
    subject: event.title,
    startdt: utcDate(event.start),
    enddt: utcDate(event.end),
    body: event.description,
    location: event.location,
  }).toString();
  return url.toString();
}
