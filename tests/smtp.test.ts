import test from 'node:test';
import assert from 'node:assert/strict';
import { adminSmtpConfig, getSmtpConfig, saveSmtpConfig, validateSmtpConfig, type SmtpConfig } from '../lib/smtp';
import { pool } from '../lib/db';
import { signSession } from '../lib/auth';
import { GET, PUT } from '../app/api/admin/smtp/route';
import { POST as sendTest } from '../app/api/admin/smtp/test/route';

process.env.SESSION_SECRET = 'test-secret-with-more-than-thirty-two-characters';
process.env.APP_URL = 'https://cueflow.test';
process.env.DATABASE_URL ??= 'postgresql://unused:unused@localhost/unused';
const current: SmtpConfig = { host: 'smtp.example.com', port: 587, secure: false, user: 'mailer', password: 'stored secret', from: 'bookings@example.com', emailLanguage: 'de' };
const context = { params: Promise.resolve({}) };
function request(method: string, role?: 'admin' | 'cashier', body?: unknown, origin = 'https://cueflow.test') {
  return new Request('https://cueflow.test/api/admin/smtp', {
    method, headers: { origin, 'content-type': 'application/json', ...(role ? { cookie: `cueflow_session=${signSession(role)}` } : {}) },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}

test('SMTP validation preserves or replaces passwords without trimming', () => {
  const { password: _password, ...input } = current;
  assert.deepEqual(validateSmtpConfig(input, current), current);
  assert.deepEqual(validateSmtpConfig({ ...input, password: '' }, current), current);
  assert.equal(validateSmtpConfig({ ...input, password: '  new secret  ' }, current).password, '  new secret  ');
  assert.equal(validateSmtpConfig({ ...input, user: '', password: 'discarded' }, current).password, '');
  assert.throws(() => validateSmtpConfig({ ...input, user: 'different' }, current), /password/);
  assert.throws(() => validateSmtpConfig({ ...input, user: 'different', password: '' }, current), /password/);
  assert.equal(validateSmtpConfig({ ...input, user: 'different', password: 'new secret' }, current).password, 'new secret');
  assert.throws(() => validateSmtpConfig({ ...input, user: ' mailer ' }, current), /password/);
  assert.throws(() => validateSmtpConfig(input, { ...current, password: '' }), /password/);
});

test('SMTP validation rejects invalid fields and header injection', () => {
  for (const host of ['', 'a'.repeat(254), 'smtp://example.com', 'https://example.com', 'smtp.example.com:587', 'smtp.example.com\r\nX-Test: yes', 'smtp example.com', ' smtp.example.com', 'example.com/path', 'example.com@evil.test']) {
    assert.throws(() => validateSmtpConfig({ ...current, host }, current), Error, host);
  }
  for (const port of [0, 65536, 1.5, '587', null, NaN]) assert.throws(() => validateSmtpConfig({ ...current, port }, current));
  for (const secure of ['true', 1, null]) assert.throws(() => validateSmtpConfig({ ...current, secure }, current));
  for (const emailLanguage of [undefined, null, '', 'fr', 'DE', true, 1]) assert.throws(() => validateSmtpConfig({ ...current, emailLanguage }, current), /German or English/);
  for (const user of ['a'.repeat(321), 'mailer\r\nInjected', '\u0085']) assert.throws(() => validateSmtpConfig({ ...current, user }, current));
  for (const password of ['a'.repeat(1001), 123, null]) assert.throws(() => validateSmtpConfig({ ...current, password }, current));
  for (const from of ['', 'not-an-email', 'one@example.com,two@example.com', 'one@example.com\r\nBcc: other@example.com', 'a'.repeat(255) + '@example.com']) {
    assert.throws(() => validateSmtpConfig({ ...current, from }, current), Error, from);
  }
  for (const host of ['localhost', '127.0.0.1', '::1', 'smtp.example.com']) assert.equal(validateSmtpConfig({ ...current, host }, current).host, host);
  assert.equal(validateSmtpConfig({ ...current, from: 'CueFlow <bookings@example.com>' }, current).from, 'CueFlow <bookings@example.com>');
  for (const port of [1, 65535]) assert.equal(validateSmtpConfig({ ...current, port }, current).port, port);
  for (const emailLanguage of ['de', 'en'] as const) assert.equal(validateSmtpConfig({ ...current, emailLanguage }, current).emailLanguage, emailLanguage);
});

test('admin representation never contains plaintext password', () => {
  const masked = adminSmtpConfig(current);
  assert.deepEqual(masked, { host: current.host, port: 587, secure: false, user: 'mailer', from: current.from, emailLanguage: 'de', passwordConfigured: true });
  assert.equal('password' in masked, false);
  assert.equal(adminSmtpConfig({ ...current, password: '' }).passwordConfigured, false);
});

test('environment is used only until a database override exists', async t => {
  const names = ['SMTP_HOST', 'SMTP_PORT', 'SMTP_SECURE', 'SMTP_USER', 'SMTP_PASSWORD', 'SMTP_FROM'] as const;
  const previous = names.map(name => process.env[name]);
  t.after(() => names.forEach((name, index) => { if (previous[index] === undefined) delete process.env[name]; else process.env[name] = previous[index]; }));
  Object.assign(process.env, { SMTP_HOST: 'env.example.com', SMTP_PORT: '465', SMTP_SECURE: 'true', SMTP_USER: 'env-user', SMTP_PASSWORD: 'env-password', SMTP_FROM: 'Venue <env@example.com>' });
  let saved = false;
  t.mock.method(pool(), 'query', async () => ({ rows: saved ? [{ config: current }] : [] }));
  assert.deepEqual(await getSmtpConfig(), { host: 'env.example.com', port: 465, secure: true, user: 'env-user', password: 'env-password', from: 'Venue <env@example.com>', emailLanguage: 'de' });
  saved = true;
  assert.deepEqual(await getSmtpConfig(), current);
});

test('persisted email language is normalized for legacy settings and preserved when valid', async t => {
  const { emailLanguage: _emailLanguage, ...legacy } = current;
  let stored: object = legacy;
  t.mock.method(pool(), 'query', async () => ({ rows: [{ config: stored }] }));
  for (const emailLanguage of [undefined, null, '', 'fr', 'DE', 1]) {
    stored = emailLanguage === undefined ? legacy : { ...legacy, emailLanguage };
    assert.deepEqual(await getSmtpConfig(), current);
    const response = await GET(request('GET', 'admin'), context);
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), adminSmtpConfig(current));
  }
  stored = { ...current, emailLanguage: 'en' };
  assert.deepEqual(await getSmtpConfig(), stored);
  const response = await GET(request('GET', 'admin'), context);
  assert.deepEqual(await response.json(), adminSmtpConfig({ ...current, emailLanguage: 'en' }));
});

test('missing SMTP table produces an actionable initialization error', async t => {
  t.mock.method(pool(), 'query', async () => { throw Object.assign(new Error('missing table'), { code: '42P01' }); });
  await assert.rejects(getSmtpConfig(), /Run npm run db:init/);
});

test('SMTP routes reject unauthenticated, cashier, and cross-origin updates before database access', async t => {
  const query = t.mock.method(pool(), 'query', async () => { throw new Error('must not access database'); });
  for (const role of [undefined, 'cashier'] as const) {
    assert.equal((await GET(request('GET', role), context)).status, role ? 403 : 401);
    assert.equal((await PUT(request('PUT', role, { ...current, emailLanguage: 'en' }), context)).status, role ? 403 : 401);
  }
  assert.equal((await PUT(request('PUT', 'admin', { ...current, emailLanguage: 'en' }, 'https://evil.test'), context)).status, 403);
  assert.equal(query.mock.callCount(), 0);
});

test('admin GET returns only masked SMTP settings', async t => {
  t.mock.method(pool(), 'query', async () => ({ rows: [{ config: current }] }));
  const response = await GET(request('GET', 'admin'), context);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('cache-control'), 'no-store');
  const body = await response.json();
  assert.deepEqual(body, adminSmtpConfig(current));
  assert.equal(JSON.stringify(body).includes(current.password), false);
});

test('admin PUT saves retained credentials privately and returns a masked response', async t => {
  let stored: SmtpConfig | undefined;
  const client = {
    query: async (sql: string, values?: unknown[]) => {
      if (sql.startsWith('SELECT config')) return { rows: [{ config: current }] };
      if (sql.startsWith('INSERT INTO smtp_config')) stored = JSON.parse(values?.[0] as string);
      return { rows: [] };
    },
    release() {},
  };
  t.mock.method(pool(), 'connect', async () => client);
  const { password: _password, ...input } = current;
  const response = await PUT(request('PUT', 'admin', { ...input, host: 'new.example.com', emailLanguage: 'en' }), context);
  assert.equal(response.status, 200);
  assert.deepEqual(stored, { ...current, host: 'new.example.com', emailLanguage: 'en' });
  assert.deepEqual(await response.json(), adminSmtpConfig(stored!));
  assert.equal(response.headers.get('cache-control'), 'no-store');
  await assert.rejects(saveSmtpConfig({ ...input, user: 'different' }), /password/);
});

test('admin PUT rejects missing or invalid email language without persisting settings', async t => {
  let writes = 0;
  const client = {
    query: async (sql: string) => {
      if (sql.startsWith('SELECT config')) return { rows: [{ config: current }] };
      if (sql.startsWith('INSERT INTO smtp_config')) writes++;
      return { rows: [] };
    },
    release() {},
  };
  t.mock.method(pool(), 'connect', async () => client);
  const { emailLanguage: _emailLanguage, password: _password, ...input } = current;
  for (const emailLanguage of [undefined, null, '', 'fr', 'DE', 1]) {
    const response = await PUT(request('PUT', 'admin', { ...input, ...(emailLanguage === undefined ? {} : { emailLanguage }) }), context);
    assert.equal(response.status, 400);
    assert.match((await response.json()).error, /German or English/);
  }
  assert.equal(writes, 0);
});

test('admin PUT enforces a 64 KiB JSON body limit', async () => {
  const response = await PUT(request('PUT', 'admin', { ...current, password: 'a'.repeat(65536) }), context);
  assert.equal(response.status, 413);
});

test('test email requires administrator, same origin and one valid recipient before database access', async t => {
  const query = t.mock.method(pool(), 'query', async () => { throw new Error('must not access database'); });
  const body = { to: 'recipient@example.com', locale: 'de' };
  assert.equal((await sendTest(request('POST', undefined, body), context)).status, 401);
  assert.equal((await sendTest(request('POST', 'cashier', body), context)).status, 403);
  assert.equal((await sendTest(request('POST', 'admin', body, 'https://other.test'), context)).status, 403);
  for (const to of ['', 'bad', 'one@example.com,two@example.com', 'one@example.com\r\nBcc: other@example.com']) {
    assert.equal((await sendTest(request('POST', 'admin', { ...body, to }), context)).status, 400);
  }
  assert.equal((await sendTest(request('POST', 'admin', { ...body, locale: 'fr' }), context)).status, 400);
  assert.equal(query.mock.callCount(), 0);
});
