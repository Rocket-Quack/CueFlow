import test from 'node:test';
import assert from 'node:assert/strict';
import { DateTime } from 'luxon';
import { bookingSlots, requestedSlot, serviceWindow } from '../lib/booking';
import { defaultConfig } from '../lib/db';
import { validateConfig } from '../lib/validation';
import { pngWithSize } from './helpers/png';
const settings = defaultConfig.settings;
test('overnight service belongs to opening date and permits adjacent bookings', () => {
 const slots = bookingSlots('2026-12-10', 90, settings, DateTime.fromISO('2026-12-10T00:00Z'));
 assert.equal(slots[0].start, '2026-12-10T13:00:00.000Z');
 assert.equal(slots.at(-1)?.end, '2026-12-11T01:00:00.000Z');
 assert.ok(slots.some(s => s.start === '2026-12-10T23:00:00.000Z'));
 assert.throws(() => requestedSlot('2026-12-10', '2026-12-10T23:15:00Z', 90, settings, DateTime.fromISO('2026-12-10T00:00Z')));
});
test('past slots are excluded but yesterday overnight remains bookable after midnight', () => {
 const slots = bookingSlots('2026-12-10', 60, settings, DateTime.fromISO('2026-12-11T00:00:00+01:00'));
 assert.equal(slots[0].start, '2026-12-10T23:00:00.000Z');
 assert.throws(() => bookingSlots('2026-12-09', 60, settings, DateTime.fromISO('2026-12-11T00:00:00+01:00')));
});
test('DST spring skips nonexistent local times, fall retains both offset occurrences', () => {
 const s = { ...settings, openingHours: settings.openingHours.map(h => ({ ...h, open: '00:00', close: '06:00' })) };
 const spring = bookingSlots('2026-03-29', 60, s, DateTime.fromISO('2026-03-28T00:00Z'));
 const fall = bookingSlots('2026-10-25', 60, s, DateTime.fromISO('2026-10-24T00:00Z'));
 assert.equal(spring.length, 9); assert.equal(fall.length, 13);
 for (const slot of [...spring, ...fall]) assert.equal(Date.parse(slot.end) - Date.parse(slot.start), 60 * 60000);
 assert.equal(spring.filter(x => DateTime.fromISO(x.start).setZone(s.timezone).hour === 2).length, 0);
 assert.equal(fall.filter(x => DateTime.fromISO(x.start).setZone(s.timezone).hour === 2).length, 4);
 assert.equal(new Set(fall.map(x => x.start)).size, fall.length);
});
test('closed days, invalid dates, unsupported durations and booking horizon', () => {
 assert.equal(serviceWindow('2026-12-10', { ...settings, openingHours: settings.openingHours.map(h => ({ ...h, closed: true })) }), null);
 assert.throws(() => serviceWindow('2026-02-30', settings));
 assert.throws(() => bookingSlots('2026-12-10', 17, settings, DateTime.fromISO('2026-12-10')));
 assert.throws(() => bookingSlots('2027-12-10', 60, settings, DateTime.fromISO('2026-12-10')));
 assert.throws(() => requestedSlot('2026-12-10', '2026-12-10T15:00:00', 60, settings));
});
test('configuration rejects duplicate weekdays, bad timezone and malformed geometry', () => {
 assert.deepEqual(validateConfig(defaultConfig), defaultConfig);
 assert.throws(() => validateConfig({ ...defaultConfig, settings: { ...settings, timezone: 'Nowhere/Missing' } }));
 assert.throws(() => validateConfig({ ...defaultConfig, tables: [{ ...defaultConfig.tables[0], width: -1 }] }));
 assert.throws(() => validateConfig({ ...defaultConfig, settings: { ...settings, openingHours: settings.openingHours.map(h => ({ ...h, day: 0 })) } }));
});

test('legacy configurations remain valid without a venue slogan', () => {
 const legacySettings = { ...settings };
 delete legacySettings.venueSlogan;
 const result = validateConfig({ ...defaultConfig, settings: legacySettings });
 assert.deepEqual(result.settings, legacySettings);
 assert.equal(Object.hasOwn(result.settings, 'venueSlogan'), false);
});

test('venue slogans are trimmed, retained across other settings changes and can be cleared', () => {
 const saved = validateConfig({ ...defaultConfig, settings: { ...settings, venueSlogan: '  Play together.  ' } });
 assert.equal(saved.settings.venueSlogan, 'Play together.');
 for (const venueSlogan of ['<3 Billiards & friends > everything', '<b>Play</b>']) {
  assert.equal(validateConfig({ ...defaultConfig, settings: { ...settings, venueSlogan } }).settings.venueSlogan, venueSlogan);
 }
 const changed = validateConfig({ ...saved, settings: { ...saved.settings, venueName: 'Another venue' } });
 assert.equal(changed.settings.venueSlogan, 'Play together.');
 for (const venueSlogan of ['', '   ']) {
  const cleared = validateConfig({ ...saved, settings: { ...saved.settings, venueSlogan } });
  assert.equal(cleared.settings.venueSlogan, '');
 }
});

test('venue slogans accept 200 characters and reject 201 without changing the venue name limit', () => {
 const venueSlogan = 'x'.repeat(200);
 assert.equal(validateConfig({ ...defaultConfig, settings: { ...settings, venueSlogan } }).settings.venueSlogan, venueSlogan);
 assert.throws(() => validateConfig({ ...defaultConfig, settings: { ...settings, venueSlogan: 'x'.repeat(201) } }), /Venue slogan/);
 assert.equal(validateConfig({ ...defaultConfig, settings: { ...settings, venueName: 'x'.repeat(100) } }).settings.venueName, 'x'.repeat(100));
 assert.throws(() => validateConfig({ ...defaultConfig, settings: { ...settings, venueName: 'x'.repeat(101) } }), /Venue name/);
});

test('venue slogans reject control characters and nonstring values', () => {
 for (const venueSlogan of ['bad\u0000text', 'bad\ntext', 'bad\ttext', 'bad\u007ftext', 'bad\u0085text', null, 123, false, {}, []]) {
  assert.throws(() => validateConfig({ ...defaultConfig, settings: { ...settings, venueSlogan } }), /Venue slogan/);
 }
});

test('confirmation holds accept only integer minutes from 15 through 30', () => {
 assert.equal(settings.holdMinutes, 15);
 for (const holdMinutes of [15, 20, 30]) {
  assert.equal(validateConfig({ ...defaultConfig, settings: { ...settings, holdMinutes } }).settings.holdMinutes, holdMinutes);
 }
 for (const holdMinutes of [5, 14, 31, 60, 15.5, '15', null, undefined, NaN, Infinity]) {
  assert.throws(() => validateConfig({ ...defaultConfig, settings: { ...settings, holdMinutes } }), /integer.*15.*30/);
 }
});

test('legal Markdown preserves formatting and enforces document limits', () => {
 const privacyMarkdown = '## Datenschutz\r\n\r\n> Hinweis\r\n\r\n- **Kontakt**: <mail@example.com>';
 const legal = validateConfig({ ...defaultConfig, legal: { privacyMarkdown, imprintMarkdown: '[Kontakt](mailto:team@example.com)', unknown: 'discard' } }).legal;
 assert.deepEqual(legal, { privacyMarkdown: privacyMarkdown.replace(/\r\n/g, '\n'), imprintMarkdown: '[Kontakt](mailto:team@example.com)' });
 assert.throws(() => validateConfig({ ...defaultConfig, legal: { privacyMarkdown: 'x'.repeat(24001) } }));
 assert.throws(() => validateConfig({ ...defaultConfig, legal: { imprintMarkdown: 'bad\u0000text' } }));
});

test('logo accepts PNG data and rejects other content and oversized dimensions', () => {
 const logo = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a0GQAAAAASUVORK5CYII=';
 assert.equal(validateConfig({ ...defaultConfig, logo }).logo, logo);
 assert.equal(validateConfig({ ...defaultConfig, logo: '' }).logo, '');
 assert.throws(() => validateConfig({ ...defaultConfig, logo: 'data:image/svg+xml;base64,PHN2Zz4=' }));
 assert.throws(() => validateConfig({ ...defaultConfig, logo: 'data:image/png;base64,aGVsbG8=' }));
 const large = Buffer.from(logo.slice(22), 'base64'); large.writeUInt32BE(2049, 16);
 assert.throws(() => validateConfig({ ...defaultConfig, logo: 'data:image/png;base64,' + large.toString('base64') }));
});

test('saved PNG logos accept 512 KiB exactly and reject a single byte more', () => {
 for (const size of [128 * 1024 + 1, 512 * 1024]) {
  const logo = pngWithSize(size);
  assert.equal(validateConfig({ ...defaultConfig, logo }).logo, logo);
 }
 assert.throws(() => validateConfig({ ...defaultConfig, logo: pngWithSize(512 * 1024 + 1) }), /512 KiB|Invalid PNG/);
});
