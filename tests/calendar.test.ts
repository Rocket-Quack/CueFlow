import test from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import CalendarActions from '../components/CalendarActions';
import { createCalendarIcs, googleCalendarUrl, outlookCalendarUrl } from '../lib/calendar';
import type { CalendarEvent } from '../lib/calendar';

const event: CalendarEvent = {
  id: '550e8400-e29b-41d4-a716-446655440000',
  title: 'Billard-Reservierung – Café Grün',
  location: 'Café Grün, Hauptstraße 5; Berlin',
  start: '2026-12-10T23:30:00.000Z',
  end: '2026-12-11T01:00:00.000Z',
  description: 'Vorläufig: Bitte die Reservierung per E-Mail bestätigen. Der Kalendereintrag ist keine Bestätigung.',
};
const now = new Date('2026-12-09T12:34:56.789Z');

function unfold(ics: string): string {
  return ics.replace(/\r\n /g, '');
}

test('ICS consumers receive a complete tentative overnight event with stable identity', () => {
  const ics = createCalendarIcs(event, now);
  const content = unfold(ics);
  assert.ok(content.startsWith('BEGIN:VCALENDAR\r\nVERSION:2.0\r\n'));
  assert.ok(content.endsWith('END:VEVENT\r\nEND:VCALENDAR\r\n'));
  for (const property of [
    'METHOD:PUBLISH',
    `UID:${event.id}@cueflow`,
    'DTSTAMP:20261209T123456Z',
    'DTSTART:20261210T233000Z',
    'DTEND:20261211T010000Z',
    `SUMMARY:${event.title}`,
    'LOCATION:Café Grün\\, Hauptstraße 5\\; Berlin',
    `DESCRIPTION:${event.description}`,
    'STATUS:TENTATIVE',
  ]) assert.ok(content.includes(property + '\r\n'), property);
  assert.equal(ics.replace(/\r\n/g, '').includes('\n'), false);
  assert.equal(ics.replace(/\r\n/g, '').includes('\r'), false);
  assert.doesNotMatch(content, /^(ATTENDEE|ORGANIZER|URL|ATTACH|VALARM)[;:]/m);
  const later = unfold(createCalendarIcs(event, new Date('2026-12-10T00:00:00Z')));
  assert.equal(content.match(/^UID:(.*)$/m)?.[1], later.match(/^UID:(.*)$/m)?.[1]);
});

test('calendar text escapes delimiters and injected properties rather than creating events or attendees', () => {
  const injected = {
    ...event,
    id: 'id\r\nATTENDEE:mailto:injected@example.test',
    title: 'Title\\,;\r\nEND:VEVENT\nBEGIN:VEVENT',
    location: 'Room\rATTENDEE:mailto:injected@example.test\u0000',
    description: 'Keep \\ literal; commas, too\r\nSTATUS:CONFIRMED\nEND:VCALENDAR',
  };
  const content = unfold(createCalendarIcs(injected, now));
  assert.ok(content.includes('UID:id%0D%0AATTENDEE%3Amailto%3Ainjected%40example.test@cueflow\r\n'));
  assert.ok(content.includes('SUMMARY:Title\\\\\\,\\;\\nEND:VEVENT\\nBEGIN:VEVENT\r\n'));
  assert.ok(content.includes('LOCATION:Room\\nATTENDEE:mailto:injected@example.test\r\n'));
  assert.ok(content.includes('DESCRIPTION:Keep \\\\ literal\\; commas\\, too\\nSTATUS:CONFIRMED\\nEND:VCALENDAR\r\n'));
  assert.equal(content.split('\r\n').filter(line => line === 'BEGIN:VEVENT').length, 1);
  assert.equal(content.split('\r\n').filter(line => line === 'END:VEVENT').length, 1);
  assert.doesNotMatch(content, /^ATTENDEE:/m);
  assert.doesNotMatch(content, /^STATUS:CONFIRMED/m);
  assert.equal(content.includes('\u0000'), false);
});

test('UTF-8 folding is lossless and every physical line stays within 75 octets', () => {
  const title = 'ä界🎱'.repeat(60) + ' a'.repeat(40);
  const description = 'ß🎱漢字\\,;\n'.repeat(50);
  const ics = createCalendarIcs({ ...event, title, description }, now);
  const bytes = Buffer.from(ics, 'utf8');
  assert.equal(new TextDecoder('utf-8', { fatal: true }).decode(bytes), ics);
  assert.ok(ics.includes('\r\n '));
  for (const line of ics.split('\r\n')) assert.ok(Buffer.byteLength(line, 'utf8') <= 75, line);
  const content = unfold(ics);
  assert.ok(content.includes(`SUMMARY:${title}\r\n`));
  const expectedDescription = description.replace(/\\/g, '\\\\').replace(/\n/g, '\\n').replace(/;/g, '\\;').replace(/,/g, '\\,');
  assert.ok(content.includes(`DESCRIPTION:${expectedDescription}\r\n`));
  assert.equal(content.includes('\ufffd'), false);
});

test('Google and Outlook compose URLs preserve UTC overnight dates and encode consumer text', () => {
  const input = { ...event, title: 'Billard & Café + 🎱', description: 'Pending\nConfirm first? x=1&token=not-a-real-token', location: 'Room #2, A/B' };
  const google = new URL(googleCalendarUrl(input));
  assert.equal(google.origin + google.pathname, 'https://calendar.google.com/calendar/render');
  assert.equal(google.searchParams.get('action'), 'TEMPLATE');
  assert.equal(google.searchParams.get('text'), input.title);
  assert.equal(google.searchParams.get('dates'), '20261210T233000Z/20261211T010000Z');
  assert.equal(google.searchParams.get('details'), input.description);
  assert.equal(google.searchParams.get('location'), input.location);
  assert.equal(google.searchParams.get('ctz'), 'UTC');
  assert.equal(google.searchParams.has('token'), false);
  assert.equal(google.hash, '');
  const outlook = new URL(outlookCalendarUrl(input));
  assert.equal(outlook.origin + outlook.pathname, 'https://outlook.live.com/calendar/0/deeplink/compose');
  assert.equal(outlook.searchParams.get('rru'), 'addevent');
  assert.equal(outlook.searchParams.get('subject'), input.title);
  assert.equal(outlook.searchParams.get('startdt'), input.start);
  assert.equal(outlook.searchParams.get('enddt'), input.end);
  assert.equal(outlook.searchParams.get('body'), input.description);
  assert.equal(outlook.searchParams.get('location'), input.location);
  assert.equal(outlook.searchParams.has('token'), false);
  assert.equal(outlook.hash, '');
  for (const url of [google, outlook]) assert.equal(url.toString().includes(event.id), false);
});

test('spring and fall DST transitions retain the supplied instants and elapsed duration', () => {
  for (const [start, end, expectedStart, expectedEnd] of [
    ['2026-03-29T01:30:00+01:00', '2026-03-29T03:30:00+02:00', '20260329T003000Z', '20260329T013000Z'],
    ['2026-10-25T02:30:00+02:00', '2026-10-25T02:30:00+01:00', '20261025T003000Z', '20261025T013000Z'],
  ]) {
    const input = { ...event, start, end };
    const ics = unfold(createCalendarIcs(input, now));
    assert.ok(ics.includes(`DTSTART:${expectedStart}\r\n`));
    assert.ok(ics.includes(`DTEND:${expectedEnd}\r\n`));
    assert.equal(new URL(googleCalendarUrl(input)).searchParams.get('dates'), `${expectedStart}/${expectedEnd}`);
    const outlook = new URL(outlookCalendarUrl(input));
    assert.equal(outlook.searchParams.get('startdt'), new Date(start).toISOString());
    assert.equal(outlook.searchParams.get('enddt'), new Date(end).toISOString());
    assert.equal(Date.parse(end) - Date.parse(start), 60 * 60 * 1000);
  }
});

test('calendar controls render opt-in links and an accessible local ICS download in both locales', () => {
  for (const locale of ['de', 'en'] as const) {
    const markup = renderToStaticMarkup(createElement(CalendarActions, { event, locale }));
    assert.match(markup, /role="group"/);
    assert.ok(markup.includes(locale === 'de' ? 'Zum Kalender hinzufügen' : 'Add to calendar'));
    assert.equal((markup.match(/target="_blank"/g) || []).length, 2);
    assert.equal((markup.match(/rel="noopener noreferrer"/g) || []).length, 2);
    assert.match(markup, /<button[^>]*type="button"[^>]*>Apple/);
    assert.match(markup, /ICS/);
    assert.match(markup, /Thunderbird/);
    assert.ok(markup.includes(locale === 'de' ? 'vorläufig' : 'tentative'));
    assert.doesNotMatch(markup, /blob:|<iframe|<script|<link|\/api\//);
  }
});

test('confirmed calendar attachments retain identity and mark the event confirmed', () => {
 const confirmed = unfold(createCalendarIcs({ ...event, status: 'CONFIRMED' }, now));
 assert.match(confirmed, /STATUS:CONFIRMED\r\n/);
 assert.doesNotMatch(confirmed, /STATUS:TENTATIVE/);
 assert.ok(confirmed.includes(`UID:${event.id}@cueflow\r\n`));
});
