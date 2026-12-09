'use client';

import { useState } from 'react';
import type { Locale } from '../lib/types';

export default function LogoEditor({ value, onChange, locale }: { value?: string; onChange: (value: string) => void; locale: Locale }) {
  const [error, setError] = useState('');
  const [reading, setReading] = useState(false);
  const de = locale === 'de';
  async function choose(file: File | undefined) {
    if (!file) return;
    setError(''); setReading(true);
    try {
      if (file.type !== 'image/png' || file.size > 131072) throw new Error(de ? 'Bitte eine PNG-Datei mit maximal 128 KiB wählen.' : 'Choose a PNG file of at most 128 KiB.');
      const bytes = new Uint8Array(await file.arrayBuffer());
      if (bytes.length < 24 || ![137, 80, 78, 71, 13, 10, 26, 10].every((byte, i) => bytes[i] === byte)) throw new Error(de ? 'Die Datei ist kein PNG-Bild.' : 'The file is not a PNG image.');
      // The project's JavaScript library target does not include Promise.withResolvers.
      const url = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = () => reject(new Error(de ? 'Die Datei konnte nicht gelesen werden.' : 'Could not read the file.'));
        reader.readAsDataURL(file);
      });
      const image = new Image(); image.src = url; await image.decode();
      if (image.naturalWidth > 2048 || image.naturalHeight > 2048) throw new Error(de ? 'Das Logo darf maximal 2048 × 2048 Pixel groß sein.' : 'The logo must be at most 2048 × 2048 pixels.');
      onChange(url);
    } catch (error) { setError(error instanceof Error ? error.message : String(error)); }
    finally { setReading(false); }
  }
  return <section className="logo-editor"><h3>Logo</h3><img src={value || '/cueflow.png'} alt={de ? 'Logo-Vorschau' : 'Logo preview'} width="80" height="80" /><label>{de ? 'PNG-Logo auswählen' : 'Choose PNG logo'}<input type="file" accept="image/png,.png" disabled={reading} onChange={event => { void choose(event.target.files?.[0]); event.target.value = ''; }} /></label><p className="hint">{de ? 'PNG, maximal 128 KiB und 2048 × 2048 Pixel. Wird mit „Änderungen speichern“ veröffentlicht und in der Datenbank gespeichert.' : 'PNG, at most 128 KiB and 2048 × 2048 pixels. Published and stored in the database with Save changes.'}</p>{value && <button type="button" className="button secondary" disabled={reading} onClick={() => { onChange(''); setError(''); }}>{de ? 'Standardlogo wiederherstellen' : 'Restore default logo'}</button>}{reading && <p role="status">{de ? 'Bild wird geladen …' : 'Loading image …'}</p>}{error && <p className="notice error" role="alert">{error}</p>}</section>;
}
