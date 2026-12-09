'use client';

import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import type { Locale } from '../lib/types';

interface SmtpConfig {
  host: string;
  port: number;
  secure: boolean;
  user: string;
  from: string;
  passwordConfigured: boolean;
}

type SmtpDraft = Omit<SmtpConfig, 'port'> & { port: string };

async function requestSmtp(signal: AbortSignal, payload?: object): Promise<SmtpConfig> {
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
  return data as SmtpConfig;
}

function toDraft(config: SmtpConfig): SmtpDraft {
  return {
    host: config.host,
    port: String(config.port),
    secure: config.secure,
    user: config.user,
    from: config.from,
    passwordConfigured: config.passwordConfigured,
  };
}

export default function SmtpSettings({ locale }: { locale: Locale }) {
  const de = locale === 'de';
  const [draft, setDraft] = useState<SmtpDraft>({ host: '', port: '587', secure: false, user: '', from: '', passwordConfigured: false });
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
    <h2>{de ? 'SMTP-Einstellungen' : 'SMTP settings'}</h2>
    <p className="hint">{de ? 'Mailserver für Buchungsbestätigungen und weitere Buchungs-E-Mails.' : 'Mail server for booking confirmations and other booking emails.'}</p>
    {loading && <p role="status">{de ? 'SMTP-Einstellungen werden geladen …' : 'Loading SMTP settings …'}</p>}
    <fieldset className="settings-fieldset" disabled={loading || saving || testing || !loaded}>
      <div className="form-grid">
        <label>{de ? 'SMTP-Server' : 'SMTP host'}
          <input name="smtp-host" value={draft.host} required onChange={event => update('host', event.target.value)} />
        </label>
        <label>Port
          <input name="smtp-port" type="number" value={draft.port} required min={1} max={65535} step={1} onChange={event => update('port', event.target.value)} />
        </label>
        <label className="full-width">
          <span><input name="smtp-secure" type="checkbox" checked={draft.secure} onChange={event => update('secure', event.target.checked)} /> {de ? 'Direktes TLS (üblicherweise Port 465)' : 'Direct TLS (usually port 465)'}</span>
          <small className="hint">{de ? 'Für STARTTLS auf Port 587 deaktiviert lassen; die Verbindung wird per STARTTLS verschlüsselt, sofern der Server es unterstützt.' : 'Leave unchecked for STARTTLS on port 587; the connection is upgraded with STARTTLS when supported by the server.'}</small>
        </label>
        <label>{de ? 'Benutzername' : 'Username'}
          <input name="smtp-user" autoComplete="off" value={draft.user} onChange={event => update('user', event.target.value)} />
        </label>
        <label>{de ? 'Passwort (optional)' : 'Password (optional)'}
          <input name="smtp-password" type="password" autoComplete="new-password" value={password} onChange={event => { setPassword(event.target.value); setSaved(false); }} />
          <small className="hint">{draft.passwordConfigured ? (de ? 'Ein Passwort ist gespeichert.' : 'A password is stored.') : (de ? 'Kein Passwort gespeichert.' : 'No password is stored.')}</small>
        </label>
        <p className="hint full-width">{de ? 'Ein leeres Passwort behält das gespeicherte Passwort bei, solange der Benutzername unverändert bleibt. Wird der Benutzername entfernt, werden die Zugangsdaten entfernt.' : 'Leave the password blank to keep the stored password if the username is unchanged. Removing the username removes the credentials.'}</p>
        <label className="full-width">{de ? 'Absender-E-Mail-Adresse' : 'Sender email address'}
          <input name="smtp-from" value={draft.from} required maxLength={320} placeholder="CueFlow <reservations@example.com>" onChange={event => update('from', event.target.value)} />
        </label>
      </div>
      <div className="save-bar"><button type="submit" className="button primary">{saving ? (de ? 'Wird gespeichert …' : 'Saving …') : (de ? 'SMTP-Einstellungen speichern' : 'Save SMTP settings')}</button></div>
      <section className="smtp-test"><h3>{de ? 'Test-E-Mail' : 'Test email'}</h3><p className="hint">{de ? 'Verwendet die gespeicherten SMTP-Einstellungen. Änderungen bitte zuerst speichern.' : 'Uses the saved SMTP settings. Save changes before testing.'}</p><label>{de ? 'Empfänger der Test-E-Mail' : 'Test email recipient'}<input name="smtp-test-recipient" type="email" autoComplete="email" maxLength={254} value={testRecipient} onChange={event => { setTestRecipient(event.target.value); setTestSent(false); }} /></label><button type="button" className="button secondary" disabled={!testRecipient.trim()} onClick={() => void sendTest()}>{testing ? de ? 'Test-E-Mail wird gesendet …' : 'Sending test email …' : de ? 'Test-E-Mail senden' : 'Send test email'}</button></section>
    </fieldset>
    {error && <div className="notice error" role="alert"><strong>{de ? 'SMTP-Aktion fehlgeschlagen.' : 'SMTP action failed.'}</strong><span>{error}</span></div>}
    {saved && <p className="notice success" role="status">{de ? 'SMTP-Einstellungen gespeichert.' : 'SMTP settings saved.'}</p>}
    {testSent && <p className="notice success" role="status">{de ? 'Der SMTP-Server hat die Test-E-Mail angenommen. Bitte prüfe das Postfach und den Spam-Ordner des Empfängers.' : 'The SMTP server accepted the test email. Check the recipient’s inbox and spam folder.'}</p>}
  </form>;
}
