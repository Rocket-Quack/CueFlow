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
import { GET as list } from '../app/api/admin/reservations/route';
import { PATCH, DELETE } from '../app/api/admin/reservations/[id]/route';
import { PUT as configure } from '../app/api/admin/config/route';
import { POST as sendSmtpTest } from '../app/api/admin/smtp/test/route';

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
 const end = DateTime.fromISO(start).plus({ minutes: 60 }).toISO()!;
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
   const active = await seed('table-1'); assert.equal(await confirmReservation(active.token), true); assert.equal(await confirmReservation(active.token), false);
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
  await t.test('cashier read only, administrator move cancel delete and configuration protection', async () => {
   const item = await seed();
   const guest = await list(new Request('http://localhost:3000/api/admin/reservations?date=' + date), context()); assert.equal(guest.status, 401);
   const reader = new Request('http://localhost:3000/api/admin/reservations?date=' + date, { headers: { cookie: 'cueflow_session=' + signSession('cashier') } }); assert.equal((await list(reader, context())).status, 200);
   assert.equal((await PATCH(request('PATCH', 'cashier', { status: 'cancelled' }), context(item.id))).status, 403);
   assert.equal((await configure(request('PUT', 'admin', { ...defaultConfig, tables: defaultConfig.tables.map(table => ({ ...table, active: false })) }), context())).status, 409);
   const logo = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a0GQAAAAASUVORK5CYII=';
   const branding = { ...defaultConfig, logo, legal: { privacyMarkdown: 'ä'.repeat(24000), imprintMarkdown: 'ö'.repeat(24000) } };
   assert.equal((await configure(request('PUT', 'cashier', branding), context())).status, 403);
   assert.equal((await configure(request('PUT', 'admin', branding), context())).status, 200);
   const stored = await pool().query('SELECT config FROM venue_config WHERE id=1');
   assert.equal(stored.rows[0].config.logo, logo);
   assert.equal(stored.rows[0].config.legal.privacyMarkdown, branding.legal.privacyMarkdown);
   const occupied = await seed('table-2');
   const conflict = await PATCH(request('PATCH', 'admin', { start, duration: 60, tableId: 'table-2' }), context(item.id)); assert.equal(conflict.status, 409);
   const moved = await PATCH(request('PATCH', 'admin', { start, duration: 60, tableId: 'table-3' }), context(item.id)); assert.equal(moved.status, 200); assert.equal((await moved.json()).reservation.status, 'confirmed');
   assert.equal((await PATCH(request('PATCH', 'admin', { status: 'cancelled' }), context(item.id))).status, 200);
   assert.equal((await DELETE(request('DELETE', 'cashier'), context(item.id))).status, 403);
   assert.equal((await DELETE(request('DELETE', 'admin'), context(item.id))).status, 200);
   await updateReservation(occupied.id, { status: 'cancelled' });
   await pool().query('DELETE FROM reservations');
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
   const keys = ['SMTP_HOST', 'SMTP_PORT', 'SMTP_SECURE', 'SMTP_USER', 'SMTP_PASSWORD', 'SMTP_FROM'] as const;
   const previous = Object.fromEntries(keys.map(key => [key, process.env[key]]));
   const sockets = new Set<Socket>(); let message = '';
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
    process.env.SMTP_HOST = '';
    await assert.rejects(confirmReservation(item.token), /could not be sent/);
    const pending = await pool().query('SELECT status,token_hash FROM reservations WHERE id=$1', [item.id]);
    assert.equal(pending.rows[0].status, 'pending'); assert.ok(pending.rows[0].token_hash);
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
    const address = server.address(); assert.ok(address && typeof address !== 'string');
    Object.assign(process.env, { SMTP_HOST: '127.0.0.1', SMTP_PORT: String(address.port), SMTP_SECURE: 'false', SMTP_USER: '', SMTP_PASSWORD: '', SMTP_FROM: 'cueflow@example.com' });
    assert.equal(await confirmReservation(item.token), true);
    assert.equal(await confirmReservation(item.token), false);
    assert.match(message, /Content-Disposition: attachment; filename=cueflow-reservation\.ics/);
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
    assert.match(message, /Subject: CueFlow: SMTP test/);
    assert.equal((await pool().query('SELECT count(*)::int AS count FROM reservations')).rows[0].count, 1);
   } finally {
    for (const key of keys) { if (previous[key] === undefined) delete process.env[key]; else process.env[key] = previous[key]; }
    for (const socket of sockets) socket.destroy();
    if (server.listening) await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
    await pool().query('DELETE FROM reservations');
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
