'use client';

import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { DateTime } from 'luxon';
import type { Locale, PublicConfig } from '../lib/types';

type Slot = { start: string; end: string; tableIds: string[] };
type Props = { config: PublicConfig; locale: Locale; date: string; onClose: () => void; onCreated: (date: string) => void };

export default function ManualReservationDialog({ config, locale, date: initialDate, onClose, onCreated }: Props) {
  const de = locale === 'de';
  const [date, setDate] = useState(initialDate);
  const [duration, setDuration] = useState(config.settings.durations[0]);
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [slots, setSlots] = useState<Slot[]>([]);
  const [start, setStart] = useState('');
  const [tableId, setTableId] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [availabilityError, setAvailabilityError] = useState('');
  const [revision, setRevision] = useState(0);
  const dialog = useRef<HTMLElement>(null);
  const submitting = useRef(false);
  const close = useRef(onClose);
  close.current = onClose;
  const submission = useRef<AbortController | null>(null);

  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    const original = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const selector = 'button:not(:disabled), input:not(:disabled), select:not(:disabled), a[href]';
    dialog.current?.querySelector<HTMLElement>(selector)?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !submitting.current) { event.preventDefault(); close.current(); }
      if (event.key !== 'Tab') return;
      const items = Array.from(dialog.current?.querySelectorAll<HTMLElement>(selector) ?? []), first = items[0], last = items[items.length - 1];
      if (!first) { event.preventDefault(); dialog.current?.focus(); }
      else if (event.shiftKey && (document.activeElement === first || !dialog.current?.contains(document.activeElement))) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && (document.activeElement === last || !dialog.current?.contains(document.activeElement))) { event.preventDefault(); first.focus(); }
    };
    document.addEventListener('keydown', onKey);
    return () => {
      submission.current?.abort();
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = original;
      previous?.focus();
    };
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true); setAvailabilityError(''); setSlots([]); setStart(''); setTableId('');
    async function load() {
      try {
        const response = await fetch(`/api/availability?${new URLSearchParams({ date, duration: String(duration) })}`, { signal: controller.signal, cache: 'no-store' });
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || `HTTP ${response.status}`);
        if (!controller.signal.aborted) { setSlots(data.slots); setStart(data.slots[0]?.start ?? ''); }
      } catch (cause) {
        if (!controller.signal.aborted) setAvailabilityError(cause instanceof Error ? cause.message : String(cause));
      } finally { if (!controller.signal.aborted) setLoading(false); }
    }
    void load();
    return () => controller.abort();
  }, [date, duration, revision]);

  const slot = slots.find(item => item.start === start);
  const tables = config.tables.filter(table => table.active && slot?.tableIds.includes(table.id));
  const selectedTable = tables.some(table => table.id === tableId) ? tableId : tables[0]?.id ?? '';
  function invalidate() { setSlots([]); setStart(''); setTableId(''); setLoading(true); }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting.current || loading || !slot || !selectedTable) return;
    submitting.current = true; setBusy(true); setError('');
    const controller = new AbortController(); submission.current = controller;
    try {
      const response = await fetch('/api/admin/reservations', {
        method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, signal: controller.signal,
        body: JSON.stringify({ firstName, lastName, date, start: slot.start, duration, tableId: selectedTable, locale }),
      });
      const data = await response.json();
      if (!response.ok) {
        if (response.status === 409) { invalidate(); setRevision(value => value + 1); }
        throw new Error(data.error || `HTTP ${response.status}`);
      }
      onCreated(date);
    } catch (cause) {
      if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      submitting.current = false;
      if (!controller.signal.aborted) setBusy(false);
    }
  }

  return <div className="dialog-backdrop" onClick={event => { if (event.target === event.currentTarget && !submitting.current) onClose(); }}>
    <section ref={dialog} className="dialog" role="dialog" aria-modal="true" aria-labelledby="manual-reservation-title" tabIndex={-1} aria-busy={busy}>
      <div className="dialog-heading"><span className="eyebrow">{de ? 'Tagesplan' : 'Daily timetable'}</span><button className="icon-button" type="button" aria-label={de ? 'Schließen' : 'Close'} onClick={onClose} disabled={busy}>×</button></div>
      <h2 id="manual-reservation-title">{de ? 'Reservierung hinzufügen' : 'Add reservation'}</h2>
      <p>{de ? 'Direkt bestätigt, ohne E-Mail an den Gast.' : 'Confirmed immediately, without an email to the guest.'}</p>
      <form onSubmit={submit}>
        <div className="form-grid">
          <label>{de ? 'Vorname' : 'First name'}<input value={firstName} onChange={event => setFirstName(event.target.value)} autoComplete="given-name" maxLength={80} required disabled={busy} /></label>
          <label>{de ? 'Nachname' : 'Last name'}<input value={lastName} onChange={event => setLastName(event.target.value)} autoComplete="family-name" maxLength={80} required disabled={busy} /></label>
          <label>{de ? 'Datum' : 'Date'}<input type="date" value={date} onChange={event => { setDate(event.target.value); invalidate(); }} required disabled={busy} /></label>
          <label>{de ? 'Spieldauer' : 'Playing time'}<select value={duration} onChange={event => { setDuration(Number(event.target.value)); invalidate(); }} required disabled={busy}>{config.settings.durations.map(minutes => <option key={minutes} value={minutes}>{minutes} min</option>)}</select></label>
          <label>{de ? 'Startzeit' : 'Start time'}<select value={start} onChange={event => { setStart(event.target.value); setTableId(''); }} required disabled={busy || loading || !slots.length}>
            {!slots.length && <option value="">—</option>}
            {slots.map(item => { const local = DateTime.fromISO(item.start, { zone: config.settings.timezone }); return <option key={item.start} value={item.start}>{local.toFormat('HH:mm')}{local.toISODate() !== date ? ` (${local.toFormat('dd.MM.')})` : ''}</option>; })}
          </select></label>
          <label>{de ? 'Tisch' : 'Table'}<select value={selectedTable} onChange={event => setTableId(event.target.value)} required disabled={busy || loading || !tables.length}>
            {!tables.length && <option value="">—</option>}
            {tables.map(table => <option key={table.id} value={table.id}>{table.name}</option>)}
          </select></label>
        </div>
        {loading && <p role="status">{de ? 'Verfügbarkeit wird geprüft …' : 'Checking availability …'}</p>}
        {!loading && !availabilityError && !slots.length && <p role="status">{de ? 'Für diesen Tag und diese Spieldauer ist kein Tisch frei.' : 'No tables are available for this date and duration.'}</p>}
        {availabilityError && <div className="error-box" role="alert">{availabilityError} <button type="button" className="button secondary small" disabled={busy} onClick={() => { invalidate(); setRevision(value => value + 1); }}>{de ? 'Erneut versuchen' : 'Try again'}</button></div>}
        {error && <p className="error-box" role="alert">{error}</p>}
        <div className="dialog-actions"><button className="button primary" type="submit" disabled={busy || loading || !slot || !selectedTable}>{busy ? (de ? 'Wird gespeichert …' : 'Saving …') : (de ? 'Bestätigt reservieren' : 'Create confirmed reservation')}</button><button className="button secondary" type="button" onClick={onClose} disabled={busy}>{de ? 'Abbrechen' : 'Cancel'}</button></div>
      </form>
    </section>
  </div>;
}
