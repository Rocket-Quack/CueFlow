import test from 'node:test';
import assert from 'node:assert/strict';
import { authenticate, requireRole, sessionCookie, signSession, verifySession } from '../lib/auth';
import { sameOrigin } from '../lib/http';
process.env.SESSION_SECRET = 'test-secret-with-more-than-thirty-two-characters';
process.env.APP_URL = 'https://cueflow.test';
process.env.ADMIN_USERNAME = 'admin'; process.env.ADMIN_PASSWORD = 'admin-test-password';
process.env.CASHIER_USERNAME = 'cashier'; process.env.CASHIER_PASSWORD = 'cashier-test-password';
test('sessions enforce signature, role and eight-hour expiry', () => {
 const now = 1800000000000, token = signSession('admin', now);
 assert.equal(verifySession(token, now), 'admin');
 assert.equal(verifySession(token + 'x', now), null);
 assert.equal(verifySession(token, now + 8 * 3600000), null);
 assert.equal(verifySession('invalid', now), null);
});
test('cashier cannot invoke administrator operations', () => {
 const request = new Request('https://cueflow.test/api/admin/config', { headers: { cookie: 'cueflow_session=' + signSession('cashier') } });
 assert.equal(requireRole(request), 'cashier'); assert.throws(() => requireRole(request, true));
 assert.throws(() => requireRole(new Request('https://cueflow.test')));
});
test('credentials and secure same-site cookies', () => {
 assert.equal(authenticate('admin', 'admin-test-password'), 'admin');
 assert.equal(authenticate('cashier', 'cashier-test-password'), 'cashier');
 assert.equal(authenticate('admin', 'wrong'), null);
 assert.match(sessionCookie('token'), /HttpOnly; SameSite=Strict/); assert.match(sessionCookie('token'), /Secure/);
 assert.match(sessionCookie('', true), /Max-Age=0/);
});
test('CSRF rejects missing and foreign origins', () => {
 assert.throws(() => sameOrigin(new Request('https://cueflow.test')));
 assert.throws(() => sameOrigin(new Request('https://cueflow.test', { headers: { origin: 'https://evil.test' } })));
 sameOrigin(new Request('https://cueflow.test', { headers: { origin: 'https://cueflow.test' } }));
});
