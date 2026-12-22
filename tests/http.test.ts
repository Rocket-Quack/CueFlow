import test from 'node:test';
import assert from 'node:assert/strict';
import { api } from '../lib/http';
import { HttpError } from '../lib/booking';

const request = new Request('https://cueflow.test/api/reservations');
const context = { params: Promise.resolve({}) };

test('service failures keep diagnostic details out of customer responses', async () => {
  const log = console.error;
  const reported: unknown[][] = [];
  console.error = (...args) => { reported.push(args); };
  try {
    for (const message of ['SMTP_HOST is not configured. Configure SMTP to send confirmation emails.', 'PostgreSQL connection refused at private-database:5432']) {
      const failure = new Error(message);
      const response = await api(async () => { throw failure; })(request, context);
      assert.equal(response.status, 503);
      assert.equal(response.headers.get('cache-control'), 'no-store');
      const data = await response.json();
      assert.match(data.error, /try again or contact the team/i);
      assert.doesNotMatch(data.error, /SMTP|PostgreSQL|private-database|configuration|server logs/);
      assert.equal(reported.at(-1)?.[1], failure);
    }
  } finally { console.error = log; }
});

test('booking conflicts remain actionable and preserve their HTTP status', async () => {
  const response = await api(async () => { throw new HttpError(409, 'This table was just booked. Please choose another time or table.'); })(request, context);
  assert.equal(response.status, 409);
  assert.match((await response.json()).error, /choose another time or table/i);
});
