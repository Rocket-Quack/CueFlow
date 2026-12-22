'use client';

import { useState } from 'react';
import type { Locale } from '../lib/types';
import { prepareLogo, LogoProcessingError } from '../lib/logo';

export default function LogoEditor({ value, onChange, onProcessingChange, locale }: { value?: string; onChange: (value: string) => void; onProcessingChange: (processing: boolean) => void; locale: Locale }) {
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [reading, setReading] = useState(false);
  const de = locale === 'de';
  async function choose(file: File | undefined) {
    if (!file) return;
    setError(''); setNotice(''); setReading(true); onProcessingChange(true);
    try {
      const result = await prepareLogo(file);
      onChange(result.url);
      if (result.processed) setNotice(de ? 'Logo automatisch aufbereitet. Zum Veröffentlichen Änderungen speichern.' : 'Logo automatically prepared. Save changes to publish it.');
    } catch (error) {
      const code = error instanceof LogoProcessingError ? error.code : 'processing';
      const messages = {
        type: de ? 'Bitte eine gültige PNG-, JPG- oder SVG-Datei wählen.' : 'Choose a valid PNG, JPG or SVG file.',
        size: de ? 'Die Logo-Vorlage darf maximal 20 MiB groß sein.' : 'The logo original must be at most 20 MiB.',
        dimensions: de ? 'Das Bild ist zu groß. Bitte auf höchstens 40 Megapixel und 16.384 Pixel je Seite verkleinern.' : 'The image is too large. Reduce it to at most 40 megapixels and 16,384 pixels per side.',
        svg: de ? 'Diese SVG-Datei enthält nicht erlaubte Inhalte. Bitte eine einfache SVG-Datei oder ein PNG verwenden.' : 'This SVG contains unsupported content. Use a simple SVG file or a PNG instead.',
        processing: de ? 'Das Logo konnte nicht verarbeitet werden. Bitte eine andere Bilddatei versuchen.' : 'The logo could not be processed. Try another image file.',
      };
      setError(messages[code]);
    } finally { setReading(false); onProcessingChange(false); }
  }
  return <section className="logo-editor"><h3>Logo</h3><img src={value || '/cueflow.png'} alt={de ? 'Logo-Vorschau' : 'Logo preview'} width="80" height="80" /><label>{de ? 'Logo auswählen (PNG, JPG, SVG)' : 'Choose logo (PNG, JPG, SVG)'}<input type="file" accept="image/png,image/jpeg,image/svg+xml,.png,.jpg,.jpeg,.svg" disabled={reading} onChange={event => { void choose(event.target.files?.[0]); event.target.value = ''; }} /></label><p className="hint">{de ? 'PNG, JPG oder SVG bis 20 MiB. Das Logo wird automatisch aufbereitet; Proportionen und vorhandene Transparenz bleiben erhalten. Zum Veröffentlichen Änderungen speichern.' : 'PNG, JPG or SVG up to 20 MiB. Your logo is automatically prepared, preserving its proportions and any transparency. Save changes to publish it.'}</p>{value && <button type="button" className="button secondary" disabled={reading} onClick={() => { onChange(''); setError(''); setNotice(''); }}>{de ? 'Standardlogo wiederherstellen' : 'Restore default logo'}</button>}{reading && <p role="status">{de ? 'Logo wird verarbeitet …' : 'Processing logo …'}</p>}{notice && <p className="notice success" role="status">{notice}</p>}{error && <p className="notice error" role="alert">{error}</p>}</section>;
}
