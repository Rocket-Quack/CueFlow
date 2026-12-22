import test from 'node:test';
import assert from 'node:assert/strict';
import { CustomerRequestError, customerErrorMessage } from '../lib/customer-errors';

const internal = 'Postgres SQL connection failed; SMTP password=private; HTTP 503';

for (const locale of ['de', 'en'] as const) {
  test(`${locale}: public errors hide service diagnostics and offer a next step`, () => {
    const fallback = customerErrorMessage(new TypeError('Failed to fetch'), locale);
    for (const error of [new CustomerRequestError(503, internal), new CustomerRequestError(500, internal), new Error(internal), internal, null]) {
      assert.equal(customerErrorMessage(error, locale), fallback);
      assert.doesNotMatch(customerErrorMessage(error, locale), /Postgres|SQL|SMTP|password|HTTP|fetch/);
    }
    assert.match(fallback, locale === 'de' ? /erneut.*kontaktiere/ : /try again.*contact/);
  });

  test(`${locale}: conflicts, rate limits and invalid details have actionable messages`, () => {
    const taken = customerErrorMessage(new CustomerRequestError(409, internal), locale);
    const limited = customerErrorMessage(new CustomerRequestError(429, internal), locale);
    const invalid = customerErrorMessage(new CustomerRequestError(400, internal), locale);
    assert.match(taken, locale === 'de' ? /andere Startzeit.*anderen Tisch/ : /another time or table/);
    assert.match(limited, locale === 'de' ? /warte.*später/ : /wait.*later/);
    assert.match(invalid, locale === 'de' ? /prüfe.*Kontaktdaten.*Auswahl/ : /check.*contact details.*selection/);
    for (const message of [taken, limited, invalid]) assert.doesNotMatch(message, /Postgres|SQL|SMTP|password|HTTP/);
  });
}

test('authenticated callers can still access the original diagnostic and status', () => {
  const error = new CustomerRequestError(503, internal);
  assert.equal(error.message, internal);
  assert.equal(error.status, 503);
});
