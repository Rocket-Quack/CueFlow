'use client';

import { useEffect, useRef, useState } from 'react';
import type {} from 'altcha/types/react';
import type { State, WidgetMethods } from 'altcha/types';
import type { Locale } from '../lib/types';

type WidgetElement = HTMLElement & WidgetMethods;
type WidgetStateDetail = { state: State; payload?: string | null };

export default function Altcha({ locale, disabled, onProofChange }: { locale: Locale; disabled: boolean; onProofChange: (payload: string | null) => void }) {
  const widgetRef = useRef<WidgetElement>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [status, setStatus] = useState<'error' | 'expired' | null>(null);
  const de = locale === 'de';
  const label = de ? 'Sicherheitsprüfung' : 'Security verification';
  const retry = de ? 'Erneut prüfen' : 'Try verification again';

  useEffect(() => {
    let active = true;
    onProofChange(null);
    async function load() {
      // ALTCHA accesses browser globals at module load, so it cannot be imported during SSR.
      try {
        await import('altcha');
        await import('altcha/i18n/de');
        if (active) setLoading(false);
      } catch {
        if (active) { setLoadError(true); setLoading(false); }
      }
    }
    void load();
    return () => { active = false; };
  }, [onProofChange]);

  useEffect(() => {
    const widget = widgetRef.current;
    if (!widget) return;
    const stateChanged = (event: Event) => {
      if (!widget.isConnected || !(event instanceof CustomEvent)) return;
      const { state, payload } = event.detail as WidgetStateDetail;
      onProofChange(state === 'verified' && typeof payload === 'string' ? payload : null);
      if (state === 'verified' || state === 'verifying') setStatus(null);
      if (state === 'error' || state === 'expired') {
        widget.reset();
        setStatus(state);
      }
    };
    widget.addEventListener('statechange', stateChanged);
    return () => {
      widget.removeEventListener('statechange', stateChanged);
      onProofChange(null);
    };
  }, [loading, onProofChange]);

  return <fieldset className="login-captcha" disabled={disabled}>
    <legend className="sr-only">{label}</legend>
    {loading && <p className="hint" role="status">{de ? 'Sicherheitsprüfung wird geladen …' : 'Loading security verification …'}</p>}
    {!loading && !loadError && <altcha-widget
      ref={widgetRef}
      challenge="/api/auth/challenge"
      language={locale}
      auto="off"
      workers={2}
      configuration={JSON.stringify({ hideFooter: true, humanInteractionSignature: false, timeout: 30000, validationMessage: de ? 'Bitte zuerst die Sicherheitsprüfung abschließen.' : 'Please complete the security verification first.' })}
    />}
    {loadError && <div role="alert"><p className="hint">{de ? 'Die Sicherheitsprüfung konnte nicht geladen werden. Bitte lade die Seite neu. Hilft das nicht, wende dich an das Team.' : 'The security check could not load. Please reload the page. If that does not help, contact the team.'}</p><button className="button secondary small" type="button" onClick={() => window.location.reload()}>{de ? 'Seite neu laden' : 'Reload page'}</button></div>}
    {status && <div role="alert"><p className="hint">{status === 'expired' ? de ? 'Die Sicherheitsprüfung ist abgelaufen. Bitte erneut prüfen.' : 'Security verification expired. Please verify again.' : de ? 'Die Sicherheitsprüfung hat nicht geklappt. Bitte versuche es erneut oder wende dich an das Team.' : 'The security check did not work. Please try again or contact the team.'}</p><button className="button secondary small" type="button" onClick={() => { setStatus(null); void widgetRef.current?.verify().catch(() => setStatus('error')); }}>{retry}</button></div>}
  </fieldset>;
}
