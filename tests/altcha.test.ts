import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { Pool } from 'pg';
import { createChallenge, solveChallenge, type Challenge, type Payload } from 'altcha-lib';
import { deriveKey } from 'altcha-lib/algorithms/sha';
import { consumeChallenge, issueChallenge } from '../lib/altcha';
import { initializeDatabase, pool, retainData } from '../lib/db';
import { verifySession } from '../lib/auth';
import { GET as challengeEndpoint } from '../app/api/auth/challenge/route';
import { POST as login } from '../app/api/auth/login/route';

// Each run owns a fresh schema; the application's tables are never modified.
test('self-hosted ALTCHA issuance, one-time verification and login', { skip: !process.env.TEST_DATABASE_URL }, async t => {
  const base = new Pool({ connectionString: process.env.TEST_DATABASE_URL });
  const schema = 'cueflow_altcha_test_' + randomBytes(8).toString('hex');
  await base.query(`CREATE SCHEMA ${schema}`);
  const keys = ['DATABASE_URL', 'ALTCHA_SECRET', 'SESSION_SECRET', 'APP_URL', 'ADMIN_USERNAME', 'ADMIN_PASSWORD', 'CASHIER_USERNAME', 'CASHIER_PASSWORD', 'TRUST_PROXY'] as const;
  const previous = Object.fromEntries(keys.map(key => [key, process.env[key]]));
  const url = new URL(process.env.TEST_DATABASE_URL!);
  url.searchParams.set('options', `-c search_path=${schema},public`);
  Object.assign(process.env, {
    DATABASE_URL: url.toString(), ALTCHA_SECRET: 'captcha-test-secret-at-least-thirty-two-characters',
    SESSION_SECRET: 'session-test-secret-at-least-thirty-two-characters', APP_URL: 'http://localhost:3000',
    ADMIN_USERNAME: 'admin', ADMIN_PASSWORD: 'admin-test-password', CASHIER_USERNAME: 'cashier', CASHIER_PASSWORD: 'cashier-test-password', TRUST_PROXY: 'false',
  });
  const context = { params: Promise.resolve({}) };
  const encode = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64');
  const getChallenge = (headers?: HeadersInit) => challengeEndpoint(new Request('http://localhost:3000/api/auth/challenge', { headers }), context);
  const attempt = (altcha?: unknown, username = 'admin', password = 'admin-test-password', origin = 'http://localhost:3000') => login(new Request('http://localhost:3000/api/auth/login', {
    method: 'POST', headers: { origin, 'content-type': 'application/json' }, body: JSON.stringify({ username, password, altcha }),
  }), context);
  async function seed(options: { expiredSignature?: boolean; expiredRecord?: boolean; foreignSecret?: boolean } = {}): Promise<Payload> {
    const challenge = await createChallenge({
      algorithm: 'SHA-256', cost: 1, counter: 3, deriveKey,
      expiresAt: new Date(Date.now() + (options.expiredSignature ? -60_000 : 300_000)),
      hmacSignatureSecret: options.foreignSecret ? 'foreign-captcha-secret-at-least-thirty-two-characters' : process.env.ALTCHA_SECRET!,
    });
    await pool().query('INSERT INTO altcha_challenges(signature,challenge,expires_at) VALUES($1,$2,to_timestamp($3))', [challenge.signature, JSON.stringify(challenge), options.expiredRecord ? 1 : Math.floor(Date.now() / 1000) + 300]);
    const solution = await solveChallenge({ challenge, deriveKey });
    assert.ok(solution);
    return { challenge, solution };
  }
  try {
    await initializeDatabase();
    t.beforeEach(async () => { await pool().query('TRUNCATE altcha_challenges, rate_limits'); });

    await t.test('issuance supports normal same-origin widget GETs and never caches challenges', async () => {
      const response = await getChallenge({ 'sec-fetch-site': 'same-origin' });
      assert.equal(response.status, 200);
      assert.equal(response.headers.get('cache-control'), 'no-store');
      const challenge: Challenge = await response.json();
      assert.equal(challenge.parameters.algorithm, 'SHA-256');
      assert.equal(challenge.parameters.cost, 1);
      assert.ok(challenge.parameters.expiresAt! > Date.now() / 1000);
      assert.ok(challenge.parameters.expiresAt! <= Date.now() / 1000 + 300);
      const stored = await pool().query('SELECT challenge,expires_at FROM altcha_challenges WHERE signature=$1', [challenge.signature]);
      assert.deepEqual(stored.rows[0].challenge, challenge);
      assert.equal(stored.rows[0].expires_at.getTime(), challenge.parameters.expiresAt! * 1000);
      const solution = await solveChallenge({ challenge, deriveKey });
      assert.ok(solution);
      assert.ok(solution.counter <= 50_000);
      const accepted = await attempt(encode({ challenge, solution }));
      assert.equal(accepted.status, 200);
      const rejectedHeaders: Record<string, string>[] = [{ origin: 'https://foreign.test' }, { 'sec-fetch-site': 'cross-site' }, { 'sec-fetch-site': 'same-site' }];
      for (const headers of rejectedHeaders) {
        assert.equal((await getChallenge(headers)).status, 403);
      }
      assert.equal((await getChallenge({ origin: 'http://localhost:3000' })).status, 200);
    });

    await t.test('valid admin and cashier proofs establish the existing session roles', async () => {
      for (const role of ['admin', 'cashier'] as const) {
        const response = await attempt(encode(await seed()), role, `${role}-test-password`);
        assert.equal(response.status, 200);
        assert.deepEqual(await response.json(), { role });
        const cookie = response.headers.get('set-cookie')!;
        assert.match(cookie, /HttpOnly; SameSite=Strict/);
        assert.equal(verifySession(cookie.match(/^cueflow_session=([^;]+)/)![1]), role);
      }
    });

    await t.test('missing, malformed and oversized proofs cannot authenticate', async () => {
      for (const proof of [undefined, null, 123, '', 'not base64!', 'a'.repeat(4100), encode(null), encode([]), encode({ challenge: {}, solution: {} })]) {
        const response = await attempt(proof);
        assert.equal(response.status, 400);
        assert.equal(response.headers.get('set-cookie'), null);
      }
    });

    await t.test('forged, expired and invalid-work proofs cannot authenticate', async () => {
      const valid = await seed();
      const changed = structuredClone(valid);
      changed.challenge.parameters.cost = 500_000_000;
      const wrongWork = structuredClone(valid);
      wrongWork.solution.derivedKey = '0'.repeat(64);
      const wrongCounter = structuredClone(valid);
      wrongCounter.solution.counter = 50_001;
      const unknown = structuredClone(valid);
      unknown.challenge.signature = '0'.repeat(64);
      for (const payload of [changed, wrongWork, wrongCounter, unknown, await seed({ foreignSecret: true }), await seed({ expiredSignature: true }), await seed({ expiredRecord: true })]) {
        const response = await attempt(encode(payload));
        assert.equal(response.status, 400);
        assert.equal(response.headers.get('set-cookie'), null);
      }
      // Bad submissions do not invalidate another user's still-valid challenge.
      assert.equal((await attempt(encode(valid))).status, 200);
    });

    await t.test('successful proofs cannot be replayed and concurrent reuse has exactly one winner', async () => {
      const proof = encode(await seed());
      assert.equal((await attempt(proof)).status, 200);
      assert.equal((await attempt(proof)).status, 400);
      const concurrent = encode(await seed());
      const results = await Promise.all([attempt(concurrent), attempt(concurrent)]);
      assert.deepEqual(results.map(response => response.status).sort(), [200, 400]);
    });

    await t.test('a failed password still consumes the proof before checking credentials', async () => {
      const proof = encode(await seed());
      const failed = await attempt(proof, 'admin', 'wrong-password');
      assert.equal(failed.status, 401);
      assert.equal(failed.headers.get('set-cookie'), null);
      assert.equal((await attempt(proof)).status, 400);
    });

    await t.test('login remains same-origin and throttled at ten attempts per fifteen minutes', async () => {
      const proof = encode(await seed());
      assert.equal((await attempt(proof, 'admin', 'admin-test-password', 'https://foreign.test')).status, 403);
      for (let count = 0; count < 10; count++) assert.equal((await attempt()).status, 400);
      const limited = await attempt(proof);
      assert.equal(limited.status, 429);
      assert.equal(limited.headers.get('set-cookie'), null);
      const limits = await pool().query('SELECT count, reset_at > now() + interval \'14 minutes\' AS bounded FROM rate_limits');
      assert.equal(limits.rows[0].count, 11);
      assert.equal(limits.rows[0].bounded, true);
      assert.equal(await consumeChallenge(proof), true);
    });

    await t.test('challenge issuance has its own persistent throttle', async () => {
      for (let count = 0; count < 30; count++) assert.equal((await getChallenge()).status, 200);
      const response = await getChallenge();
      assert.equal(response.status, 429);
      assert.equal(response.headers.get('cache-control'), 'no-store');
    });

    await t.test('expired server records are cleaned up on issuance and retention', async () => {
      const expired = await seed({ expiredRecord: true });
      await issueChallenge();
      assert.equal((await pool().query('SELECT 1 FROM altcha_challenges WHERE signature=$1', [expired.challenge.signature])).rowCount, 0);
      const other = await seed({ expiredRecord: true });
      await retainData();
      assert.equal((await pool().query('SELECT 1 FROM altcha_challenges WHERE signature=$1', [other.challenge.signature])).rowCount, 0);
    });

    await t.test('missing, short or reused secrets fail closed without a configuration fallback', async () => {
      const saved = process.env.ALTCHA_SECRET;
      try {
        for (const value of [undefined, 'short', process.env.SESSION_SECRET]) {
          if (value === undefined) delete process.env.ALTCHA_SECRET;
          else process.env.ALTCHA_SECRET = value;
          await assert.rejects(issueChallenge(), /ALTCHA_SECRET/);
          await assert.rejects(consumeChallenge(encode({})), /ALTCHA_SECRET/);
        }
      } finally { process.env.ALTCHA_SECRET = saved; }
    });
  } finally {
    await pool().end();
    await base.query(`DROP SCHEMA ${schema} CASCADE`);
    await base.end();
    for (const key of keys) {
      if (previous[key] === undefined) delete process.env[key];
      else process.env[key] = previous[key];
    }
  }
});
