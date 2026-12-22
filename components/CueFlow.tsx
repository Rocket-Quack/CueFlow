'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { DateTime } from 'luxon';
import type { Locale, PublicConfig, Reservation } from '../lib/types';
import RoomMap from './RoomMap';
import { LegalDocument, LegalEditor } from './Legal';
import LogoEditor from './LogoEditor';
import CalendarActions from './CalendarActions';
import SmtpSettings from './SmtpSettings';
import ClosureEditor from './ClosureEditor';
import ManualReservationDialog from './ManualReservationDialog';
import { closureForDate, serviceWindow } from '../lib/booking';
import Altcha from './Altcha';
import ReservationConfirmationPage from './ReservationConfirmationPage';
import { CustomerRequestError, customerErrorMessage } from '../lib/customer-errors';

type Slot = { start: string; end: string; tableIds: string[] };
type Role = 'admin' | 'cashier' | null;
type DayResult = { slots: Slot[]; error?: unknown };
const words = {
  de: {
    reserve: 'Billardtisch reservieren', management: 'Verwaltung', eyebrow: 'DEIN ABEND. DEIN SPIEL.', hero: 'Gute Gesellschaft.\nEin perfektes Spiel.', intro: 'Wähle deinen Moment. Wir halten den Tisch für dich bereit.', bookingIntro: 'In wenigen Schritten vom Alltag an den Billardtisch.', date: 'Tag wählen', duration: 'Spieldauer', time: 'Startzeit wählen', minutes: 'Min.', today: 'Heute', previous: 'Vorheriger Monat', next: 'Nächster Monat', available: 'Verfügbar', full: 'Ausgebucht', closed: 'Geschlossen', loading: 'Wird geladen …', calendarLoading: 'Verfügbarkeit wird geprüft …', noSlots: 'Für diesen Tag und diese Spieldauer sind keine Tische verfügbar. Wähle einen anderen Tag oder eine andere Spieldauer.', calendarError: 'Einige Tage konnten nicht geladen werden. Wähle einen Tag, um es erneut zu versuchen.', retry: 'Erneut versuchen', table: 'Deinen Tisch wählen', any: 'Beliebiger Tisch', anyHelp: 'Wir wählen einen verfügbaren Tisch für dich aus.', map: 'Tisch im Raumplan auswählen', contact: 'Deine Kontaktdaten', firstName: 'Vorname', lastName: 'Nachname', email: 'E-Mail', phone: 'Telefon (optional)', submit: 'Reservierung anfragen', sending: 'Wird gesendet …', emailNote: 'Du erhältst eine E-Mail mit einem Bestätigungslink. Erst nach dem Klick ist dein Tisch fest reserviert.', pending: 'Fast geschafft. Schau in dein Postfach.', pendingDetail: 'Bitte bestätige deine Reservierung über den Link in unserer E-Mail. Prüfe auch den Spam-Ordner. Bis zur Bestätigung ist der Tisch nur vorübergehend für dich gehalten.', another: 'Weitere Reservierung', summary: 'Deine Auswahl', selectTime: 'Bitte wähle eine Startzeit.', configError: 'Die Buchung ist gerade nicht erreichbar. Bitte versuche es erneut oder kontaktiere das Team vor Ort.', loadError: 'Die Ansicht konnte nicht geladen werden.', bookingError: 'Deine Reservierung konnte nicht angefragt werden.', login: 'Team-Anmeldung', loginIntro: 'Reservierungen und Spielbetrieb im Blick.', username: 'Benutzername', password: 'Passwort', signIn: 'Anmelden', signOut: 'Abmelden', loginError: 'Anmeldung fehlgeschlagen. Prüfe deine Zugangsdaten.', back: 'Zurück zur Buchung', timetable: 'Tagesübersicht', settings: 'Einstellungen', room: 'Raumplan', admin: 'Administration', cashier: 'Kasse', noReservations: 'Keine Reservierungen für diesen Tag.', refresh: 'Aktualisieren', pendingStatus: 'Unbestätigt', confirmedStatus: 'Bestätigt', cancelledStatus: 'Storniert', details: 'Reservierungsdetails', close: 'Schließen', start: 'Beginn', end: 'Ende', status: 'Status', move: 'Reservierung verschieben', saveMove: 'Änderung speichern', cancel: 'Stornieren', delete: 'Endgültig löschen', cancelConfirm: 'Diese Reservierung wirklich stornieren?', deleteConfirm: 'Diese Reservierung endgültig löschen? Dieser Vorgang kann nicht rückgängig gemacht werden.', moveConfirm: 'Diese Reservierung auf die gewählte Zeit und den gewählten Tisch verschieben?', save: 'Änderungen speichern', saving: 'Wird gespeichert …', saved: 'Änderungen gespeichert.', actionError: 'Die Änderung konnte nicht gespeichert werden.', venue: 'Name des Betriebs', timezone: 'Zeitzone', opening: 'Öffnungszeiten', openingHelp: 'Ein Ende vor oder gleich dem Beginn bedeutet: geöffnet bis zum nächsten Tag.', open: 'Von', until: 'Bis', durations: 'Spieldauer (Minuten, durch Komma getrennt)', interval: 'Zeitabstand der Startzeiten (Minuten)', hold: 'Bestätigungsfrist (Minuten)', bookingDays: 'Im Voraus buchbar (Tage)', timezoneHelp: 'Gib die Zeitzone deines Betriebs ein, z. B. Europe/Berlin für Deutschland.', roomHelp: 'Gestalte deinen Raum mit Tischen, Wänden und Fenstern. Änderungen werden erst nach dem Speichern veröffentlicht.', settingsInvalid: 'Bitte gib gültige positive ganze Zahlen, mindestens eine Spieldauer und eine gültige Zeitzone ein.', footer: 'Gute Spiele beginnen mit einem freien Tisch.', step: 'Schritt', public: 'Online-Reservierung', free: 'freie Startzeiten', chosenDay: 'Gewählter Tag', staffOnly: 'Geschützter Teambereich', noTables: 'Es sind noch keine Tische eingerichtet. Bitte kontaktiere das Team.', readOnly: 'Kassenansicht · Reservierungen können nur von der Administration geändert werden.', sessionError: 'Deine Sitzung konnte nicht geprüft werden. Melde dich erneut an.', confirmation: 'Reservierung', selected: 'Ausgewählt', roomSaveNote: 'Der Raumplan wird zusammen mit den Einstellungen gespeichert.', allTables: 'Alle Tische', calendarRetry: 'Verfügbarkeit für diesen Tag erneut laden', emptyMap: 'Keine Tische eingerichtet.', range: 'Buchbar bis', from: 'ab', durationInvalid: 'Bitte wähle eine gültige Spieldauer.', missingTable: 'Tisch nicht mehr vorhanden', openBooking: 'Zur Buchung', occupied: 'Belegt', overnight: 'Folgetag', reservationId: 'Buchungsnummer', localTime: 'Ortszeit:', dateOutside: 'Bitte wähle einen Tag innerhalb des Buchungszeitraums.',
  },
  en: {
    reserve: 'Book a billiard table', management: 'Management', eyebrow: 'YOUR EVENING. YOUR GAME.', hero: 'Great company.\nA perfect game.', intro: 'Choose your moment. We’ll have a table waiting for you.', bookingIntro: 'From everyday life to the billiards table in just a few steps.', date: 'Choose a day', duration: 'Playing time', time: 'Choose a start time', minutes: 'min', today: 'Today', previous: 'Previous month', next: 'Next month', available: 'Available', full: 'Fully booked', closed: 'Closed', loading: 'Loading …', calendarLoading: 'Checking availability …', noSlots: 'No tables are available for this day and playing time. Choose another day or a different duration.', calendarError: 'Some days could not be loaded. Select a day to try again.', retry: 'Try again', table: 'Choose your table', any: 'Any available table', anyHelp: 'We’ll choose an available table for you.', map: 'Choose a table on the room map', contact: 'Your contact details', firstName: 'First name', lastName: 'Last name', email: 'Email', phone: 'Phone (optional)', submit: 'Request reservation', sending: 'Sending …', emailNote: 'We’ll email you a confirmation link. Your table is only reserved once you click it.', pending: 'Almost there. Check your inbox.', pendingDetail: 'Please confirm your reservation using the link in our email. Check your spam folder too. Your table is only held temporarily until you confirm.', another: 'Make another reservation', summary: 'Your selection', selectTime: 'Please choose a start time.', configError: 'Booking is currently unavailable. Please try again or contact the team at the venue.', loadError: 'This view could not be loaded.', bookingError: 'Your reservation request could not be sent.', login: 'Team sign in', loginIntro: 'A clear view of reservations and your venue.', username: 'Username', password: 'Password', signIn: 'Sign in', signOut: 'Sign out', loginError: 'Sign in failed. Check your credentials.', back: 'Back to booking', timetable: 'Day overview', settings: 'Settings', room: 'Room plan', admin: 'Administration', cashier: 'Cashier', noReservations: 'No reservations for this day.', refresh: 'Refresh', pendingStatus: 'Pending', confirmedStatus: 'Confirmed', cancelledStatus: 'Cancelled', details: 'Reservation details', close: 'Close', start: 'Start', end: 'End', status: 'Status', move: 'Move reservation', saveMove: 'Save change', cancel: 'Cancel reservation', delete: 'Permanently delete', cancelConfirm: 'Really cancel this reservation?', deleteConfirm: 'Permanently delete this reservation? This cannot be undone.', moveConfirm: 'Move this reservation to the selected time and table?', save: 'Save changes', saving: 'Saving …', saved: 'Changes saved.', actionError: 'The change could not be saved.', venue: 'Venue name', timezone: 'Time zone', opening: 'Opening hours', openingHelp: 'A closing time at or before opening means the venue closes on the following day.', open: 'From', until: 'Until', durations: 'Playing times (minutes, separated by commas)', interval: 'Start-time interval (minutes)', hold: 'Confirmation window (minutes)', bookingDays: 'Book ahead (days)', timezoneHelp: 'Enter your venue’s time zone, e.g. Europe/Berlin for Germany.', roomHelp: 'Design your room with tables, walls and windows. Changes are published only when you save.', settingsInvalid: 'Enter valid positive whole numbers, at least one playing time, and a valid time zone.', footer: 'Great games start with an open table.', step: 'Step', public: 'Online booking', free: 'available start times', chosenDay: 'Selected day', staffOnly: 'Protected team area', noTables: 'No tables have been set up yet. Please contact the team.', readOnly: 'Cashier view · Only administrators can change reservations.', sessionError: 'Your session could not be checked. Please sign in again.', confirmation: 'Reservation', selected: 'Selected', roomSaveNote: 'The room plan is saved together with the settings.', allTables: 'All tables', calendarRetry: 'Reload availability for this day', emptyMap: 'No tables set up.', range: 'Bookable until', from: 'from', durationInvalid: 'Please choose a valid playing time.', missingTable: 'Table no longer exists', openBooking: 'Go to booking', occupied: 'Occupied', overnight: 'Next day', reservationId: 'Booking reference', localTime: 'Venue time:', dateOutside: 'Please choose a day within the booking window.',
  },
};

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, { ...init, credentials: 'same-origin', headers: { ...(init?.body ? { 'Content-Type': 'application/json' } : {}), ...init?.headers } });
  const data = await response.json().catch(() => null);
  if (!response.ok) throw new CustomerRequestError(response.status, data?.error || `HTTP ${response.status}`);
  return data as T;
}
function errorMessage(error: unknown) { return error instanceof Error ? error.message : String(error); }
function nowIn(zone: string) { return DateTime.now().setZone(zone).startOf('day'); }
function formatTime(value: string, zone: string, locale: Locale) { return DateTime.fromISO(value, { zone }).setLocale(locale).toFormat('HH:mm'); }
function formatDay(value: string, locale: Locale) { return DateTime.fromISO(value).setLocale(locale).toFormat('cccc, dd LLLL yyyy'); }
function formatZone(value: string, zone: string, locale: Locale) { return DateTime.fromISO(value, { zone }).setLocale(locale).toFormat('ZZZZZ (ZZ)'); }
function FieldError({ title, detail }: { title: string; detail?: string }) { return <div className="notice error" role="alert"><strong>{title}</strong>{detail && <span>{detail}</span>}</div>; }
function Step({ n, title }: { n: number; title: string }) { return <h3 className="step-title"><span>{String(n).padStart(2, '0')}</span>{title}</h3>; }

export default function CueFlow({ initialMode = 'booking' }: { initialMode?: 'booking' | 'confirmation' }) {
  const [locale, setLocale] = useState<Locale>('de');
  const [config, setConfig] = useState<PublicConfig | null>(null);
  const [configError, setConfigError] = useState<unknown>(null);
  const [loading, setLoading] = useState(true);
  const [mode, setMode] = useState<'booking' | 'confirmation' | 'team' | 'privacy' | 'imprint'>(initialMode);
  const [role, setRole] = useState<Role>(null);
  const [sessionLoading, setSessionLoading] = useState(true);
  const [logoutError, setLogoutError] = useState('');
  const [logoutBusy, setLogoutBusy] = useState(false);
  const t = words[locale];
  const venueName = config?.settings.venueName ?? 'CueFlow';
  const pageTitle = mode === 'confirmation' ? locale === 'de' ? 'Reservierungsbestätigung' : 'Reservation confirmation' : mode === 'privacy' ? locale === 'de' ? 'Datenschutz' : 'Privacy' : mode === 'imprint' ? locale === 'de' ? 'Impressum' : 'Legal notice' : mode === 'booking' ? t.reserve : role === 'cashier' ? t.cashier : t.admin;
  useEffect(() => { document.title = `${venueName} — ${pageTitle}`; }, [venueName, pageTitle]);
  useEffect(() => {
    const icon = document.querySelector<HTMLLinkElement>('link[rel="icon"]');
    if (icon) icon.href = config?.logo || '/cueflow.png';
  }, [config?.logo]);
  useEffect(() => {
    try { const saved = localStorage.getItem('cueflow-language'); if (saved === 'en' || saved === 'de') setLocale(saved); } catch { /* Storage may be disabled. */ }
    const syncMode = () => setMode(window.location.hash === '#team' ? 'team' : window.location.hash === '#datenschutz' ? 'privacy' : window.location.hash === '#impressum' ? 'imprint' : initialMode);
    syncMode();
    window.addEventListener('hashchange', syncMode);
    const controller = new AbortController();
    request<{ role: Role }>('/api/auth/session', { signal: controller.signal }).then(data => setRole(data.role)).catch(() => setRole(null)).finally(() => setSessionLoading(false));
    return () => { controller.abort(); window.removeEventListener('hashchange', syncMode); };
  }, [initialMode]);
  useEffect(() => { document.documentElement.lang = locale; try { localStorage.setItem('cueflow-language', locale); } catch { /* Storage is optional. */ } }, [locale]);
  const loadConfig = useCallback(async (signal?: AbortSignal) => {
    setLoading(true); setConfigError(null);
    try { const next = await request<PublicConfig>('/api/config', { signal, cache: 'no-store' }); if (!signal?.aborted) setConfig(next); }
    catch (error) { if (!signal?.aborted) setConfigError(error); }
    finally { if (!signal?.aborted) setLoading(false); }
  }, []);
  useEffect(() => {
    let controller: AbortController;
    const refresh = () => { controller?.abort(); controller = new AbortController(); void loadConfig(controller.signal); };
    const visible = () => { if (document.visibilityState === 'visible') refresh(); };
    refresh();
    if (mode !== 'team') { window.addEventListener('focus', visible); document.addEventListener('visibilitychange', visible); }
    return () => { controller.abort(); window.removeEventListener('focus', visible); document.removeEventListener('visibilitychange', visible); };
  }, [loadConfig, mode]);
  function navigate(next: 'booking' | 'team') { if (initialMode === 'confirmation') { window.location.assign(next === 'team' ? '/#team' : '/'); return; } setMode(next); window.history.replaceState(null, '', `${window.location.pathname}${window.location.search}${next === 'team' ? '#team' : ''}`); }
  async function logout() {
    setLogoutError(''); setLogoutBusy(true);
    try { await request('/api/auth/logout', { method: 'POST' }); setRole(null); }
    catch (error) { setLogoutError(errorMessage(error)); }
    finally { setLogoutBusy(false); }
  }
  return <div className={`light-surface ${mode === 'booking' || mode === 'confirmation' ? 'public-booking' : 'staff-page'}`}>
    <header className="site-header"><div className="header-brand"><a className="brand" href="/" aria-label={venueName} onClick={e => { e.preventDefault(); navigate('booking'); }}><img src={config?.logo || '/cueflow.png'} alt="" width="68" height="68" /><span>{venueName}</span></a><h1 className="header-subtitle">{pageTitle}</h1></div><nav aria-label={locale === 'de' ? 'Sprache' : 'Language'}><div className="language-switch"><button type="button" lang="de" aria-pressed={locale === 'de'} onClick={() => setLocale('de')}>DE</button><span>/</span><button type="button" lang="en" aria-pressed={locale === 'en'} onClick={() => setLocale('en')}>EN</button></div>{mode === 'team' && role && <button className="button secondary small" type="button" disabled={logoutBusy} onClick={() => void logout()}>{logoutBusy ? t.loading : t.signOut}</button>}</nav></header>
    <main>
      {mode === 'team' && logoutError && <div className="content-shell"><FieldError title={t.actionError} detail={logoutError} /></div>}
      {loading && !config ? <div className="loading-panel" role="status"><span className="spinner" />{t.loading}</div> : configError ? <section className="content-shell"><FieldError title={t.configError} detail={customerErrorMessage(configError, locale)} /><button className="button primary" type="button" onClick={() => void loadConfig()}>{t.retry}</button></section> : config && (mode === 'privacy' || mode === 'imprint' ? <LegalDocument config={config} kind={mode} locale={locale} /> : mode === 'confirmation' ? <ReservationConfirmationPage locale={locale} onLocale={setLocale} /> : mode === 'booking' ? <Booking config={config} locale={locale} /> : sessionLoading ? <div className="loading-panel" role="status">{t.loading}</div> : role ? <Management config={config} setConfig={setConfig} role={role} locale={locale} /> : <Login locale={locale} onLogin={setRole} />)}
    </main>
    <footer className="site-footer"><a className="footer-github" href="https://github.com/Rocket-Quack/CueFlow" target="_blank" rel="noopener noreferrer" aria-label={locale === 'de' ? 'CueFlow auf GitHub (öffnet in neuem Tab)' : 'CueFlow on GitHub (opens in a new tab)'}><svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 .3a12 12 0 0 0-3.8 23.4c.6.1.8-.3.8-.6v-2.2c-3.3.7-4-1.4-4-1.4-.5-1.4-1.3-1.8-1.3-1.8-1.1-.7.1-.7.1-.7 1.2.1 1.8 1.2 1.8 1.2 1.1 1.8 2.8 1.3 3.5 1 .1-.8.4-1.3.8-1.6-2.7-.3-5.5-1.3-5.5-5.9 0-1.3.5-2.4 1.2-3.2-.1-.3-.5-1.5.1-3.2 0 0 1-.3 3.3 1.2a11.5 11.5 0 0 1 6 0C17.3 5 18.3 5.3 18.3 5.3c.6 1.7.2 2.9.1 3.2.8.8 1.2 1.9 1.2 3.2 0 4.6-2.8 5.6-5.5 5.9.4.4.8 1.1.8 2.2v3.3c0 .3.2.7.8.6A12 12 0 0 0 12 .3Z" /></svg><span>CueFlow <small>GitHub ↗</small></span></a><nav aria-label={locale === 'de' ? 'Rechtliche Informationen' : 'Legal information'}><a href={initialMode === 'confirmation' ? '/#datenschutz' : '#datenschutz'}>{locale === 'de' ? 'Datenschutz' : 'Privacy'}</a><a href={initialMode === 'confirmation' ? '/#impressum' : '#impressum'}>{locale === 'de' ? 'Impressum' : 'Legal notice'}</a>{mode !== 'booking' && mode !== 'confirmation' && <button type="button" className="text-button" onClick={() => navigate('booking')}>{t.back} <span aria-hidden="true">↗</span></button>}</nav></footer>
  </div>;
}

function Booking({ config, locale }: { config: PublicConfig; locale: Locale }) {
  const t = words[locale]; const zone = config.settings.timezone;
  const today = nowIn(zone).toISODate()!;
  const lastDate = nowIn(zone).plus({ days: Math.max(0, config.settings.bookingDays - 1) }).toISODate()!;
  const [date, setDate] = useState(today);
  const [month, setMonthValue] = useState(today.slice(0, 7));
  const [duration, setDuration] = useState(config.settings.durations[0] || 60);
  const [days, setDays] = useState<Record<string, DayResult>>({});
  const [calendarLoading, setCalendarLoading] = useState(false);
  const [retry, setRetry] = useState(0);
  const [start, setStart] = useState('');
  const [tableId, setTableId] = useState('');
  const [pickMap, setPickMap] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [pending, setPending] = useState<{ id: string; start: string; end: string; tableName: string; expiresAt: string } | null>(null);
  const [holdExpired, setHoldExpired] = useState(false);
  useEffect(() => {
    if (!pending) return;
    const remaining = Date.parse(pending.expiresAt) - Date.now();
    setHoldExpired(remaining <= 0);
    const timer = window.setTimeout(() => setHoldExpired(true), Math.max(0, remaining));
    return () => window.clearTimeout(timer);
  }, [pending]);
  const monthDate = DateTime.fromISO(`${month}-01`);
  const dayKeys = useMemo(() => Array.from({ length: monthDate.daysInMonth || 30 }, (_, i) => monthDate.plus({ days: i }).toISODate()!), [month]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const controller = new AbortController(); let cancelled = false;
    setDays({}); setCalendarLoading(true); setStart(''); setTableId('');
    const queue = dayKeys.filter(day => day >= today && day <= lastDate);
    async function worker() {
      while (queue.length && !cancelled) {
        const day = queue.shift()!;
        try {
          const result = await request<{ slots: Slot[] }>(`/api/availability?date=${day}&duration=${duration}`, { signal: controller.signal });
          if (!cancelled) setDays(prev => ({ ...prev, [day]: { slots: result.slots.filter(s => s.tableIds.length > 0) } }));
        } catch (e) { if (!cancelled) setDays(prev => ({ ...prev, [day]: { slots: [], error: e } })); }
      }
    }
    void Promise.all(Array.from({ length: Math.min(4, queue.length) }, worker)).finally(() => { if (!cancelled) setCalendarLoading(false); });
    return () => { cancelled = true; controller.abort(); };
  }, [dayKeys, duration, retry, today, lastDate]);
  function setMonth(next: string) {
    const first = `${next}-01`;
    setMonthValue(next);
    setDate(first < today ? today : first);
    setStart('');
    setTableId('');
    setError('');
  }
  const selectedDay = days[date];
  const selectedClosure = closureForDate(date, config.settings);
  const slot = selectedDay?.slots.find(s => s.start === start);
  const weekdays = Array.from({ length: 7 }, (_, i) => DateTime.fromISO('2024-01-01').plus({ days: i }).setLocale(locale).toFormat('ccc'));
  function chooseDay(day: string) { setDate(day); setStart(''); setTableId(''); setError(''); if (days[day]?.error) setRetry(x => x + 1); }
  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault(); if (!slot) { setError(t.selectTime); return; }
    const form = new FormData(event.currentTarget); setError(''); setSubmitting(true);
    try {
      const result = await request<{ id: string; start: string; end: string; tableName: string; expiresAt: string }>('/api/reservations', { method: 'POST', body: JSON.stringify({ date, start: slot.start, duration, ...(tableId ? { tableId } : {}), firstName: String(form.get('firstName')).trim(), lastName: String(form.get('lastName')).trim(), email: String(form.get('email')).trim(), phone: String(form.get('phone') || '').trim(), locale }) });
      setPending(result);
    } catch (e) { setError(e); setRetry(x => x + 1); } finally { setSubmitting(false); }
  }
  if (pending) return <section className="pending-panel content-shell" id="booking"><div className="mail-icon" aria-hidden="true">✉</div><span className="eyebrow">{t.confirmation}</span><h2>{t.pending}</h2><p>{t.pendingDetail}</p><div className="pending-summary">{formatDay(DateTime.fromISO(pending.start, { zone }).toISODate()!, locale)}<br /><strong>{formatTime(pending.start, zone, locale)} – {formatTime(pending.end, zone, locale)}</strong><br />{pending.tableName}</div><p className="hint">{t.reservationId}: {pending.id}</p><p className={`notice ${holdExpired ? 'error' : ''}`} role="status">{holdExpired ? locale === 'de' ? 'Die Bestätigungsfrist ist abgelaufen. Wenn du nicht rechtzeitig bestätigt hast, buche bitte erneut. Ein Kalendereintrag reserviert keinen Tisch.' : 'The confirmation deadline has passed. If you did not confirm in time, please book again. A calendar entry does not reserve a table.' : locale === 'de' ? `Bestätige deine Anfrage über den Link in deiner E-Mail bis ${formatDay(DateTime.fromISO(pending.expiresAt, { zone }).toISODate()!, locale)}, ${formatTime(pending.expiresAt, zone, locale)} (${formatZone(pending.expiresAt, zone, locale)}). Erst dann ist dein Tisch fest reserviert.` : `Confirm your request using the link in your email by ${formatDay(DateTime.fromISO(pending.expiresAt, { zone }).toISODate()!, locale)}, ${formatTime(pending.expiresAt, zone, locale)} (${formatZone(pending.expiresAt, zone, locale)}). Your table is only reserved once you confirm.`}</p>{!holdExpired && <CalendarActions locale={locale} event={{ id: pending.id, title: `${config.settings.venueName} · ${locale === 'de' ? 'Billard · Bitte per E-Mail bestätigen' : 'Billiards · Please confirm by email'}`, location: config.settings.venueName, start: pending.start, end: pending.end, description: locale === 'de' ? `Buchungsanfrage für ${pending.tableName}. Bestätige deine Buchung rechtzeitig über den Link in deiner E-Mail. Ein Kalendereintrag reserviert keinen Tisch und wird bei Ablauf, Stornierung oder Verschiebung nicht automatisch aktualisiert.` : `Booking request for ${pending.tableName}. Confirm your booking before the deadline using the link in your email. A calendar entry does not reserve a table or update automatically after expiry, cancellation or rescheduling.` }} />}</section>;
  return <section id="booking" className="booking-section content-shell">
    <form onSubmit={submit} className="booking-layout"><div className="booking-main"><div className="booking-first"><section className="calendar-section"><Step n={1} title={t.date} /><div className="calendar"><div className="calendar-heading"><button type="button" className="icon-button" aria-label={t.previous} disabled={month <= today.slice(0, 7)} onClick={() => setMonth(monthDate.minus({ months: 1 }).toFormat('yyyy-MM'))}>‹</button><h4>{monthDate.setLocale(locale).toFormat('LLLL yyyy')}</h4><button type="button" className="icon-button" aria-label={t.next} disabled={month >= lastDate.slice(0, 7)} onClick={() => setMonth(monthDate.plus({ months: 1 }).toFormat('yyyy-MM'))}>›</button></div><div className="calendar-grid">{weekdays.map((day, i) => <span className="weekday" key={i}>{day}</span>)}{Array.from({ length: monthDate.weekday - 1 }, (_, i) => <span key={`blank-${i}`} />)}{dayKeys.map(day => {
      const result = days[day];
      const disabled = day < today || day > lastDate;
      const closure = closureForDate(day, config.settings);
      const closed = Boolean(closure) || config.settings.openingHours.find(h => h.day === DateTime.fromISO(day).weekday % 7)?.closed;
      const full = !disabled && !closed && result && !result.error && result.slots.length === 0;
      const status = closed ? `${t.closed}${closure?.note ? `: ${closure.note}` : ''}` : !result ? t.loading : result.error ? t.loadError : result.slots.length ? `${result.slots.length} ${t.free}` : t.full;
      return <button key={day} type="button" disabled={disabled} aria-pressed={date === day} aria-label={`${formatDay(day, locale)}${!disabled ? `, ${status}` : ''}`} className={`calendar-day ${date === day ? 'selected' : ''} ${day === today ? 'today' : ''} ${full ? 'fully-booked' : ''}`} onClick={() => chooseDay(day)}><span>{Number(day.slice(-2))}</span>{!disabled && <i aria-hidden="true" className={`day-dot ${closed ? 'closed' : !result ? 'checking' : result.error ? 'failed' : result.slots.length ? 'available' : 'unavailable'}`} />}</button>;
    })}</div><div className="calendar-legend"><span><i className="dot available" />{t.available}</span><span><i className="dot unavailable" />{t.full}</span><span><i className="dot closed" />{t.closed}</span></div></div><p className="hint calendar-status" aria-live="polite">{calendarLoading ? t.calendarLoading : Object.values(days).some(d => d.error) ? t.calendarError : `${t.range} ${DateTime.fromISO(lastDate).setLocale(locale).toLocaleString(DateTime.DATE_MED)}`}</p></section>
    <section className="time-section"><Step n={2} title={t.time} /><label className="duration-label" htmlFor="duration">{t.duration}</label><div className="duration-options" role="group" aria-label={t.duration}>{config.settings.durations.map(value => <button key={value} type="button" aria-pressed={value === duration} className={value === duration ? 'selected' : ''} onClick={() => { setDuration(value); setError(''); }}>{value} <span>{t.minutes}</span></button>)}</div><div className="day-caption">{formatDay(date, locale)}</div>{selectedClosure ? <p className="empty-state">{t.closed}{selectedClosure.note && <> · {selectedClosure.note}</>}</p> : !selectedDay ? <div className="inline-loading" role="status"><span className="spinner" />{t.loading}</div> : selectedDay.error ? <><FieldError title={t.loadError} detail={customerErrorMessage(selectedDay.error, locale)} /><button type="button" className="text-button" onClick={() => setRetry(x => x + 1)}>{t.retry}</button></> : !selectedDay.slots.length ? <p className="empty-state">{t.noSlots}</p> : <div className="time-grid">{selectedDay.slots.map(s => <button key={s.start} type="button" aria-pressed={start === s.start} className={start === s.start ? 'selected' : ''} onClick={() => { setStart(s.start); setTableId(''); setError(''); }}>{formatTime(s.start, zone, locale)}{DateTime.fromISO(s.start, { zone }).toISODate() !== date && <small>{t.overnight}</small>}</button>)}</div>}<p className="hint">{t.localTime} {formatZone(date, zone, locale)}</p></section></div>
    <section className="booking-table"><Step n={3} title={t.table} /><div className="table-options"><button type="button" className={!pickMap ? 'table-choice selected' : 'table-choice'} aria-pressed={!pickMap} onClick={() => { setPickMap(false); setTableId(''); }}><span className="choice-symbol" aria-hidden="true">✦</span><span><strong>{t.any}</strong><small>{t.anyHelp}</small></span><i className="radio-indicator" /></button><button type="button" className={pickMap ? 'table-choice selected' : 'table-choice'} aria-pressed={pickMap} onClick={() => setPickMap(true)}><span className="choice-symbol" aria-hidden="true">▤</span><span><strong>{t.map}</strong><small>{config.tables.filter(table => table.active).length} {locale === 'de' ? 'Tische im Raum' : 'tables in the room'}</small></span><i className="radio-indicator" /></button></div>{pickMap && <><p className="hint">{!slot ? t.selectTime : tableId ? config.tables.find(table => table.id === tableId)?.name : t.anyHelp}</p>{config.tables.length ? <RoomMap tables={config.tables} features={config.features} room={config.room} locale={locale} selected={tableId} available={slot?.tableIds || []} onSelect={setTableId} /> : <p className="empty-state">{t.noTables}</p>}</>}</section>
    <section className="booking-contact"><Step n={4} title={t.contact} /><div className="form-grid"><label>{t.firstName}<input name="firstName" autoComplete="given-name" required maxLength={80} /></label><label>{t.lastName}<input name="lastName" autoComplete="family-name" required maxLength={80} /></label><label>{t.email}<input name="email" type="email" autoComplete="email" required maxLength={254} pattern={'[^\\s@<>]+@[^\\s@<>]+\\.[^\\s@<>]+'} title={locale === 'de' ? 'Bitte gib eine vollständige E-Mail-Adresse ein, z. B. name@beispiel.de.' : 'Enter a complete email address, such as name@example.com.'} /></label><label>{t.phone}<input name="phone" type="tel" autoComplete="tel" maxLength={40} pattern={'[+\\d\\s\\(\\).\\/\\-]{5,40}'} title={locale === 'de' ? 'Mindestens 5 Zeichen: Ziffern, Leerzeichen und + ( ) . / - sind erlaubt.' : 'Use at least 5 characters: numbers, spaces and + ( ) . / - are allowed.'} /></label></div><p className="hint booking-privacy">{locale === 'de' ? 'Wie wir deine Reservierungsdaten verarbeiten, erfährst du in unserer ' : 'Read how we process your reservation details in our '}<a href="#datenschutz">{locale === 'de' ? 'Datenschutzerklärung' : 'privacy notice'}</a>.</p></section></div>
    <aside className="booking-summary"><div className="summary-topline"><span className="eyebrow">{t.summary}</span><span aria-hidden="true">↗</span></div><h3>{config.settings.venueName}</h3><div className="summary-rule" /><dl><div><dt>{t.date}</dt><dd>{DateTime.fromISO(date).setLocale(locale).toFormat('ccc, dd LLL yyyy')}</dd></div><div><dt>{t.start}</dt><dd>{start ? formatTime(start, zone, locale) : '—'}</dd></div><div><dt>{t.duration}</dt><dd>{duration} {t.minutes}</dd></div><div><dt>{t.table}</dt><dd>{tableId ? config.tables.find(table => table.id === tableId)?.name : t.any}</dd></div>{slot && <div><dt>{t.end}</dt><dd>{formatTime(slot.end, zone, locale)}</dd></div>}</dl><div className="summary-rule" /><p className="email-note"><span aria-hidden="true">✉</span>{t.emailNote}</p>{Boolean(error) && <FieldError title={t.bookingError} detail={error === t.selectTime ? t.selectTime : customerErrorMessage(error, locale)} />}<button type="submit" className="button primary booking-submit" disabled={submitting || !slot || !config.tables.some(table => table.active)}>{submitting ? t.sending : t.submit}<span aria-hidden="true">↗</span></button></aside></form>
  </section>;
}

function Login({ locale, onLogin }: { locale: Locale; onLogin: (role: Role) => void }) {
  const t = words[locale]; const [error, setError] = useState(''); const [busy, setBusy] = useState(false);
  const [proof, setProof] = useState<{ locale: Locale; payload: string } | null>(null);
  const [captchaRevision, setCaptchaRevision] = useState(0);
  const submitting = useRef(false);
  const onProofChange = useCallback((payload: string | null) => setProof(payload ? { locale, payload } : null), [locale]);
  const verified = proof?.locale === locale && Boolean(proof.payload);
  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting.current || !verified || !proof) return;
    const data = new FormData(event.currentTarget);
    submitting.current = true; setError(''); setBusy(true); setProof(null);
    try { const response = await request<{ role: Role }>('/api/auth/login', { method: 'POST', body: JSON.stringify({ username: data.get('username'), password: data.get('password'), altcha: proof.payload }) }); onLogin(response.role); } catch (e) { setError(e instanceof CustomerRequestError && e.status === 400 ? locale === 'de' ? 'Bitte wiederhole die Sicherheitsprüfung und melde dich erneut an.' : 'Please complete the security check again, then sign in.' : e instanceof CustomerRequestError && e.status === 401 ? t.loginError : customerErrorMessage(e, locale)); } finally { submitting.current = false; setBusy(false); setProof(null); setCaptchaRevision(value => value + 1); }
  }
  return <section className="login-panel"><span className="eyebrow">CUEFLOW TEAM</span><h1>{t.login}</h1><p>{t.loginIntro}</p><form onSubmit={submit}><label>{t.username}<input name="username" autoComplete="username" required /></label><label>{t.password}<input type="password" name="password" autoComplete="current-password" required /></label><Altcha key={`${locale}-${captchaRevision}`} locale={locale} disabled={busy} onProofChange={onProofChange} />{error && <FieldError title={locale === 'de' ? 'Anmeldung nicht möglich' : 'Unable to sign in'} detail={error} />}<button className="button primary" disabled={busy || !verified}>{busy ? t.loading : t.signIn}<span aria-hidden="true">↗</span></button></form></section>;
}

function Management({ config, setConfig, role, locale }: { config: PublicConfig; setConfig: (config: PublicConfig) => void; role: NonNullable<Role>; locale: Locale }) {
  const t = words[locale]; const [tab, setTab] = useState<'day' | 'settings' | 'room'>('day');
  return <section className="management content-shell"><div className="management-tabs" role="tablist" aria-label={t.management}><button type="button" role="tab" aria-selected={tab === 'day'} onClick={() => setTab('day')}>{t.timetable}</button>{role === 'admin' && <><button type="button" role="tab" aria-selected={tab === 'settings'} onClick={() => setTab('settings')}>{t.settings}</button><button type="button" role="tab" aria-selected={tab === 'room'} onClick={() => setTab('room')}>{t.room}</button></>}</div>{tab === 'day' ? <Timetable config={config} role={role} locale={locale} /> : role === 'admin' && <><SettingsEditor key={config.settings.venueName + config.settings.timezone} config={config} onSave={setConfig} locale={locale} roomOnly={tab === 'room'} />{tab === 'settings' && <SmtpSettings locale={locale} />}</>}</section>;
}

function Timetable({ config, role, locale }: { config: PublicConfig; role: NonNullable<Role>; locale: Locale }) {
  const t = words[locale]; const zone = config.settings.timezone;
  const [date, setDate] = useState(nowIn(zone).toISODate()!);
  const [reservations, setReservations] = useState<Reservation[]>([]);
  const [loading, setLoading] = useState(true); const [error, setError] = useState(''); const [revision, setRevision] = useState(0); const [selected, setSelected] = useState<Reservation | null>(null);
  const [adding, setAdding] = useState(false);
  const [created, setCreated] = useState(false);
  useEffect(() => {
    const controller = new AbortController(); setLoading(true); setError(''); setSelected(null);
    request<{ reservations: Reservation[] }>(`/api/admin/reservations?date=${date}`, { signal: controller.signal }).then(data => { setReservations(data.reservations); }).catch(e => { if (!controller.signal.aborted) { setError(errorMessage(e)); setReservations([]); } }).finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [date, revision]);
  const day = DateTime.fromISO(date, { zone });
  const opening = serviceWindow(date, config.settings);
  let laneStart = opening?.open ?? day.plus({ hours: 8 });
  let laneEnd = opening?.close ?? day.plus({ days: 1 });
  if (laneEnd <= laneStart) laneEnd = laneEnd.plus({ days: 1 });
  const active = reservations.filter(r => r.status !== 'cancelled');
  for (const r of active) { const start = DateTime.fromISO(r.start, { zone }); const end = DateTime.fromISO(r.end, { zone }); if (start < laneStart) laneStart = start.startOf('hour'); if (end > laneEnd) laneEnd = end.plus({ minutes: 59 }).startOf('hour'); }
  const totalMinutes = Math.max(60, laneEnd.diff(laneStart, 'minutes').minutes);
  const hours = Array.from({ length: Math.ceil(totalMinutes / 60) + 1 }, (_, i) => laneStart.plus({ hours: i }));
  const statusLabel = (status: Reservation['status']) => status === 'pending' ? t.pendingStatus : status === 'confirmed' ? t.confirmedStatus : t.cancelledStatus;
  const tableRows = [...config.tables];
  for (const r of reservations) if (!tableRows.some(table => table.id === r.tableId)) tableRows.push({ id: r.tableId, name: t.missingTable, active: false, x: 0, y: 0, width: 1, height: 1, rotation: 0 });
  return <div role="tabpanel"><div className="day-toolbar"><div className="day-controls"><button type="button" className="icon-button" aria-label={locale === 'de' ? 'Vorheriger Tag' : 'Previous day'} onClick={() => { setDate(day.minus({ days: 1 }).toISODate()!); setCreated(false); }}>‹</button><label className="sr-only" htmlFor="admin-date">{t.date}</label><input id="admin-date" type="date" value={date} onChange={e => { if (e.target.value) { setDate(e.target.value); setCreated(false); } }} /><button type="button" className="icon-button" aria-label={locale === 'de' ? 'Nächster Tag' : 'Next day'} onClick={() => { setDate(day.plus({ days: 1 }).toISODate()!); setCreated(false); }}>›</button><button type="button" className="button secondary small" onClick={() => setDate(nowIn(zone).toISODate()!)}>{t.today}</button></div><div className="day-actions"><button type="button" className="button primary small" onClick={() => { setAdding(true); setCreated(false); }}>{locale === 'de' ? '+ Reservierung hinzufügen' : '+ Add reservation'}</button><button type="button" className="text-button" onClick={() => setRevision(x => x + 1)} disabled={loading}>{loading ? t.loading : `↻ ${t.refresh}`}</button></div></div><div className="timetable-heading"><h2>{formatDay(date, locale)}</h2><span className="pill">{reservations.length} {locale === 'de' ? 'Reservierungen' : 'reservations'}</span></div>{role === 'cashier' && <p className="hint">{locale === 'de' ? 'Kassenansicht · Reservierungen können hinzugefügt werden. Bestehende Buchungen ändern oder löschen darf nur die Administration.' : 'Cashier view · You can add reservations. Only administrators can change or delete existing bookings.'}</p>}{closureForDate(date, config.settings) && <p className="notice">{t.closed} · {closureForDate(date, config.settings)?.note || (locale === 'de' ? 'Ausnahmsweise geschlossen' : 'Exceptional closure')}</p>}{created && <p className="notice success" role="status">{locale === 'de' ? 'Reservierung angelegt und bestätigt.' : 'Reservation created and confirmed.'}</p>}{error && <FieldError title={t.loadError} detail={error} />}
    {loading ? <div className="loading-panel" role="status"><span className="spinner" />{t.loading}</div> : !error && <><div className="timetable-scroll"><div className="timetable" style={{ minWidth: Math.max(800, hours.length * 65) }}><div className="timeline-head"><div className="table-row-label">{t.table}</div><div className="time-lane">{hours.map((hour, i) => <span key={i} style={{ left: `${i * 60 / totalMinutes * 100}%` }}>{hour.toFormat('HH:mm')}{hour.toISODate() !== date && <small>+1</small>}</span>)}</div></div>{tableRows.map(table => <div className="timeline-row" key={table.id}><div className="table-row-label"><span className="table-icon" aria-hidden="true">▰</span>{table.name}</div><div className="time-lane">{hours.map((_, i) => <i className="lane-line" key={i} style={{ left: `${i * 60 / totalMinutes * 100}%` }} />)}{active.filter(r => r.tableId === table.id).map(r => { const left = DateTime.fromISO(r.start, { zone }).diff(laneStart, 'minutes').minutes / totalMinutes * 100; const width = DateTime.fromISO(r.end).diff(DateTime.fromISO(r.start), 'minutes').minutes / totalMinutes * 100; return <button type="button" key={r.id} className={`reservation-block ${r.status}`} style={{ left: `${left}%`, width: `${width}%` }} title={`${r.firstName} ${r.lastName} · ${formatTime(r.start, zone, locale)}–${formatTime(r.end, zone, locale)} · ${statusLabel(r.status)}`} onClick={() => setSelected(r)}><strong>{r.firstName} {r.lastName}</strong><span>{formatTime(r.start, zone, locale)} – {formatTime(r.end, zone, locale)}</span></button>; })}</div></div>)}</div></div><div className="map-legend"><span><i className="dot available" />{t.confirmedStatus}</span><span><i className="dot chosen" />{t.pendingStatus}</span></div><p className="hint">{t.localTime} {formatZone(date, zone, locale)}</p>{!reservations.length ? <p className="empty-state">{t.noReservations}</p> : <div className="reservation-list">{reservations.slice().sort((a, b) => a.start.localeCompare(b.start)).map(r => <button type="button" className="reservation-list-item" key={r.id} onClick={() => setSelected(r)}><span className="list-time">{formatTime(r.start, zone, locale)}<small>{formatTime(r.end, zone, locale)}</small></span><span className="list-name"><strong>{r.firstName} {r.lastName}</strong><small>{config.tables.find(table => table.id === r.tableId)?.name || t.missingTable}</small></span><span className={`status-badge ${r.status}`}>{statusLabel(r.status)}</span><span aria-hidden="true">↗</span></button>)}</div>}</>}
    {selected && <ReservationDialog reservation={selected} config={config} role={role} locale={locale} onClose={() => setSelected(null)} onChanged={() => { setSelected(null); setRevision(x => x + 1); }} />}
    {adding && <ManualReservationDialog config={config} locale={locale} date={date} onClose={() => setAdding(false)} onCreated={createdDate => { setDate(createdDate); setAdding(false); setCreated(true); setRevision(value => value + 1); }} />}
  </div>;
}

function ReservationDialog({ reservation: r, config, role, locale, onClose, onChanged }: { reservation: Reservation; config: PublicConfig; role: NonNullable<Role>; locale: Locale; onClose: () => void; onChanged: () => void }) {
  const t = words[locale]; const zone = config.settings.timezone;
  const [start, setStart] = useState(DateTime.fromISO(r.start, { zone }).toFormat("yyyy-MM-dd'T'HH:mm"));
  const [duration, setDuration] = useState(Math.round(DateTime.fromISO(r.end).diff(DateTime.fromISO(r.start), 'minutes').minutes));
  const [tableId, setTableId] = useState(r.tableId); const [busy, setBusy] = useState(false); const [error, setError] = useState('');
  useEffect(() => { const previous = document.activeElement as HTMLElement | null; const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && !busy) onClose(); }; document.addEventListener('keydown', onKey); const original = document.body.style.overflow; document.body.style.overflow = 'hidden'; const dialog = document.getElementById('reservation-dialog'); const focusable = () => Array.from(dialog?.querySelectorAll<HTMLElement>('button:not(:disabled), input:not(:disabled), select:not(:disabled), a[href]') || []); focusable()[0]?.focus(); const trap = (e: KeyboardEvent) => { if (e.key !== 'Tab') return; const items = focusable(); const first = items[0]; const last = items[items.length - 1]; if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last?.focus(); } else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first?.focus(); } }; document.addEventListener('keydown', trap); return () => { document.removeEventListener('keydown', onKey); document.removeEventListener('keydown', trap); document.body.style.overflow = original; previous?.focus(); }; }, [busy, onClose]);
  async function act(kind: 'move' | 'cancel' | 'delete') {
    if (!window.confirm(kind === 'move' ? t.moveConfirm : kind === 'cancel' ? t.cancelConfirm : t.deleteConfirm)) return;
    setBusy(true); setError('');
    try {
      const movedStart = DateTime.fromISO(start, { zone });
      if (kind === 'move' && (!movedStart.isValid || !Number.isInteger(duration) || duration <= 0)) throw new Error(t.settingsInvalid);
      await request(`/api/admin/reservations/${encodeURIComponent(r.id)}`, { method: kind === 'delete' ? 'DELETE' : 'PATCH', ...(kind === 'delete' ? {} : { body: JSON.stringify(kind === 'cancel' ? { status: 'cancelled' } : { start: movedStart.toISO(), duration, tableId }) }) }); onChanged();
    } catch (e) { setError(errorMessage(e)); } finally { setBusy(false); }
  }
  return <div className="dialog-backdrop" onClick={e => { if (e.target === e.currentTarget && !busy) onClose(); }}>
    <section id="reservation-dialog" className="dialog" role="dialog" aria-modal="true" aria-labelledby="reservation-title">
      <div className="dialog-heading"><span className="eyebrow">{t.details}</span><button className="icon-button" type="button" aria-label={t.close} onClick={onClose} disabled={busy}>×</button></div>
      <h2 id="reservation-title">{r.firstName} {r.lastName}</h2>
      <dl className="detail-list">
        {r.email && <div><dt>{t.email}</dt><dd><a href={`mailto:${r.email}`}>{r.email}</a></dd></div>}
        {r.phone && <div><dt>{locale === 'de' ? 'Telefon' : 'Phone'}</dt><dd><a href={`tel:${r.phone}`}>{r.phone}</a></dd></div>}
        <div><dt>{t.date}</dt><dd>{formatDay(DateTime.fromISO(r.start, { zone }).toISODate()!, locale)}</dd></div>
        <div><dt>{t.time}</dt><dd>{formatTime(r.start, zone, locale)} – {formatTime(r.end, zone, locale)}</dd></div>
        <div><dt>{t.table}</dt><dd>{config.tables.find(table => table.id === r.tableId)?.name || t.missingTable}</dd></div>
        <div><dt>{t.status}</dt><dd>{r.status === 'confirmed' ? t.confirmedStatus : r.status === 'pending' ? t.pendingStatus : t.cancelledStatus}</dd></div>
        <div><dt>{t.reservationId}</dt><dd className="id-text">{r.id}</dd></div>
      </dl>
      {role === 'admin' && <>
        <h3>{t.move}</h3>
        <form onSubmit={e => { e.preventDefault(); void act('move'); }}>
          <div className="form-grid">
            <label className="full-width">{t.start}<input type="datetime-local" value={start} onChange={e => setStart(e.target.value)} required disabled={busy || r.status === 'cancelled'} /></label>
            <label>{t.duration}
              <select value={duration} onChange={e => setDuration(Number(e.target.value))} required disabled={busy || r.status === 'cancelled'}>
                {[...new Set([...config.settings.durations, Math.round(DateTime.fromISO(r.end).diff(DateTime.fromISO(r.start), 'minutes').minutes)])].sort((a, b) => a - b).map(minutes => <option key={minutes} value={minutes}>{minutes} {t.minutes}</option>)}
              </select>
            </label>
            <label>{t.table}<select value={tableId} onChange={e => setTableId(e.target.value)} disabled={busy || r.status === 'cancelled'}>
              {!config.tables.some(table => table.id === tableId) && <option value={tableId}>{t.missingTable}</option>}
              {config.tables.filter(table => table.active || table.id === tableId).map(table => <option value={table.id} key={table.id}>{table.name}</option>)}
            </select></label>
          </div>
          {error && <FieldError title={t.actionError} detail={error} />}
          <button type="submit" className="button primary" disabled={busy || r.status === 'cancelled'}>{busy ? t.saving : t.saveMove}</button>
        </form>
        <div className="danger-zone">
          <button type="button" className="button secondary small" disabled={busy || r.status === 'cancelled'} onClick={() => void act('cancel')}>{t.cancel}</button>
          <button type="button" className="button danger small" disabled={busy} onClick={() => void act('delete')}>{t.delete}</button>
        </div>
      </>}
    </section>
  </div>;
}

function SettingsEditor({ config, onSave, locale, roomOnly }: { config: PublicConfig; onSave: (config: PublicConfig) => void; locale: Locale; roomOnly: boolean }) {
  const t = words[locale]; const [draft, setDraft] = useState<PublicConfig>(() => structuredClone(config));
  const [durationText, setDurationText] = useState(config.settings.durations.join(', ')); const [busy, setBusy] = useState(false); const [error, setError] = useState(''); const [saved, setSaved] = useState(false);
  const [logoProcessing, setLogoProcessing] = useState(false);
  const [closureConflicts, setClosureConflicts] = useState<Reservation[]>([]);
  const [acknowledgeClosures, setAcknowledgeClosures] = useState(false);
  function setting<K extends keyof PublicConfig['settings']>(key: K, value: PublicConfig['settings'][K]) { setSaved(false); setClosureConflicts([]); setAcknowledgeClosures(false); setDraft(prev => ({ ...prev, settings: { ...prev.settings, [key]: value } })); }
  async function save(event: React.FormEvent) {
    event.preventDefault(); setError(''); setSaved(false);
    const durations = [...new Set(durationText.split(',').map(s => Number(s.trim())))].sort((a, b) => a - b);
    if (!durations.length || durations.some(d => !Number.isInteger(d) || d <= 0) || [draft.settings.slotInterval, draft.settings.holdMinutes, draft.settings.bookingDays].some(n => !Number.isInteger(n) || n <= 0) || draft.settings.holdMinutes < 15 || draft.settings.holdMinutes > 30 || !DateTime.now().setZone(draft.settings.timezone).isValid) { setError(t.settingsInvalid); return; }
    setBusy(true);
    try {
      const payload = { ...draft, settings: { ...draft.settings, durations } };
      const response = await fetch('/api/admin/config', { method: 'PUT', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...payload, acknowledgeClosures }) });
      const data = await response.json();
      if (!response.ok) { setClosureConflicts(data.closureConflicts ?? []); setAcknowledgeClosures(false); throw new Error(data.error || `HTTP ${response.status}`); }
      onSave(data); setDraft(data); setClosureConflicts([]); setAcknowledgeClosures(false); setSaved(true);
    } catch (e) { setError(errorMessage(e)); } finally { setBusy(false); }
  }
  const weekdays = Array.from({ length: 7 }, (_, day) => ({ day, label: DateTime.fromISO('2024-01-07').plus({ days: day }).setLocale(locale).toFormat('cccc') }));
  return <form className="settings-form" onSubmit={save} role="tabpanel"><fieldset disabled={busy || logoProcessing} className="settings-fieldset">{!roomOnly && <><div className="settings-heading"><h2>{t.settings}</h2></div><div className="form-grid settings-basics"><label>{t.venue}<input value={draft.settings.venueName} required maxLength={100} onChange={e => setting('venueName', e.target.value)} /></label><label>{locale === 'de' ? 'Slogan (optional)' : 'Tagline (optional)'}<input value={draft.settings.venueSlogan ?? ''} maxLength={200} onChange={e => setting('venueSlogan', e.target.value)} /><small className="hint">{locale === 'de' ? 'Wird in Reservierungs-E-Mails angezeigt.' : 'Shown in reservation emails.'}</small></label><label>{t.timezone}<input value={draft.settings.timezone} required onChange={e => setting('timezone', e.target.value)} /><small className="hint">{t.timezoneHelp}</small></label><label className="full-width">{t.durations}<input value={durationText} required onChange={e => { setDurationText(e.target.value); setSaved(false); }} inputMode="text" placeholder="60, 90, 120" /></label><label>{t.interval}<input type="number" min="1" step="1" value={draft.settings.slotInterval} required onChange={e => setting('slotInterval', Number(e.target.value))} /></label><label>{t.hold}<input type="number" min="15" max="30" step="1" value={draft.settings.holdMinutes} required onChange={e => setting('holdMinutes', Number(e.target.value))} /><small className="hint">{locale === 'de' ? '15–30 Minuten. Ohne E-Mail-Bestätigung verfällt die Anfrage und der Tisch wird wieder frei. Bereits angefragte Buchungen behalten ihre ursprüngliche Frist.' : '15–30 minutes. Without email confirmation, the request expires and the table becomes available again. Existing requests keep their original deadline.'}</small></label><label>{t.bookingDays}<input type="number" min="1" step="1" value={draft.settings.bookingDays} required onChange={e => setting('bookingDays', Number(e.target.value))} /></label></div><section className="opening-section"><h3>{t.opening}</h3><p className="hint">{t.openingHelp}</p><div className="opening-hours">{weekdays.map(({ day, label }) => { const hour = draft.settings.openingHours.find(h => h.day === day) || { day, open: '12:00', close: '00:00', closed: true }; function change(patch: Partial<typeof hour>) { const all = draft.settings.openingHours.filter(h => h.day !== day); setting('openingHours', [...all, { ...hour, ...patch }].sort((a, b) => a.day - b.day)); } return <div className={`opening-row ${hour.closed ? 'is-closed' : ''}`} key={day}><strong>{label}</strong><label className="checkbox"><input type="checkbox" checked={hour.closed} onChange={e => change({ closed: e.target.checked })} />{t.closed}</label><label><span className="sr-only">{label} {t.open}</span><input type="time" required={!hour.closed} disabled={hour.closed} value={hour.open} onChange={e => change({ open: e.target.value })} /></label><span aria-hidden="true">—</span><label><span className="sr-only">{label} {t.until}</span><input type="time" required={!hour.closed} disabled={hour.closed} value={hour.close} onChange={e => change({ close: e.target.value })} /></label>{!hour.closed && hour.close <= hour.open && <small className="overnight-label">+1 {locale === 'de' ? 'Tag' : 'day'}</small>}</div>; })}</div></section></>}
    {!roomOnly && <ClosureEditor value={draft.settings.closures} locale={locale} onChange={closures => setting('closures', closures)} />}
    {!roomOnly && closureConflicts.length > 0 && <section className="closure-conflicts notice" role="alert"><h3>{locale === 'de' ? 'Bestehende Reservierungen betroffen' : 'Existing reservations affected'}</h3><p>{locale === 'de' ? 'Diese Buchungen bleiben bestehen. Bitte kläre Änderungen oder Stornierungen mit den Gästen, bevor du den Schließzeitraum veröffentlichst.' : 'These reservations will remain. Arrange any changes or cancellations with the guests before publishing the closure.'}</p><ul>{closureConflicts.map(reservation => <li key={reservation.id}>{reservation.firstName} {reservation.lastName} · {formatDay(DateTime.fromISO(reservation.start, { zone: draft.settings.timezone }).toISODate()!, locale)} · {formatTime(reservation.start, draft.settings.timezone, locale)}–{formatTime(reservation.end, draft.settings.timezone, locale)} · {draft.tables.find(table => table.id === reservation.tableId)?.name ?? reservation.tableId}</li>)}</ul><label className="checkbox"><input type="checkbox" checked={acknowledgeClosures} onChange={event => setAcknowledgeClosures(event.target.checked)} />{locale === 'de' ? 'Ich habe die betroffenen Buchungen geprüft. Schließzeit trotzdem speichern; Buchungen bleiben erhalten.' : 'I reviewed the affected bookings. Save the closure while preserving these reservations.'}</label></section>}
    {!roomOnly && <LogoEditor value={draft.logo} locale={locale} onProcessingChange={setLogoProcessing} onChange={logo => { setDraft(prev => ({ ...prev, logo })); setSaved(false); }} />}
    {!roomOnly && <LegalEditor value={draft.legal} locale={locale} onChange={legal => { setDraft(prev => ({ ...prev, legal })); setSaved(false); }} />}
    {roomOnly && <section><h2>{t.room}</h2><p className="muted">{t.roomHelp}</p><RoomMap tables={draft.tables} features={draft.features} room={draft.room} locale={locale} editable onRoomChange={room => { setDraft(prev => ({ ...prev, room })); setSaved(false); }} onChange={(tables, features) => { setDraft(prev => ({ ...prev, tables, features })); setSaved(false); }} /><p className="hint">{t.roomSaveNote}</p></section>}
    {error && <FieldError title={t.actionError} detail={error} />}{saved && <p className="notice success" role="status">{t.saved}</p>}<div className="save-bar"><button type="submit" className="button primary" disabled={busy}>{busy ? t.saving : t.save}<span aria-hidden="true">↗</span></button></div></fieldset></form>;
}
