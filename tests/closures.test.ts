import test from 'node:test';
import assert from 'node:assert/strict';
import { DateTime } from 'luxon';
import { bookingSlots, closureForDate, requestedSlot, serviceWindow } from '../lib/booking';
import { defaultConfig, pool } from '../lib/db';
import { validateConfig } from '../lib/validation';
import { signSession } from '../lib/auth';
import { PUT } from '../app/api/admin/config/route';
import type { Closure, PublicConfig, Reservation } from '../lib/types';

const closure: Closure = { id: 'holiday', startDate: '2026-12-24', endDate: '2026-12-26', note: 'Happy holidays' };
const settings = { ...defaultConfig.settings, closures: [closure] };
const now = DateTime.fromISO('2026-12-20T00:00Z');
const configWith = (closures: unknown) => ({ ...defaultConfig, settings: { ...defaultConfig.settings, closures } });

test('inclusive holiday ranges close every date and retain their public note', () => {
  for (const date of ['2026-12-24', '2026-12-25', '2026-12-26']) {
    assert.deepEqual(closureForDate(date, settings), closure);
    assert.equal(serviceWindow(date, settings), null);
    assert.deepEqual(bookingSlots(date, 60, settings, now), []);
    assert.throws(() => requestedSlot(date, `${date}T15:00:00+01:00`, 60, settings, now));
  }
  assert.equal(closureForDate('2026-12-23', settings), undefined);
  assert.equal(closureForDate('2026-12-27', settings), undefined);
  assert.ok(serviceWindow('2026-12-27', settings));
});

test('the preceding overnight service stops at local midnight without blocking adjacent bookings', () => {
  const window = serviceWindow('2026-12-23', settings)!;
  assert.equal(window.close.toISO(), '2026-12-24T00:00:00.000+01:00');
  const slots = bookingSlots('2026-12-23', 60, settings, now);
  assert.equal(slots.at(-1)?.end, '2026-12-23T23:00:00.000Z');
  assert.ok(requestedSlot('2026-12-23', '2026-12-23T23:00:00+01:00', 60, settings, now));
  for (const start of ['2026-12-23T23:30:00+01:00', '2026-12-24T00:00:00+01:00']) {
    assert.throws(() => requestedSlot('2026-12-23', start, 60, settings, now));
  }
});

test('single closures crop 24-hour service and respect DST civil-day boundaries', () => {
  for (const date of ['2026-03-29', '2026-10-25']) {
    const closed: Closure = { ...closure, startDate: date, endDate: date };
    const s = { ...settings, closures: [closed], openingHours: settings.openingHours.map(h => ({ ...h, open: '14:00', close: '14:00' })) };
    const previousDate = DateTime.fromISO(date).minus({ days: 1 }).toISODate()!;
    assert.equal(serviceWindow(previousDate, s)!.close.toMillis(), DateTime.fromISO(date, { zone: s.timezone }).startOf('day').toMillis());
    assert.deepEqual(bookingSlots(date, 60, s, DateTime.fromISO(date).minus({ days: 1 })), []);
    assert.ok(serviceWindow(DateTime.fromISO(date).plus({ days: 1 }).toISODate()!, s));
  }
});

test('legacy and empty closure configurations preserve existing overnight slots', () => {
  assert.equal(closureForDate('2026-12-24', defaultConfig.settings), undefined);
  assert.deepEqual(validateConfig(defaultConfig), defaultConfig);
  const legacy = bookingSlots('2026-12-24', 60, defaultConfig.settings, now);
  assert.deepEqual(bookingSlots('2026-12-24', 60, { ...settings, closures: [] }, now), legacy);
  assert.equal(legacy.at(-1)?.end, '2026-12-25T01:00:00.000Z');
});

test('closure schema validates dates, order, count, IDs and optional plain-text public notes', () => {
  assert.deepEqual(validateConfig(configWith([closure])).settings.closures, [closure]);
  const { note: _note, ...withoutNote } = closure;
  assert.equal(validateConfig(configWith([withoutNote])).settings.closures?.[0].note, '');
  assert.equal(validateConfig(configWith([{ ...closure, note: '  Public  ' }])).settings.closures?.[0].note, 'Public');
  assert.equal(validateConfig(configWith([{ ...closure, startDate: '2028-02-29', endDate: '2028-02-29' }])).settings.closures?.length, 1);
  for (const patch of [
    { startDate: '2026-02-29' }, { endDate: '2026-02-30' }, { startDate: '2026-2-03' },
    { startDate: '2026-12-24T00:00' }, { startDate: '2026-12-27' }, { id: '' }, { id: 'has spaces' },
    { note: 'x'.repeat(201) }, { note: '<b>HTML</b>' }, { note: 'bad\u0000text' }, { note: 'bad\ntext' }, { note: null },
  ]) assert.throws(() => validateConfig(configWith([{ ...closure, ...patch }])));
  assert.throws(() => validateConfig(configWith([closure, closure])));
  assert.throws(() => validateConfig(configWith(null)));
  assert.equal(validateConfig(configWith(Array.from({ length: 100 }, (_, i) => ({ ...closure, id: `c-${i}` })))).settings.closures?.length, 100);
  assert.throws(() => validateConfig(configWith(Array.from({ length: 101 }, (_, i) => ({ ...closure, id: `c-${i}` })))));
});

process.env.SESSION_SECRET = 'closure-test-secret-with-more-than-thirty-two-characters';
process.env.APP_URL = 'https://cueflow.test';
process.env.DATABASE_URL ??= 'postgresql://unused:unused@localhost/unused';
const context = { params: Promise.resolve({}) };
function request(body: unknown) {
  return new Request('https://cueflow.test/api/admin/config', { method: 'PUT', headers: { origin: 'https://cueflow.test', 'content-type': 'application/json', cookie: `cueflow_session=${signSession('admin')}` }, body: JSON.stringify(body) });
}

test('configuration warns about pending and confirmed overnight conflicts; acknowledgement saves without cancellations', async t => {
  let saved: PublicConfig | undefined;
  const statements: string[] = [];
  let overlapParameters: unknown[] | undefined;
  const reservations: Reservation[] = ['pending', 'confirmed'].map((status, i) => ({ id: `reservation-${i}`, tableId: `table-${i + 1}`, firstName: 'Existing', lastName: 'Guest', email: '', phone: '', start: '2026-12-23T22:30:00.000Z', end: '2026-12-24T00:00:00.000Z', status: status as Reservation['status'], locale: 'en' }));
  const client = {
    query: async (sql: string, values?: unknown[]) => {
      statements.push(sql);
      if (sql.startsWith('SELECT config')) return { rows: [{ config: defaultConfig }] };
      if (sql.includes('FROM unnest')) { overlapParameters = values; return { rows: reservations }; }
      if (sql.startsWith('UPDATE venue_config')) saved = JSON.parse(values?.[0] as string);
      return { rows: [], rowCount: 0 };
    },
    release() {},
  };
  t.mock.method(pool(), 'connect', async () => client);
  const next = configWith([closure]);
  const response = await PUT(request(next), context);
  assert.equal(response.status, 409);
  assert.deepEqual((await response.json()).closureConflicts, reservations);
  assert.equal(saved, undefined);
  assert.deepEqual(overlapParameters, [['2026-12-23T23:00:00.000Z'], ['2026-12-26T23:00:00.000Z']]);
  assert.ok(statements.some(sql => sql.includes('WHERE active AND ends_at > now() AND EXISTS')));
  assert.ok(statements.indexOf('SELECT pg_advisory_xact_lock(80421861)') < statements.findIndex(sql => sql.includes('FROM unnest')));
  const ack = await PUT(request({ ...next, acknowledgeClosures: true }), context);
  assert.equal(ack.status, 200);
  assert.deepEqual(saved!.settings.closures, [closure]);
  assert.equal('acknowledgeClosures' in saved!, false);
  assert.equal(statements.filter(sql => sql.includes('FROM unnest')).length, 1);
  assert.equal(statements.some(sql => /UPDATE reservations/.test(sql) && !sql.includes('expires_at IS NULL')), false);
  assert.equal(statements.some(sql => /DELETE FROM reservations/.test(sql) && !sql.includes('ends_at <= clock_timestamp()')), false);
});

test('configuration only warns for newly covered instants, including timezone changes', async t => {
  let previous: PublicConfig = { ...defaultConfig, settings };
  let overlapParameters: unknown[] | undefined;
  let checks = 0;
  let blockTable = false;
  const client = {
    query: async (sql: string, values?: unknown[]) => {
      if (sql.startsWith('SELECT config')) return { rows: [{ config: previous }] };
      if (sql.startsWith('SELECT id FROM reservations')) return { rows: [], rowCount: blockTable ? 1 : 0 };
      if (sql.includes('FROM unnest')) { checks++; overlapParameters = values; return { rows: [] }; }
      return { rows: [], rowCount: 0 };
    },
    release() {},
  };
  t.mock.method(pool(), 'connect', async () => client);
  assert.equal((await PUT(request({ ...previous, settings: { ...settings, venueName: 'New name' } }), context)).status, 200);
  assert.equal(checks, 0);
  const equivalent = [{ ...closure, id: 'new-id', note: 'Changed public note' }, { ...closure, id: 'overlapping-duplicate', startDate: '2026-12-25' }];
  assert.equal((await PUT(request(configWith(equivalent)), context)).status, 200);
  assert.equal(checks, 0);
  assert.equal((await PUT(request(configWith([{ ...closure, endDate: '2026-12-27' }])), context)).status, 200);
  assert.deepEqual(overlapParameters, [['2026-12-26T23:00:00.000Z'], ['2026-12-27T23:00:00.000Z']]);
  assert.equal((await PUT(request({ ...previous, settings: { ...settings, timezone: 'UTC' } }), context)).status, 200);
  assert.deepEqual(overlapParameters, [['2026-12-26T23:00:00.000Z'], ['2026-12-27T00:00:00.000Z']]);
  previous = { ...defaultConfig, settings: { ...defaultConfig.settings, closures: [{ ...closure, startDate: '2026-03-29', endDate: '2026-03-29' }] } };
  assert.equal((await PUT(request(configWith([{ ...closure, startDate: '2026-03-28', endDate: '2026-03-30' }])), context)).status, 200);
  assert.deepEqual(overlapParameters, [['2026-03-27T23:00:00.000Z', '2026-03-29T22:00:00.000Z'], ['2026-03-28T23:00:00.000Z', '2026-03-30T22:00:00.000Z']]);
  blockTable = true;
  const rejected = await PUT(request({ ...defaultConfig, acknowledgeClosures: true }), context);
  assert.equal(rejected.status, 409);
  assert.match((await rejected.json()).error, /table.*removed or deactivated/);
});
