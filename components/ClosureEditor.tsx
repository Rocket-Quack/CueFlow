'use client';

import { useState } from 'react';
import { DateTime } from 'luxon';
import type { Closure, Locale } from '../lib/types';

export default function ClosureEditor({ value, onChange, locale }: { value: Closure[] | undefined; onChange: (value: Closure[]) => void; locale: Locale }) {
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
  const de = locale === 'de', closures = value ?? [];
  function add() {
    const end = endDate || startDate;
    const validDate = (date: string) => /^\d{4}-\d{2}-\d{2}$/.test(date) && DateTime.fromISO(date, { zone: 'UTC' }).toISODate() === date;
    if (!validDate(startDate) || !validDate(end) || end < startDate) { setError(de ? 'Bitte gültige Daten wählen; das Enddatum darf nicht vor dem Startdatum liegen.' : 'Choose valid dates; the end date must not precede the start date.'); return; }
    if (closures.length >= 100) { setError(de ? 'Maximal 100 Schließzeiten.' : 'At most 100 closures.'); return; }
    if (note.trim().length > 200 || /[\x00-\x1f\x7f-\x9f<>]/.test(note)) { setError(de ? 'Bitte höchstens 200 Zeichen ohne HTML oder Sonder-Steuerzeichen eingeben.' : 'Use at most 200 characters without HTML or control characters.'); return; }
    onChange([...closures, { id: crypto.randomUUID(), startDate, endDate: end, note: note.trim() }]);
    setStartDate(''); setEndDate(''); setNote(''); setError('');
  }
  return <section className="closure-editor">
    <h3>{de ? 'Schließtage' : 'Closed dates'}</h3>
    <p className="hint">{de ? 'Sperrt neue Buchungen ganztägig bis einschließlich Enddatum, in der Zeitzone des Betriebs. Notizen sind öffentlich. Bestehende Reservierungen bleiben erhalten.' : 'Blocks new bookings for full days through the end date, in the venue’s time zone. Notes are public. Existing reservations remain unchanged.'}</p>
    <div className="closure-editor-row">
      <label>{de ? 'Startdatum' : 'Start date'}<input type="date" value={startDate} onChange={event => setStartDate(event.target.value)} /></label>
      <label>{de ? 'Enddatum (optional)' : 'End date (optional)'}<input type="date" min={startDate || undefined} value={endDate} onChange={event => setEndDate(event.target.value)} /></label>
      <label>{de ? 'Öffentliche Notiz (optional)' : 'Public note (optional)'}<input type="text" maxLength={200} value={note} onChange={event => setNote(event.target.value)} /></label>
      <button type="button" className="button secondary" disabled={closures.length >= 100} onClick={add}>{de ? 'Schließzeit hinzufügen' : 'Add closure'}</button>
    </div>
    <p className="hint">{de ? 'Ohne Enddatum wird nur der ausgewählte Tag geschlossen. Anschließend Änderungen speichern.' : 'Leave the end date blank to close a single day. Then save changes.'}</p>
    {error && <p role="alert" className="error">{error}</p>}
    {closures.length > 0 && <ul>{closures.map(closure => <li key={closure.id}>
      <span>{closure.startDate}{closure.endDate !== closure.startDate && ` – ${closure.endDate}`}{closure.note && `: ${closure.note}`}</span>{' '}
      <button type="button" className="button secondary" aria-label={`${de ? 'Schließzeit entfernen' : 'Remove closure'} ${closure.startDate} – ${closure.endDate}`} onClick={() => onChange(closures.filter(item => item.id !== closure.id))}>{de ? 'Entfernen' : 'Remove'}</button>
    </li>)}</ul>}
  </section>;
}
