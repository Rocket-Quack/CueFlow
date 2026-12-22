'use client';

import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import type { Locale } from '../lib/types';

import type { AdminSmtpConfig } from '../lib/smtp';

type SmtpDraft = Omit<AdminSmtpConfig, 'port'> & { port: string };

async function requestSmtp(signal: AbortSignal, payload?: object): Promise<AdminSmtpConfig> {
  const response = await fetch('/api/admin/smtp', {
    method: payload ? 'PUT' : 'GET',
    credentials: 'same-origin',
    cache: 'no-store',
    signal,
    ...(payload ? { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) } : {}),
  });
  const data = await response.json().catch(() => null);
  if (!response.ok) throw new Error(data?.error || `HTTP ${response.status}`);
  if (!data) throw new Error(`HTTP ${response.status}: Invalid response`);
  return data as AdminSmtpConfig;
}

function toDraft(config: AdminSmtpConfig): SmtpDraft {
  return {
    host: config.host,
    port: String(config.port),
    secure: config.secure,
    user: config.user,
    from: config.from,
    emailLanguage: config.emailLanguage,
    passwordConfigured: config.passwordConfigured,
  };
}

export default function SmtpSettings({ locale }: { locale: Locale }) {
  const de = locale === 'de';
  const [draft, setDraft] = useState<SmtpDraft>({ host: '', port: '587', secure: false, user: '', from: '', emailLanguage: 'de', passwordConfigured: false });
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(true);
  const [loaded, setLoaded] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState(false);
  const [testRecipient, setTestRecipient] = useState('');
  const [testing, setTesting] = useState(false);
  const [testSent, setTestSent] = useState(false);
  const request = useRef<AbortController | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    request.current = controller;
    void requestSmtp(controller.signal).then(config => {
      if (controller.signal.aborted) return;
      setDraft(toDraft(config));
      setLoaded(true);
    }).catch((failure: unknown) => {
      if (!controller.signal.aborted) setError(failure instanceof Error ? failure.message : String(failure));
    }).finally(() => {
      if (!controller.signal.aborted) setLoading(false);
    });
    return () => { request.current?.abort(); };
  }, []);

  function update<K extends keyof SmtpDraft>(key: K, value: SmtpDraft[K]) {
    setDraft(current => ({ ...current, [key]: value }));
    setSaved(false);
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!loaded || loading || saving || testing) return;
    setError('');
    setSaved(false);
    setSaving(true);
    const controller = new AbortController();
    request.current?.abort();
    request.current = controller;
    try {
      const config = await requestSmtp(controller.signal, {
        host: draft.host,
        port: Number(draft.port),
        secure: draft.secure,
        user: draft.user,
        from: draft.from,
        emailLanguage: draft.emailLanguage,
        ...(password ? { password } : {}),
      });
      if (controller.signal.aborted) return;
      setDraft(toDraft(config));
      setPassword('');
      setSaved(true);
    } catch (failure) {
      if (!controller.signal.aborted) setError(failure instanceof Error ? failure.message : String(failure));
    } finally {
      if (!controller.signal.aborted) setSaving(false);
    }
  }

  async function sendTest() {
    if (!loaded || loading || saving || testing) return;
    setError(''); setTestSent(false); setTesting(true);
    const controller = new AbortController();
    request.current?.abort(); request.current = controller;
    try {
      const response = await fetch('/api/admin/smtp/test', { method: 'POST', credentials: 'same-origin', signal: controller.signal, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ to: testRecipient.trim(), locale }) });
      const data = await response.json().catch(() => null);
      if (!response.ok) throw new Error(data?.error || `HTTP ${response.status}`);
      if (!controller.signal.aborted) setTestSent(true);
    } catch (failure) {
      if (!controller.signal.aborted) setError(failure instanceof Error ? failure.message : String(failure));
    } finally { if (!controller.signal.aborted) setTesting(false); }
  }

  return <form className="smtp-settings" onSubmit={save} aria-busy={loading || saving || testing}>
    <h2>{de ? 'E-Mail-Versand' : 'Email delivery'}</h2>
    <p className="hint">{de ? 'Hier richtest du den Versand von Reservierungs-E-Mails ein. Die SMTP-Zugangsdaten erhältst du von deinem E-Mail-Anbieter.' : 'Set up reservation emails here. Your email provider supplies the SMTP connection details.'}</p>
    {loading && <p role="status">{de ? 'E-Mail-Einstellungen werden geladen …' : 'Loading email settings …'}</p>}
    <fieldset className="settings-fieldset" disabled={loading || saving || testing || !loaded}>
      <div className="form-grid">
        <label>{de ? 'Mailserver (SMTP)' : 'Mail server (SMTP)'}
          <input name="smtp-host" value={draft.host} required placeholder="smtp.example.com" onChange={event => update('host', event.target.value)} />
        </label>
        <label>Port
          <input name="smtp-port" type="number" value={draft.port} required min={1} max={65535} step={1} onChange={event => update('port', event.target.value)} />
        </label>
        <label className="full-width">
          <span><input name="smtp-secure" type="checkbox" checked={draft.secure} onChange={event => update('secure', event.target.checked)} /> {de ? 'Sofort verschlüsselt verbinden (TLS, meist Port 465)' : 'Encrypt from the start (TLS, usually port 465)'}</span>
          <small className="hint">{de ? 'Nutze die Vorgaben deines Anbieters. Für Port 587 mit STARTTLS deaktiviert lassen: Die Verbindung wird verschlüsselt, wenn der Server dies unterstützt.' : 'Follow your provider’s instructions. Leave unchecked for port 587 with STARTTLS: the connection is encrypted if the server supports it.'}</small>
        </label>
        <label>{de ? 'Benutzername' : 'Username'}
          <input name="smtp-user" autoComplete="off" value={draft.user} placeholder="reservations@example.com" onChange={event => update('user', event.target.value)} />
        </label>
        <label>{de ? 'Passwort (optional)' : 'Password (optional)'}
          <input name="smtp-password" type="password" autoComplete="new-password" value={password} onChange={event => { setPassword(event.target.value); setSaved(false); }} />
          <small className="hint">{draft.passwordConfigured ? (de ? 'Ein Passwort ist gespeichert.' : 'A password is stored.') : (de ? 'Kein Passwort gespeichert.' : 'No password is stored.')}</small>
        </label>
        <p className="hint full-width">{de ? 'Passwort leer lassen, um das gespeicherte Passwort zu behalten, wenn der Benutzername gleich bleibt. Entfernst du den Benutzernamen, werden auch die Zugangsdaten entfernt.' : 'Leave the password blank to keep it when the username stays the same. Removing the username also removes the credentials.'}</p>
        <label className="full-width">{de ? 'Absender-E-Mail-Adresse' : 'Sender email address'}
          <input name="smtp-from" value={draft.from} required maxLength={320} placeholder="CueFlow <reservations@example.com>" onChange={event => update('from', event.target.value)} />
        </label>
        <label className="full-width">{de ? 'E-Mail-Sprache' : 'Email language'}
          <select name="smtp-email-language" value={draft.emailLanguage} aria-describedby="smtp-email-language-help" onChange={event => update('emailLanguage', event.target.value as Locale)}>
            <option value="de">{de ? 'Deutsch' : 'German'}</option>
            <option value="en">{de ? 'Englisch' : 'English'}</option>
          </select>
          <small id="smtp-email-language-help" className="hint">{de ? 'Für alle ausgehenden E-Mails, auch Test-E-Mails. Die Sprache der Website spielt dabei keine Rolle.' : 'Used for all outgoing emails, including test emails, regardless of the website language.'}</small>
        </label>
      </div>
      <div className="save-bar"><button type="submit" className="button primary">{saving ? (de ? 'Wird gespeichert …' : 'Saving …') : (de ? 'E-Mail-Einstellungen speichern' : 'Save email settings')}</button></div>
      <section className="smtp-test"><h3>{de ? 'Test-E-Mail' : 'Test email'}</h3><p className="hint">{de ? 'Änderungen zuerst speichern, dann den Versand testen.' : 'Save your changes before testing email delivery.'}</p><label>{de ? 'Empfänger der Test-E-Mail' : 'Test email recipient'}<input name="smtp-test-recipient" type="email" autoComplete="email" maxLength={254} placeholder="team@example.com" value={testRecipient} onChange={event => { setTestRecipient(event.target.value); setTestSent(false); }} /></label><button type="button" className="button secondary" disabled={!testRecipient.trim()} onClick={() => void sendTest()}>{testing ? de ? 'Test-E-Mail wird gesendet …' : 'Sending test email …' : de ? 'Test-E-Mail senden' : 'Send test email'}</button></section>
    </fieldset>
    {error && <div className="notice error" role="alert"><strong>{de ? 'Die E-Mail-Einstellungen konnten nicht geladen, gespeichert oder getestet werden.' : 'The email settings could not be loaded, saved or tested.'}</strong><span>{error}</span></div>}
    {saved && <p className="notice success" role="status">{de ? 'E-Mail-Einstellungen gespeichert.' : 'Email settings saved.'}</p>}
    {testSent && <p className="notice success" role="status">{de ? 'Die Test-E-Mail wurde vom Mailserver angenommen. Bitte prüfe auch den Spam-Ordner des Empfängers.' : 'The mail server accepted the test email. Please check the recipient’s inbox and spam folder.'}</p>}
  </form>;
}
