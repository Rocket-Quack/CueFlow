import test from 'node:test';
import assert from 'node:assert/strict';
import { renderConfirmationRequest, renderConfirmedReservation, renderSmtpTest, type ConfirmationEmailInput, type RenderedEmail } from '../lib/email-templates';

const input: ConfirmationEmailInput = {
  email: 'guest@example.test', firstName: 'Alex', token: 'test-token', tableName: 'Table 7',
  start: '2026-12-10T22:30:00Z', end: '2026-12-11T00:30:00Z', expiresAt: '2026-12-10T22:05:07Z',
  settings: { venueName: 'Café Grün', venueSlogan: '  Dein Spiel. Dein Abend.  ', timezone: 'Europe/Berlin', openingHours: [], durations: [120], slotInterval: 30, holdMinutes: 15, bookingDays: 30 },
};
const websiteOrigin = 'https://billiards.example.org:8443';
const confirmationUrl = `${websiteOrigin}/api/confirm?token=test-token`;

function assertBranding(email: RenderedEmail, locale: 'de' | 'en') {
  assert.ok(email.html.includes('>Café Grün</p><p'));
  assert.ok(email.html.includes('>Dein Spiel. Dein Abend.</p></td></tr>'));
  assert.ok(email.text.startsWith('Café Grün\n\nDein Spiel. Dein Abend.\n\n'));
  const privacyLabel = locale === 'de' ? 'Datenschutz' : 'Privacy';
  const repositoryLabel = locale === 'de' ? 'CueFlow auf GitHub' : 'CueFlow on GitHub';
  assert.ok(email.html.includes(`href="${websiteOrigin}/#datenschutz"`));
  assert.ok(email.html.includes(`>${privacyLabel}</a>`));
  assert.ok(email.html.includes('href="https://github.com/Rocket-Quack/CueFlow"'));
  assert.ok(email.html.includes(`>${repositoryLabel}</a>`));
  assert.ok(email.text.includes(`${privacyLabel}: ${websiteOrigin}/#datenschutz`));
  assert.ok(email.text.includes(`${repositoryLabel}: https://github.com/Rocket-Quack/CueFlow`));
  assert.doesNotMatch(email.html, /CUEFLOW/);
  assert.doesNotMatch(email.html, /<(?:script|img|svg|iframe|link)\b|@import|@font-face|url\(/i);
}

for (const locale of ['de', 'en'] as const) {
  test(`${locale} pending email contains matching HTML/plaintext details, overnight dates, deadline and confirmation URL`, () => {
    const email = renderConfirmationRequest(input, confirmationUrl, locale);
    assertBranding(email, locale);
    const de = locale === 'de';
    const title = de ? 'Reservierung bestätigen' : 'Confirm your reservation';
    assert.equal(email.subject, `Café Grün: ${title}`);
    for (const body of [email.html, email.text]) {
      for (const value of ['Alex', 'Café Grün', 'Table 7', 'Europe/Berlin', title,
        de ? '10.12.2026 23:30' : '10 Dec 2026 23:30',
        de ? '11.12.2026 01:30' : '11 Dec 2026 01:30',
        de ? '10.12.2026 23:05:07' : '10 Dec 2026 23:05:07',
        de ? 'Ohne Bestätigung wird der Tisch wieder freigegeben.' : 'Without confirmation, the table will be released.',
        de ? 'eine weitere E-Mail' : 'another email',
      ]) {
        assert.ok(body.includes(value), value);
      }
      assert.ok(body.includes(de ? 'optionalen Kalenderanhang' : 'optional calendar attachment'));
      assert.ok(body.includes(confirmationUrl));
    }
    assert.ok(email.html.includes(`href="${confirmationUrl}"`));
    assert.ok(email.text.includes(`${title}:\n${confirmationUrl}`));
    assert.doesNotMatch(email.html, /<(?:script|img|iframe)\b|@import|<link\b/i);
  });

  test(`${locale} confirmed email explains the optional calendar attachment without another confirmation CTA`, () => {
    const email = renderConfirmedReservation({ ...input, id: 'reservation-1' }, locale, websiteOrigin);
    assertBranding(email, locale);
    const de = locale === 'de';
    const title = de ? 'Reservierung bestätigt' : 'Reservation confirmed';
    assert.equal(email.subject, `Café Grün: ${title}`);
    for (const body of [email.html, email.text]) {
      for (const value of [title, 'Alex', 'Table 7', 'Europe/Berlin',
        de ? 'Deine Reservierung ist bereits bestätigt' : 'Your reservation is already confirmed',
        de ? 'Das ist freiwillig' : 'if you wish',
        de ? 'nicht automatisch aktualisiert' : 'not automatically updated',
        de ? 'Änderungen oder Stornierungen' : 'changes or cancellations',
      ]) assert.ok(body.includes(value), value);
      assert.doesNotMatch(body, /api\/confirm|test-token|23:05:07|Confirm your reservation|Reservierung bestätigen/);
    }
    assert.equal((email.html.match(/<a\b/g) ?? []).length, 2, 'Only the privacy and project footer links remain.');
  });

  test(`${locale} SMTP test clearly distinguishes a successful test from a reservation`, () => {
    const email = renderSmtpTest(input.settings, websiteOrigin, locale);
    assertBranding(email, locale);
    const de = locale === 'de';
    assert.equal(email.subject, de ? 'Café Grün: Test-E-Mail' : 'Café Grün: Test email');
    for (const body of [email.html, email.text]) {
      assert.ok(body.includes(de ? 'Test-E-Mail angekommen' : 'Your test email has arrived'));
      assert.ok(body.includes(de ? 'E-Mail-Versand für Café Grün' : 'Email delivery for Café Grün'));
      assert.ok(body.includes(de ? 'keine Reservierung' : 'not a reservation'));
      assert.ok(body.includes(de ? 'Du musst nichts weiter tun' : 'You do not need to do anything else'));
      assert.doesNotMatch(body, /api\/confirm|ICS|test-token/);
    }
  });
}

test('confirmation deadline uses the real expiry, capped at the reservation start', () => {
  const email = renderConfirmationRequest({ ...input, expiresAt: '2026-12-11T03:00:00Z' }, confirmationUrl, 'en');
  for (const body of [email.html, email.text]) {
    assert.ok(body.includes('Please confirm by 10 Dec 2026 23:30:00 (Europe/Berlin).'));
    assert.doesNotMatch(body, /11 Dec 2026 04:00:00/);
  }
});

test('HTML escapes guest, venue, table and URL attributes while plaintext retains readable original values', () => {
  const unsafe = {
    ...input, firstName: '<img src=x onerror="alert(1)"> & \'Alex\'', tableName: '<b>7</b> & "VIP"',
    settings: { ...input.settings, venueName: '<script>venue</script> & Café', venueSlogan: ' <b>Play</b> & "relax" \'now\' ' },
  };
  const url = `${confirmationUrl}&source="mail"`;
  const pending = renderConfirmationRequest(unsafe, url, 'en');
  const confirmed = renderConfirmedReservation({ ...unsafe, id: 'reservation-1' }, 'de', websiteOrigin);
  for (const email of [pending, confirmed]) {
    assert.doesNotMatch(email.html, /<img\b|<script\b|<b>7<\/b>/i);
    assert.ok(email.html.includes('&lt;img src=x onerror=&quot;alert(1)&quot;&gt; &amp; &#39;Alex&#39;'));
    assert.ok(email.html.includes('&lt;script&gt;venue&lt;/script&gt; &amp; Café'));
    assert.ok(email.html.includes('&lt;b&gt;Play&lt;/b&gt; &amp; &quot;relax&quot; &#39;now&#39;'));
    assert.ok(email.text.includes(unsafe.settings.venueSlogan.trim()));
    assert.ok(email.html.includes('&lt;b&gt;7&lt;/b&gt; &amp; &quot;VIP&quot;'));
    assert.ok(email.text.includes(unsafe.firstName));
    assert.ok(email.text.includes(unsafe.tableName));
    assert.ok(email.text.includes(unsafe.settings.venueName));
  }
  assert.ok(pending.html.includes(`href="${confirmationUrl}&amp;source=&quot;mail&quot;"`));
  assert.ok(pending.text.includes(url));
  const smtp = renderSmtpTest(unsafe.settings, websiteOrigin, 'en');
  assert.ok(smtp.html.includes('&lt;script&gt;venue&lt;/script&gt; &amp; Café'));
  assert.ok(smtp.html.includes('&lt;b&gt;Play&lt;/b&gt; &amp; &quot;relax&quot; &#39;now&#39;'));
  assert.ok(smtp.text.includes(unsafe.settings.venueSlogan.trim()));
});

test('venue line breaks cannot create extra subject headers', () => {
  const injected = { ...input, settings: { ...input.settings, venueName: 'Venue\r\nBcc: other@example.test\nInjected' } };
  for (const email of [renderConfirmationRequest(injected, confirmationUrl, 'en'), renderConfirmedReservation({ ...injected, id: 'reservation-1' }, 'de', websiteOrigin), renderSmtpTest(injected.settings, websiteOrigin, 'en')]) {
    assert.doesNotMatch(email.subject, /[\r\n]/);
    assert.ok(email.subject.startsWith('Venue Bcc: other@example.test Injected: '));
  }
});

test('local start and end retain distinct UTC offsets across the daylight-saving fallback', () => {
  const overnight = { ...input, id: 'dst', start: '2026-10-25T00:30:00Z', end: '2026-10-25T01:30:00Z' };
  const email = renderConfirmedReservation(overnight, 'en', websiteOrigin);
  for (const body of [email.html, email.text]) {
    assert.ok(body.includes('25 Oct 2026 02:30 (UTC+02:00)'));
    assert.ok(body.includes('25 Oct 2026 02:30 (UTC+01:00)'));
    assert.ok(body.includes('Europe/Berlin'));
  }
});

for (const venueSlogan of [undefined, '', ' \n\t ']) {
  test(`missing or cleared slogan (${JSON.stringify(venueSlogan)}) leaves a single venue header without an empty subtitle`, () => {
    const withoutSlogan = { ...input, settings: { ...input.settings, venueSlogan } };
    for (const email of [
      renderConfirmationRequest(withoutSlogan, confirmationUrl, 'de'),
      renderConfirmedReservation({ ...withoutSlogan, id: 'reservation-1' }, 'en', websiteOrigin),
      renderSmtpTest(withoutSlogan.settings, websiteOrigin, 'de'),
    ]) {
      assert.ok(email.html.includes('>Café Grün</p></td></tr>'));
      assert.ok(email.text.startsWith('Café Grün\n\n'));
      assert.doesNotMatch(email.html, /Dein Spiel|CUEFLOW/);
      assert.doesNotMatch(email.text, /Dein Spiel/);
    }
  });
}
