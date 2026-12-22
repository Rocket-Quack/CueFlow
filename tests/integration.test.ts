import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { Pool } from 'pg';
import { DateTime } from 'luxon';
import { createServer } from 'node:net';
import type { Socket } from 'node:net';
import { defaultConfig, getConfig, initializeDatabase, pool, rateLimit, retainData, transaction } from '../lib/db';
import { availability, confirmReservation, createReservation, updateReservation } from '../lib/reservations';
import { signSession } from '../lib/auth';
import { CONFIRMATION_COOKIE, signConfirmation } from '../lib/confirmation';
import { GET as confirmLink } from '../app/api/confirm/route';
import { GET as receipt } from '../app/api/confirmation/route';
import { GET as list, POST as createManual } from '../app/api/admin/reservations/route';
import { PATCH, DELETE } from '../app/api/admin/reservations/[id]/route';
import { PUT as configure } from '../app/api/admin/config/route';
import { POST as sendSmtpTest } from '../app/api/admin/smtp/test/route';
import { getSmtpConfig, saveSmtpConfig } from '../lib/smtp';
import { GET as publicConfig } from '../app/api/config/route';
import { pngWithSize } from './helpers/png';

// A fresh isolated schema is created and dropped; never touches application tables.
test('real PostgreSQL booking, confirmation and API permissions', { skip: !process.env.TEST_DATABASE_URL }, async t => {
 const base = new Pool({ connectionString: process.env.TEST_DATABASE_URL });
 const schema = 'cueflow_test_' + randomBytes(8).toString('hex');
 await base.query(`CREATE SCHEMA ${schema}`);
 const url = new URL(process.env.TEST_DATABASE_URL!); url.searchParams.set('options', `-c search_path=${schema},public`);
 process.env.DATABASE_URL = url.toString();
 process.env.SESSION_SECRET = 'integration-secret-with-at-least-thirty-two-characters';
 process.env.APP_URL = 'http://localhost:3000';
 const context = (id = '') => ({ params: Promise.resolve({ id }) });
 const request = (method: string, role?: 'admin' | 'cashier', body?: unknown) => new Request('http://localhost:3000/api/admin/reservations', { method, headers: { origin: 'http://localhost:3000', 'content-type': 'application/json', ...(role ? { cookie: 'cueflow_session=' + signSession(role) } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) });
 const date = DateTime.now().setZone(defaultConfig.settings.timezone).plus({ days: 2 }).toISODate()!;
 const start = DateTime.fromISO(date + 'T15:00', { zone: defaultConfig.settings.timezone }).toUTC().toISO()!;
 const end = DateTime.fromISO(start).plus({ minutes: 60 }).toUTC().toISO()!;
 async function seed(tableId = 'table-1', expires = 15) {
  const id = randomUUID(), token = randomBytes(32).toString('base64url'), hash = createHash('sha256').update(token).digest('hex');
  await transaction(async client => { await client.query(`INSERT INTO reservations(id,table_id,first_name,last_name,email,phone,starts_at,ends_at,status,active,locale,token_hash,expires_at) VALUES($1,$2,'Test','Guest','guest@example.com','12345678',$3,$4,'pending',true,'en',$5,now()+$6*interval '1 minute')`, [id, tableId, start, end, hash, expires]); });
  return { id, token };
 }
 try {
  await initializeDatabase(); await initializeDatabase();
  await t.test('legacy hold configuration is bounded on every read without changing saved data', async () => {
   for (const [saved, expected] of [[5, 15], [60, 30], [20, 20], [15.5, 15], ['30', 15], [null, 15], [{}, 15]] as const) {
    const config = { ...defaultConfig, settings: { ...defaultConfig.settings, holdMinutes: saved } };
    await pool().query('UPDATE venue_config SET config=$1 WHERE id=1', [JSON.stringify(config)]);
    assert.equal((await getConfig()).settings.holdMinutes, expected);
    await transaction(async client => { assert.equal((await getConfig(client)).settings.holdMinutes, expected); });
    assert.deepEqual((await pool().query('SELECT config FROM venue_config WHERE id=1')).rows[0].config.settings.holdMinutes, saved);
   }
   const { holdMinutes: omitted, ...settingsWithoutHold } = defaultConfig.settings;
   void omitted;
   await pool().query('UPDATE venue_config SET config=$1 WHERE id=1', [JSON.stringify({ ...defaultConfig, settings: settingsWithoutHold })]);
   assert.equal((await getConfig()).settings.holdMinutes, 15);
   await pool().query('UPDATE venue_config SET config=$1 WHERE id=1', [JSON.stringify(defaultConfig)]);
  });
  await t.test('database exclusion constraint rejects concurrent overlaps and permits adjacency', async () => {
   const results = await Promise.allSettled([seed(), seed()]);
   assert.equal(results.filter(r => r.status === 'fulfilled').length, 1);
   const rejected = results.find(r => r.status === 'rejected'); assert.ok(rejected && rejected.status === 'rejected'); assert.equal(rejected.reason.code, '23P01');
   const slots = await availability(date, 60); assert.ok(!slots.slots.find(s => Date.parse(s.start) === Date.parse(start))?.tableIds.includes('table-1'));
   await pool().query('DELETE FROM reservations');
   await seed();
   await pool().query(`INSERT INTO reservations(id,table_id,first_name,last_name,email,phone,starts_at,ends_at,status,active,locale) VALUES($1,'table-1','Adjacent','Guest','guest@example.com','12345678',$2,$3,'confirmed',true,'en')`, [randomUUID(), end, DateTime.fromISO(end).plus({ minutes: 60 }).toISO()]);
   await pool().query('DELETE FROM reservations');
  });
  await t.test('expired holds release availability, tokens are one-time and bounded', async () => {
   const expired = await seed();
   assert.ok(!(await availability(date, 60)).slots.find(s => Date.parse(s.start) === Date.parse(start))?.tableIds.includes('table-1'));
   await pool().query("UPDATE reservations SET expires_at=clock_timestamp()-interval '1 millisecond' WHERE id=$1", [expired.id]);
   assert.ok((await availability(date, 60)).slots.find(s => Date.parse(s.start) === Date.parse(start))?.tableIds.includes('table-1'));
   assert.equal(await confirmReservation(expired.token), false);
   const active = await seed('table-1');
   assert.deepEqual(await confirmReservation(active.token), { id: active.id, tableId: 'table-1', firstName: 'Test', lastName: 'Guest', email: 'guest@example.com', phone: '12345678', start, end, status: 'confirmed', locale: 'en' });
   assert.equal(await confirmReservation(active.token), false);
   const row = await pool().query('SELECT status,token_hash FROM reservations WHERE id=$1', [active.id]); assert.equal(row.rows[0].status, 'confirmed'); assert.equal(row.rows[0].token_hash, null);
   await pool().query('DELETE FROM reservations');
  });
  await t.test('expired holds permit table reassignment without a retention job or confirmation request', async () => {
   const expired = await seed('table-1', -1), moving = await seed('table-2');
   const result = await updateReservation(moving.id, { start, duration: 60, tableId: 'table-1' });
   assert.equal(result.reservation.tableId, 'table-1');
   assert.equal(result.reservation.status, 'confirmed');
   assert.equal(await confirmReservation(expired.token), false);
   await pool().query('DELETE FROM reservations');
  });
  await t.test('a pending link cannot confirm once the reservation has started', async () => {
   const started = await seed();
   await pool().query("UPDATE reservations SET starts_at=clock_timestamp()-interval '1 minute', ends_at=clock_timestamp()+interval '1 hour' WHERE id=$1", [started.id]);
   assert.equal(await confirmReservation(started.token), false);
   const row = (await pool().query('SELECT active,status,token_hash FROM reservations WHERE id=$1', [started.id])).rows[0];
   assert.equal(row.active, false); assert.equal(row.status, 'cancelled'); assert.equal(row.token_hash, null);
   await pool().query('DELETE FROM reservations');
  });
  await t.test('administrators and cashiers create confirmed name-only reservations without SMTP', async () => {
   const host = process.env.SMTP_HOST; delete process.env.SMTP_HOST;
   const body = { date, start, duration: 60, tableId: 'table-1', firstName: '  Manual  ', lastName: ' Guest ', locale: 'de' };
   try {
    assert.equal((await createManual(request('POST', undefined, body), context())).status, 401);
    const foreign = request('POST', 'admin', body); foreign.headers.set('origin', 'https://other.example');
    assert.equal((await createManual(foreign, context())).status, 403);
    for (const [role, tableId] of [['admin', 'table-1'], ['cashier', 'table-2']] as const) {
     const payload = role === 'admin' ? { ...body, email: 'ignored@example.com', phone: 'ignored', status: 'pending', token_hash: 'ignored', expires_at: start } : body;
     const response = await createManual(request('POST', role, { ...payload, tableId }), context());
     assert.equal(response.status, 201);
     const { reservation } = await response.json();
     assert.equal(reservation.firstName, 'Manual'); assert.equal(reservation.lastName, 'Guest');
     assert.equal(reservation.status, 'confirmed'); assert.equal(reservation.tableId, tableId);
     assert.equal(reservation.email, ''); assert.equal(reservation.phone, ''); assert.equal(reservation.locale, 'de');
     const stored = (await pool().query('SELECT active,status,email,phone,token_hash,expires_at,first_name,last_name FROM reservations WHERE id=$1', [reservation.id])).rows[0];
     assert.deepEqual(stored, { active: true, status: 'confirmed', email: '', phone: '', token_hash: null, expires_at: null, first_name: 'Manual', last_name: 'Guest' });
     assert.equal((await PATCH(request('PATCH', 'cashier', { status: 'cancelled' }), context(reservation.id))).status, 403);
     assert.equal((await DELETE(request('DELETE', 'cashier'), context(reservation.id))).status, 403);
    }
    assert.equal((await createManual(request('POST', 'cashier', body), context())).status, 409);
    assert.equal((await createManual(request('POST', 'admin', { ...body, firstName: 'x'.repeat(81) }), context())).status, 400);
    assert.equal((await createManual(request('POST', 'admin', { ...body, lastName: '' }), context())).status, 400);
    assert.equal((await createManual(request('POST', 'admin', { ...body, tableId: undefined }), context())).status, 400);
    const config = { ...defaultConfig, tables: defaultConfig.tables.map(table => ({ ...table, active: table.id !== 'table-3' })) };
    await pool().query('UPDATE venue_config SET config=$1 WHERE id=1', [JSON.stringify(config)]);
    assert.equal((await createManual(request('POST', 'admin', { ...body, tableId: 'table-3' }), context())).status, 409);
    const closed = { ...defaultConfig, settings: { ...defaultConfig.settings, closures: [{ id: 'closed-test', startDate: date, endDate: date, note: 'Private event' }] } };
    await pool().query('UPDATE venue_config SET config=$1 WHERE id=1', [JSON.stringify(closed)]);
    assert.deepEqual((await availability(date, 60)).slots, []);
    assert.equal((await createManual(request('POST', 'cashier', { ...body, tableId: 'table-3' }), context())).status, 400);
    assert.equal((await pool().query('SELECT count(*)::int AS count FROM reservations')).rows[0].count, 2);
   } finally {
    if (host !== undefined) process.env.SMTP_HOST = host;
    await pool().query('DELETE FROM reservations');
    await pool().query('UPDATE venue_config SET config=$1 WHERE id=1', [JSON.stringify(defaultConfig)]);
   }
  });
  await t.test('cashier read access, administrator move cancel delete and configuration protection', async () => {
   const item = await seed();
   const guest = await list(new Request('http://localhost:3000/api/admin/reservations?date=' + date), context()); assert.equal(guest.status, 401);
   const reader = new Request('http://localhost:3000/api/admin/reservations?date=' + date, { headers: { cookie: 'cueflow_session=' + signSession('cashier') } }); assert.equal((await list(reader, context())).status, 200);
   assert.equal((await PATCH(request('PATCH', 'cashier', { status: 'cancelled' }), context(item.id))).status, 403);
   assert.equal((await configure(request('PUT', 'admin', { ...defaultConfig, tables: defaultConfig.tables.map(table => ({ ...table, active: false })) }), context())).status, 409);
   const logo = pngWithSize(512 * 1024);
   const branding = { ...defaultConfig, settings: { ...defaultConfig.settings, venueName: 'Pool & Friends <Lounge>' }, logo, room: { width: 1000, height: 700 }, legal: { privacyMarkdown: 'ä'.repeat(24000), imprintMarkdown: 'ö'.repeat(24000) } };
   assert.equal((await configure(request('PUT', 'cashier', branding), context())).status, 403);
   assert.equal((await configure(request('PUT', 'admin', branding), context())).status, 200);
   const stored = await pool().query('SELECT config FROM venue_config WHERE id=1');
   assert.equal(stored.rows[0].config.logo, logo);
   assert.equal(stored.rows[0].config.legal.privacyMarkdown, branding.legal.privacyMarkdown);
   const published = await publicConfig(new Request('http://localhost:3000/api/config'), context());
   assert.equal(published.status, 200);
   assert.equal(published.headers.get('cache-control'), 'no-store');
   assert.deepEqual(await published.json(), branding);
   assert.equal((await configure(request('PUT', 'admin', { ...branding, logo: '' }), context())).status, 200);
   const resetLogo = await publicConfig(new Request('http://localhost:3000/api/config'), context());
   assert.equal((await resetLogo.json()).logo, '');
   const occupied = await seed('table-2');
   const conflict = await PATCH(request('PATCH', 'admin', { start, duration: 60, tableId: 'table-2' }), context(item.id)); assert.equal(conflict.status, 409);
   const moved = await PATCH(request('PATCH', 'admin', { start, duration: 60, tableId: 'table-3' }), context(item.id)); assert.equal(moved.status, 200); assert.equal((await moved.json()).reservation.status, 'confirmed');
   assert.equal((await PATCH(request('PATCH', 'admin', { status: 'cancelled' }), context(item.id))).status, 200);
   assert.equal((await DELETE(request('DELETE', 'cashier'), context(item.id))).status, 403);
   assert.equal((await DELETE(request('DELETE', 'admin'), context(item.id))).status, 200);
   await updateReservation(occupied.id, { status: 'cancelled' });
   await pool().query('DELETE FROM reservations');
   await pool().query('UPDATE venue_config SET config=$1 WHERE id=1', [JSON.stringify(defaultConfig)]);
  });
  await t.test('retention deletes ended bookings in every status but preserves ongoing and future bookings', async () => {
   const ended: string[] = [];
   for (const status of ['pending', 'confirmed', 'cancelled']) {
    const id = randomUUID(); ended.push(id);
    await pool().query(`INSERT INTO reservations(id,table_id,first_name,last_name,email,phone,starts_at,ends_at,status,active,locale) VALUES($1,$2,'Past','Guest','past@example.com','',now()-interval '2 hours',now()-interval '1 hour',$3,$4,'de')`, [id, 'past-' + status, status, status !== 'cancelled']);
   }
   const ongoing = randomUUID();
   await pool().query(`INSERT INTO reservations(id,table_id,first_name,last_name,email,phone,starts_at,ends_at,status,active,locale) VALUES($1,'ongoing','Current','Guest','current@example.com','',now()-interval '1 hour',now()+interval '1 hour','confirmed',true,'de')`, [ongoing]);
   const future = await seed();
   await retainData();
   const rows = await pool().query('SELECT id FROM reservations');
   assert.deepEqual(rows.rows.map(row => row.id).sort(), [ongoing, future.id].sort());
   assert.equal((await pool().query('SELECT id FROM reservations WHERE id = ANY($1::uuid[])', [ended])).rowCount, 0);
   await pool().query('DELETE FROM reservations');
  });
  await t.test('rate limits persist in PostgreSQL', async () => {
   await rateLimit('integration-test', 1, 60); await assert.rejects(rateLimit('integration-test', 1, 60), /Too many requests/);
  });
  await t.test('SMTP configuration failure cancels hold and invalidates token', async () => {
   const host = process.env.SMTP_HOST; delete process.env.SMTP_HOST;
   try { await assert.rejects(createReservation({ date, start, duration: 60, tableId: 'table-1', firstName: 'Test', lastName: 'Guest', email: 'guest@example.com', phone: '12345678', locale: 'en' }), /SMTP_HOST/); }
   finally { if (host) process.env.SMTP_HOST = host; }
   const rows = await pool().query('SELECT active,token_hash,status FROM reservations'); assert.equal(rows.rows.length, 1); assert.equal(rows.rows[0].active, false); assert.equal(rows.rows[0].token_hash, null);
   await pool().query('DELETE FROM reservations');
  });
  await t.test('a hold deadline is capped at reservation start even when email delivery fails', async () => {
   const now = DateTime.now().setZone(defaultConfig.settings.timezone);
   const opening = now.toFormat('HH:00');
   const settings = { ...defaultConfig.settings, holdMinutes: 30, slotInterval: 5, durations: [15], openingHours: defaultConfig.settings.openingHours.map(h => ({ ...h, open: opening, close: opening })) };
   await pool().query('UPDATE venue_config SET config=$1 WHERE id=1', [JSON.stringify({ ...defaultConfig, settings })]);
   const soon = now.startOf('hour').plus({ minutes: (Math.floor(now.minute / 5) + 2) * 5 });
   const host = process.env.SMTP_HOST; delete process.env.SMTP_HOST;
   try {
    await assert.rejects(createReservation({ date: now.toISODate(), start: soon.toUTC().toISO(), duration: 15, tableId: 'table-1', firstName: 'Soon', lastName: 'Guest', email: 'guest@example.com', locale: 'en' }), /SMTP_HOST/);
    const row = (await pool().query('SELECT starts_at,expires_at FROM reservations')).rows[0];
    assert.equal(row.expires_at.toISOString(), row.starts_at.toISOString());
   } finally {
    if (host) process.env.SMTP_HOST = host;
    await pool().query('DELETE FROM reservations');
    await pool().query('UPDATE venue_config SET config=$1 WHERE id=1', [JSON.stringify(defaultConfig)]);
   }
  });
  await t.test('confirmed email carries an optional confirmed ICS and failed delivery preserves the link', async () => {
   await pool().query('DELETE FROM reservations');
   const item = await seed();
   const brandedConfig = { ...await getConfig(), settings: { ...defaultConfig.settings, venueName: 'Green Room & Friends', venueSlogan: 'Play <together> & enjoy' } };
   await pool().query('UPDATE venue_config SET config=$1 WHERE id=1', [JSON.stringify(brandedConfig)]);
   const keys = ['SMTP_HOST', 'SMTP_PORT', 'SMTP_SECURE', 'SMTP_USER', 'SMTP_PASSWORD', 'SMTP_FROM'] as const;
   const previous = Object.fromEntries(keys.map(key => [key, process.env[key]]));
   const sockets = new Set<Socket>(); let message = '';
   function assertDeliveredBranding(locale: 'de' | 'en') {
    const parts = new Map<string, string>();
    for (const match of message.matchAll(/Content-Type: text\/(plain|html)\b([\s\S]*?)\r\n\r\n([\s\S]*?)(?=\r\n--)/g)) {
     const [, type, headers, body] = match;
     const decoded = /Content-Transfer-Encoding: base64/i.test(headers)
      ? Buffer.from(body.replace(/\s/g, ''), 'base64').toString('utf8')
      : /Content-Transfer-Encoding: quoted-printable/i.test(headers)
       ? Buffer.from(body.replace(/=\r\n/g, '').replace(/=([0-9A-F]{2})/gi, (_, hex: string) => String.fromCharCode(parseInt(hex, 16))), 'binary').toString('utf8')
       : body;
     parts.set(type, decoded);
    }
    const html = parts.get('html'), text = parts.get('plain');
    assert.ok(html, 'The delivered MIME contains HTML.');
    assert.ok(text, 'The delivered MIME contains plaintext.');
    assert.ok(html.includes('>Green Room &amp; Friends</p><p'));
    assert.ok(html.includes('>Play &lt;together&gt; &amp; enjoy</p></td></tr>'));
    assert.ok(text.startsWith('Green Room & Friends\r\n\r\nPlay <together> & enjoy'));
    const privacyUrl = `${new URL(process.env.APP_URL!).origin}/#datenschutz`;
    const privacyLabel = locale === 'de' ? 'Datenschutz' : 'Privacy';
    const repositoryLabel = locale === 'de' ? 'CueFlow auf GitHub' : 'CueFlow on GitHub';
    assert.ok(html.includes(`href="${privacyUrl}"`));
    assert.ok(html.includes(`>${privacyLabel}</a>`));
    assert.ok(html.includes('href="https://github.com/Rocket-Quack/CueFlow"'));
    assert.ok(html.includes(`>${repositoryLabel}</a>`));
    assert.ok(text.includes(`${privacyLabel}: ${privacyUrl}`));
    assert.ok(text.includes(`${repositoryLabel}: https://github.com/Rocket-Quack/CueFlow`));
    assert.doesNotMatch(html, /CUEFLOW/);
    assert.doesNotMatch(html, /<(?:img|svg|link|iframe)\b|@import|@font-face|url\(/i);
    assert.match(message, /From: cueflow@example.com/);
   }
   const server = createServer(socket => {
    sockets.add(socket); socket.on('close', () => sockets.delete(socket));
    socket.setEncoding('utf8'); socket.write('220 localhost SMTP\r\n');
    let buffer = '', data = false, lines: string[] = [];
    socket.on('data', chunk => {
     buffer += chunk;
     for (;;) {
      const end = buffer.indexOf('\r\n'); if (end < 0) break;
      const line = buffer.slice(0, end); buffer = buffer.slice(end + 2);
      if (data) {
       if (line === '.') { message = lines.join('\r\n'); lines = []; data = false; socket.write('250 queued\r\n'); }
       else lines.push(line.startsWith('..') ? line.slice(1) : line);
      } else if (line === 'DATA') { data = true; socket.write('354 send message\r\n'); }
      else if (line === 'QUIT') socket.end('221 bye\r\n');
      else socket.write('250 OK\r\n');
     }
    });
   });
   try {
    const linkRequest = (token: string, cookie = '') => new Request('http://localhost:3000/api/confirm?token=' + token, { headers: { cookie } });
    const receiptRequest = (cookie = '', query = '') => new Request('http://localhost:3000/api/confirmation' + query, { headers: { cookie } });
    const priorCookie = `${CONFIRMATION_COOKIE}=${signConfirmation(randomUUID())}`;
    const secret = process.env.SESSION_SECRET;
    try {
     process.env.SESSION_SECRET = 'short';
     const unavailable = await confirmLink(linkRequest(item.token), context());
     assert.equal(unavailable.status, 503);
     assert.equal(unavailable.headers.get('set-cookie'), null);
     assert.equal((await pool().query('SELECT status FROM reservations WHERE id=$1', [item.id])).rows[0].status, 'pending');
    } finally { process.env.SESSION_SECRET = secret; }
    process.env.SMTP_HOST = '';
    await assert.rejects(confirmReservation(item.token), /could not be sent/);
    const failure = await confirmLink(linkRequest(item.token, priorCookie), context());
    assert.equal(failure.status, 303);
    assert.equal(failure.headers.get('location'), 'http://localhost:3000/confirmation?error=delivery');
    assert.match(failure.headers.get('set-cookie')!, /^cueflow_confirmation=;.*Max-Age=0/);
    assert.equal(failure.headers.get('referrer-policy'), 'no-referrer');
    const pending = await pool().query('SELECT status,token_hash FROM reservations WHERE id=$1', [item.id]);
    assert.equal(pending.rows[0].status, 'pending'); assert.ok(pending.rows[0].token_hash);
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
    const address = server.address(); assert.ok(address && typeof address !== 'string');
    Object.assign(process.env, { SMTP_HOST: '127.0.0.1', SMTP_PORT: String(address.port), SMTP_SECURE: 'false', SMTP_USER: '', SMTP_PASSWORD: '', SMTP_FROM: 'cueflow@example.com' });
    const confirmed = await confirmLink(linkRequest(item.token), context());
    assert.equal(confirmed.status, 303);
    assert.equal(confirmed.headers.get('location'), 'http://localhost:3000/confirmation');
    assert.equal(confirmed.headers.get('referrer-policy'), 'no-referrer');
    assert.equal(confirmed.headers.get('cache-control'), 'no-store');
    const receiptCookie = confirmed.headers.get('set-cookie')!.split(';')[0];
    assert.match(confirmed.headers.get('set-cookie')!, /Path=\/api\/confirmation; HttpOnly; SameSite=Lax; Max-Age=1800/);
    const expected = { reservation: { id: item.id, tableId: 'table-1', firstName: 'Test', lastName: 'Guest', email: 'guest@example.com', phone: '12345678', start, end, status: 'confirmed', locale: 'en' }, tableName: defaultConfig.tables[0].name, timezone: defaultConfig.settings.timezone };
    for (let refresh = 0; refresh < 2; refresh++) {
     const response = await receipt(receiptRequest(receiptCookie), context());
     assert.equal(response.status, 200);
     assert.equal(response.headers.get('cache-control'), 'no-store');
     assert.deepEqual(await response.json(), expected);
    }
    assert.equal(await confirmReservation(item.token), false);
    assert.match(message, /Content-Disposition: attachment; filename=cueflow-reservation\.ics/);
    assert.match(message, /To: guest@example.com/);
    assertDeliveredBranding('de');
    const attachment = message.slice(message.indexOf('Content-Type: text/calendar'));
    const body = attachment.slice(attachment.indexOf('\r\n\r\n') + 4).split(/\r\n--/)[0];
    const content = /Content-Transfer-Encoding: base64/i.test(attachment) ? Buffer.from(body.replace(/\s/g, ''), 'base64').toString('utf8') : body;
    const unfolded = content.replace(/\r\n /g, '');
    assert.match(unfolded, /STATUS:CONFIRMED/);
    assert.ok(unfolded.includes(`UID:${item.id}@cueflow`));
    assert.ok(unfolded.includes('DTSTART:' + start.replace(/[-:]/g, '').replace('.000Z', 'Z')));
    assert.doesNotMatch(unfolded, /guest@example.com|12345678|token=/);
    const testResponse = await sendSmtpTest(request('POST', 'admin', { to: 'smtp-test@example.com', locale: 'en' }), context());
    assert.equal(testResponse.status, 200);
    assert.match(message, /To: smtp-test@example.com/);
    assert.match(message, /Subject: Green Room & Friends: Test-E-Mail/);
    assertDeliveredBranding('de');
    assert.match(message, /Content-Type: text\/html/);
    assert.match(message, /Content-Type: text\/plain/);
    for (const [index, emailLanguage] of (['en', 'de'] as const).entries()) {
     await saveSmtpConfig({ ...await getSmtpConfig(), emailLanguage });
     assert.equal((await getSmtpConfig()).emailLanguage, emailLanguage);
     const websiteLocale = emailLanguage === 'en' ? 'de' : 'en';
     const pendingMail = await createReservation({ date, start, duration: 60, tableId: `table-${index + 2}`, firstName: 'Language', lastName: 'Guest', email: 'language@example.com', locale: websiteLocale });
     assert.match(message, emailLanguage === 'en' ? /Subject: Green Room & Friends: Confirm your reservation/ : /Subject:.*Reservierung/);
     assert.match(message, /To: language@example.com/);
     assertDeliveredBranding(emailLanguage);
     assert.match(message, /Content-Type: text\/html/);
     assert.match(message, /Content-Type: text\/plain/);
     const decoded = message.replace(/=\r\n/g, '').replace(/=3D/g, '=');
     const token = /api\/confirm\?token=([A-Za-z0-9_-]{43})/.exec(decoded)?.[1];
     assert.ok(token, 'The delivered mail contains a usable confirmation link.');
     const confirmedReservation = await confirmReservation(token);
     assert.ok(confirmedReservation);
     assert.equal(confirmedReservation.id, pendingMail.id);
     assert.equal(confirmedReservation.status, 'confirmed');
     assert.match(message, emailLanguage === 'en' ? /Subject: Green Room & Friends: Reservation confirmed/ : /Subject:.*Reservierung/);
     assertDeliveredBranding(emailLanguage);
     assert.match(message, /Content-Disposition: attachment; filename=cueflow-reservation\.ics/);
     const test = await sendSmtpTest(request('POST', 'admin', { to: 'smtp-test@example.com', locale: websiteLocale }), context());
     assert.equal(test.status, 200);
     assert.match(message, emailLanguage === 'en' ? /Subject: Green Room & Friends: Test email/ : /Subject: Green Room & Friends: Test-E-Mail/);
     assertDeliveredBranding(emailLanguage);
     assert.equal((await pool().query('SELECT status FROM reservations WHERE id=$1', [pendingMail.id])).rows[0].status, 'confirmed');
    }
    assert.equal((await pool().query('SELECT count(*)::int AS count FROM reservations')).rows[0].count, 3);
    assert.equal((await receipt(receiptRequest(), context())).status, 401);
    assert.equal((await receipt(receiptRequest('', '?id=' + item.id), context())).status, 401);
    assert.equal((await receipt(receiptRequest(receiptCookie + 'tampered'), context())).status, 401);
    assert.equal((await receipt(receiptRequest(`${CONFIRMATION_COOKIE}=${signConfirmation(item.id, Date.now() - 1800000)}`), context())).status, 401);
    const other = await seed('table-4');
    assert.equal((await receipt(receiptRequest(`${CONFIRMATION_COOKIE}=${signConfirmation(other.id)}`), context())).status, 404);
    const queryResponse = await receipt(receiptRequest(receiptCookie, '?id=' + other.id), context());
    assert.deepEqual(await queryResponse.json(), expected);
    for (const token of [item.token, 'invalid', other.token]) {
     if (token === other.token) await pool().query("UPDATE reservations SET expires_at=now()-interval '1 minute' WHERE id=$1", [other.id]);
     const invalid = await confirmLink(linkRequest(token, receiptCookie), context());
     assert.equal(invalid.status, 303);
     assert.equal(invalid.headers.get('location'), 'http://localhost:3000/confirmation?error=invalid');
     assert.match(invalid.headers.get('set-cookie')!, /^cueflow_confirmation=;.*Max-Age=0/);
    }
    const movedStart = DateTime.fromISO(start).plus({ minutes: 60 }).toISO()!;
    const moved = await updateReservation(item.id, { start: movedStart, duration: 60, tableId: 'table-5' });
    const renamed = { ...defaultConfig, tables: defaultConfig.tables.map(table => table.id === 'table-5' ? { ...table, name: 'Current table name' } : table) };
    await pool().query('UPDATE venue_config SET config=$1 WHERE id=1', [JSON.stringify(renamed)]);
    const current = await receipt(receiptRequest(receiptCookie), context());
    assert.deepEqual(await current.json(), { reservation: moved.reservation, tableName: 'Current table name', timezone: defaultConfig.settings.timezone });
    await updateReservation(item.id, { status: 'cancelled' });
    const cancelled = await receipt(receiptRequest(receiptCookie), context());
    assert.equal(cancelled.status, 200);
    assert.equal((await cancelled.json()).reservation.status, 'cancelled');
    await pool().query('DELETE FROM reservations WHERE id=$1', [item.id]);
    const deleted = await receipt(receiptRequest(receiptCookie), context());
    assert.equal(deleted.status, 404);
    assert.deepEqual(await deleted.json(), { error: 'Reservation not found.' });
   } finally {
    for (const key of keys) { if (previous[key] === undefined) delete process.env[key]; else process.env[key] = previous[key]; }
    for (const socket of sockets) socket.destroy();
    if (server.listening) await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
    await pool().query('DELETE FROM smtp_config');
    await pool().query('DELETE FROM reservations');
    await pool().query('UPDATE venue_config SET config=$1 WHERE id=1', [JSON.stringify(defaultConfig)]);
   }
  });
  await t.test('real SMTP accepts confirmation mail', { skip: !process.env.SMTP_HOST }, async () => {
   const result = await createReservation({ date, start, duration: 60, tableId: 'table-1', firstName: 'SMTP', lastName: 'Test', email: 'integration@example.com', locale: 'en' });
   const row = await pool().query('SELECT status,token_hash,phone,starts_at,ends_at,expires_at FROM reservations WHERE id=$1', [result.id]); assert.equal(row.rows[0].status, 'pending'); assert.match(row.rows[0].token_hash, /^[0-9a-f]{64}$/); assert.equal(row.rows[0].phone, '');
   assert.equal(result.start, row.rows[0].starts_at.toISOString());
   assert.equal(result.end, row.rows[0].ends_at.toISOString());
   assert.equal(result.tableName, defaultConfig.tables[0].name);
   assert.equal(result.expiresAt, row.rows[0].expires_at.toISOString());
   assert.ok(Date.parse(result.expiresAt) <= Date.parse(result.start));
  });
 } finally { await pool().end(); await base.query(`DROP SCHEMA ${schema} CASCADE`); await base.end(); }
});
