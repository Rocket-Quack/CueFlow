import { randomInt } from 'node:crypto';
import { createChallenge, verifySolution, type Challenge, type Payload } from 'altcha-lib';
import { deriveKey } from 'altcha-lib/algorithms/sha';
import { pool } from './db';

const MAX_COUNTER = 50_000;
const MAX_PAYLOAD_LENGTH = 4096;

function secret() {
  const value = process.env.ALTCHA_SECRET;
  if (!value || value.length < 32) throw new Error('ALTCHA_SECRET must contain at least 32 random characters.');
  if (value === process.env.SESSION_SECRET) throw new Error('ALTCHA_SECRET must contain a separate secret from SESSION_SECRET.');
  return value;
}

export async function issueChallenge(): Promise<Challenge> {
  const challenge = await createChallenge({
    algorithm: 'SHA-256', cost: 1, counter: randomInt(1, MAX_COUNTER + 1), deriveKey,
    expiresAt: new Date(Date.now() + 5 * 60_000), hmacSignatureSecret: secret(),
  });
  await pool().query('DELETE FROM altcha_challenges WHERE expires_at <= clock_timestamp()');
  await pool().query('INSERT INTO altcha_challenges(signature, challenge, expires_at) VALUES($1,$2,to_timestamp($3))', [challenge.signature, JSON.stringify(challenge), challenge.parameters.expiresAt]);
  return challenge;
}

export async function consumeChallenge(value: unknown): Promise<boolean> {
  const hmacSignatureSecret = secret();
  if (typeof value !== 'string' || value.length === 0 || value.length > MAX_PAYLOAD_LENGTH || value.length % 4 !== 0 || !/^[A-Za-z0-9+/]+={0,2}$/.test(value)) return false;
  let payload: Payload;
  try { payload = JSON.parse(Buffer.from(value, 'base64').toString('utf8')); }
  catch { return false; }
  if (!payload || typeof payload !== 'object' || !payload.challenge || typeof payload.challenge !== 'object' ||
    typeof payload.challenge.signature !== 'string' || !/^[0-9a-f]{64}$/.test(payload.challenge.signature) ||
    !payload.solution || !Number.isInteger(payload.solution.counter) || payload.solution.counter < 0 || payload.solution.counter > MAX_COUNTER ||
    typeof payload.solution.derivedKey !== 'string' || !/^[0-9a-f]{64}$/.test(payload.solution.derivedKey)) return false;

  // Only verify server-issued parameters: untrusted payloads cannot select expensive algorithms or costs.
  const issued = await pool().query<{ challenge: Challenge }>(
    'SELECT challenge FROM altcha_challenges WHERE signature=$1 AND challenge=$2::jsonb AND expires_at > clock_timestamp()',
    [payload.challenge.signature, JSON.stringify(payload.challenge)],
  );
  if (!issued.rows[0]) return false;
  const result = await verifySolution({ challenge: issued.rows[0].challenge, solution: payload.solution, deriveKey, hmacSignatureSecret });
  if (!result.verified) return false;
  // The atomic deletion allows exactly one request to proceed, including concurrent submissions.
  const consumed = await pool().query('DELETE FROM altcha_challenges WHERE signature=$1 AND expires_at > clock_timestamp() RETURNING signature', [payload.challenge.signature]);
  return consumed.rowCount === 1;
}
