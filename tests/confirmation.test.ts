import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { requestRole, signSession, verifySession } from '../lib/auth';
import { CONFIRMATION_COOKIE, confirmationCookie, requestConfirmation, signConfirmation, validateConfirmationSigning, verifyConfirmation } from '../lib/confirmation';

const id = 'ba10dfea-70ea-4ec1-9cb6-dbb22b78ae25';
const now = 1800000000000;

test('confirmation receipts are private, reusable for thirty minutes, and never authenticate staff', () => {
  const previous = process.env.SESSION_SECRET;
  process.env.SESSION_SECRET = 'confirmation-test-secret-at-least-32-characters';
  try {
    const token = signConfirmation(id, now);
    assert.deepEqual(JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString()), { id, exp: now / 1000 + 1800 });
    assert.equal(verifyConfirmation(token, now), id);
    assert.equal(verifyConfirmation(token, now + 1799999), id);
    assert.equal(verifyConfirmation(token, now + 1800000), null);
    assert.equal(verifySession(token, now), null);
    assert.equal(verifyConfirmation(signSession('admin', now), now), null);
    const current = signConfirmation(id);
    assert.equal(requestConfirmation(new Request('https://cueflow.test/api/confirmation', { headers: { cookie: `other=value; ${CONFIRMATION_COOKIE}=${current}` } })), id);
    assert.equal(requestRole(new Request('https://cueflow.test/api/admin/config', { headers: { cookie: `cueflow_session=${current}` } })), null);
  } finally { if (previous === undefined) delete process.env.SESSION_SECRET; else process.env.SESSION_SECRET = previous; }
});

test('confirmation receipts reject malformed, tampered, wrong-purpose and invalid payloads', () => {
  const previous = process.env.SESSION_SECRET;
  process.env.SESSION_SECRET = 'confirmation-test-secret-at-least-32-characters';
  try {
    const token = signConfirmation(id, now);
    for (const invalid of [undefined, '', 'x'.repeat(513), token + '.extra', token.replace('reservation-confirmation.', 'session.'), token.slice(0, -2) + 'AA', token.replace(token.split('.')[1], Buffer.from(JSON.stringify({ id: '00000000-0000-0000-0000-000000000000', exp: now / 1000 + 1800 })).toString('base64url'))]) {
      assert.equal(verifyConfirmation(invalid, now), null);
    }
    function signed(payload: unknown) {
      const encoded = Buffer.from(JSON.stringify(payload)).toString('base64url');
      const signature = createHmac('sha256', process.env.SESSION_SECRET!).update('cueflow:reservation-confirmation:v1:').update(encoded).digest('base64url');
      return `reservation-confirmation.${encoded}.${signature}`;
    }
    for (const payload of [null, [], { id: 'not-a-uuid', exp: now / 1000 + 1800 }, { id, exp: '1800001800' }, { id, exp: now / 1000 }, { id, exp: now / 1000 + 1801 }, { id, exp: now / 1000 + 0.5 }, { id, exp: now / 1000 + 1800, role: 'admin' }]) {
      assert.equal(verifyConfirmation(signed(payload), now), null);
    }
    assert.throws(() => signConfirmation('invalid', now), /Invalid reservation ID/);
  } finally { if (previous === undefined) delete process.env.SESSION_SECRET; else process.env.SESSION_SECRET = previous; }
});

test('receipt cookies are scoped, HttpOnly, short-lived, and secure on HTTPS', () => {
  const previous = process.env.APP_URL;
  try {
    process.env.APP_URL = 'https://cueflow.test';
    assert.equal(confirmationCookie('receipt'), `${CONFIRMATION_COOKIE}=receipt; Path=/api/confirmation; HttpOnly; SameSite=Lax; Max-Age=1800; Secure`);
    assert.equal(confirmationCookie('', true), `${CONFIRMATION_COOKIE}=; Path=/api/confirmation; HttpOnly; SameSite=Lax; Max-Age=0; Secure`);
    process.env.APP_URL = 'http://localhost:3000';
    assert.doesNotMatch(confirmationCookie('receipt'), /; Secure/);
  } finally { if (previous === undefined) delete process.env.APP_URL; else process.env.APP_URL = previous; }
});

test('signing configuration is required before issuing a receipt', () => {
  const previous = process.env.SESSION_SECRET;
  try {
    for (const secret of ['', 'short']) {
      process.env.SESSION_SECRET = secret;
      assert.throws(validateConfirmationSigning, /SESSION_SECRET must contain at least 32 characters/);
      assert.throws(() => signConfirmation(id, now), /SESSION_SECRET/);
    }
  } finally { if (previous === undefined) delete process.env.SESSION_SECRET; else process.env.SESSION_SECRET = previous; }
});
