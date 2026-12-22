'use client';

import { useEffect, useState } from 'react';
import { DateTime } from 'luxon';
import type { Locale, ReservationConfirmation } from '../lib/types';

const copy = {
  de: {
    loading: 'Deine Reservierung wird geladen …',
    confirmed: 'Deine Reservierung ist bestätigt',
    cancelled: 'Deine Reservierung wurde storniert',
    pending: 'Deine Reservierung ist noch nicht bestätigt',
    confirmedNote: 'Die Bestätigung mit deinen Buchungsdetails findest du auch in deiner E-Mail.',
    cancelledNote: 'Diese Reservierung ist storniert. Die ursprünglichen Buchungsdetails findest du auch in deiner E-Mail.',
    pendingNote: 'Bitte bestätige deine Buchung rechtzeitig über den Link in deiner E-Mail. Bei Fragen hilft dir das Team vor Ort.',
    invalid: 'Bestätigungslink nicht verfügbar',
    invalidNote: 'Dieser Link ist nicht mehr gültig. Falls du bereits bestätigt hast, findest du die Buchungsdetails in deiner E-Mail. Bei Fragen hilft dir das Team vor Ort.',
    delivery: 'Bestätigung noch nicht abgeschlossen',
    deliveryNote: 'Bitte öffne den ursprünglichen Link in deiner E-Mail vor Ablauf der Frist erneut. Klappt es weiterhin nicht, kontaktiere das Team vor Ort.',
    unavailable: 'Buchungsdetails hier nicht verfügbar',
    unavailableNote: 'Bitte schau in deiner E-Mail nach den Buchungsdetails. Wenn du wissen möchtest, ob deine Buchung bestätigt ist, kontaktiere das Team vor Ort.',
    error: 'Buchungsdetails konnten nicht geladen werden',
    errorNote: 'Bitte versuche es in einem Moment erneut.',
    retry: 'Erneut versuchen',
    another: 'Weitere Reservierung buchen',
    home: 'Zur Buchungsseite',
    details: 'Buchungsdetails',
    reference: 'Buchungsnummer',
    firstName: 'Vorname',
    lastName: 'Nachname',
    email: 'E-Mail',
    phone: 'Telefon',
    notSupplied: 'Nicht angegeben',
    table: 'Tisch',
    start: 'Beginn',
    end: 'Ende',
    duration: 'Dauer',
    minutes: 'Minuten',
    timezone: 'Zeitzone',
    status: 'Status',
    confirmedStatus: 'Bestätigt',
    cancelledStatus: 'Storniert',
    pendingStatus: 'Unbestätigt',
  },
  en: {
    loading: 'Loading your reservation …',
    confirmed: 'Your reservation is confirmed',
    cancelled: 'Your reservation has been cancelled',
    pending: 'Your reservation is not yet confirmed',
    confirmedNote: 'Your confirmation email also includes all your booking details.',
    cancelledNote: 'This reservation has been cancelled. Your email still contains the original booking details.',
    pendingNote: 'Confirm your booking before the deadline using the link in your email. Contact the team at the venue if you need help.',
    invalid: 'Confirmation link unavailable',
    invalidNote: 'This link is no longer valid. If you have already confirmed, your email contains the booking details. Contact the team at the venue if you need help.',
    delivery: 'Confirmation not yet complete',
    deliveryNote: 'Please reopen the original link in your email before the deadline. If it still does not work, contact the team at the venue.',
    unavailable: 'Booking details unavailable here',
    unavailableNote: 'Please check your email for the booking details. Contact the team at the venue if you need to check whether your booking is confirmed.',
    error: 'Booking details could not be loaded',
    errorNote: 'Please try again in a moment.',
    retry: 'Try again',
    another: 'Book another reservation',
    home: 'Back to booking',
    details: 'Booking details',
    reference: 'Booking reference',
    firstName: 'First name',
    lastName: 'Last name',
    email: 'Email',
    phone: 'Phone',
    notSupplied: 'Not supplied',
    table: 'Table',
    start: 'Start',
    end: 'End',
    duration: 'Duration',
    minutes: 'minutes',
    timezone: 'Time zone',
    status: 'Status',
    confirmedStatus: 'Confirmed',
    cancelledStatus: 'Cancelled',
    pendingStatus: 'Pending',
  },
};

type View = { kind: 'loading' | 'invalid' | 'delivery' | 'unavailable' | 'error' }
  | { kind: 'ready'; data: ReservationConfirmation };

export default function ReservationConfirmationPage({ locale, onLocale }: { locale: Locale; onLocale: (locale: Locale) => void }) {
  const [view, setView] = useState<View>({ kind: 'loading' });
  const [attempt, setAttempt] = useState(0);
  const t = copy[locale];

  useEffect(() => {
    const controller = new AbortController();
    const error = new URLSearchParams(window.location.search).get('error');
    if (error === 'invalid' || error === 'delivery') {
      setView({ kind: error });
      return () => controller.abort();
    }

    async function load() {
      try {
        const response = await fetch('/api/confirmation', { cache: 'no-store', signal: controller.signal });
        if (controller.signal.aborted) return;
        if (response.status === 401 || response.status === 404) {
          setView({ kind: 'unavailable' });
          return;
        }
        if (!response.ok) {
          setView({ kind: 'error' });
          return;
        }
        const data: ReservationConfirmation = await response.json();
        if (controller.signal.aborted) return;
        onLocale(data.reservation.locale);
        setView({ kind: 'ready', data });
      } catch {
        if (!controller.signal.aborted) setView({ kind: 'error' });
      }
    }

    // Let Strict Mode clean up its first effect before starting a request.
    queueMicrotask(() => { if (!controller.signal.aborted) void load(); });
    return () => controller.abort();
  }, [attempt, onLocale]);

  if (view.kind === 'loading') return <div className="content-shell reservation-confirmation" aria-busy="true">
    <section className="reservation-confirmation-card" role="status">
      <h1>{t.loading}</h1>
    </section>
  </div>;

  if (view.kind !== 'ready') {
    const title = t[view.kind];
    const note = t[`${view.kind}Note`];
    return <div className="content-shell reservation-confirmation">
      <section className="reservation-confirmation-card" aria-labelledby="reservation-confirmation-title">
        <div role="alert">
          <h1 id="reservation-confirmation-title">{title}</h1>
          <p className="reservation-confirmation-note">{note}</p>
        </div>
        <div className="reservation-confirmation-actions">
          {view.kind === 'error' && <button className="button primary" type="button" onClick={() => { setView({ kind: 'loading' }); setAttempt(value => value + 1); }}>{t.retry}</button>}
          <a className="button secondary" href="/">{t.home}</a>
        </div>
      </section>
    </div>;
  }

  const { reservation, tableName, timezone } = view.data;
  const start = DateTime.fromISO(reservation.start, { zone: timezone }).setLocale(locale);
  const end = DateTime.fromISO(reservation.end, { zone: timezone }).setLocale(locale);
  const duration = end.diff(start, 'minutes').minutes;
  const status = reservation.status;
  const title = status === 'confirmed' ? t.confirmed : status === 'cancelled' ? t.cancelled : t.pending;
  const note = status === 'confirmed' ? t.confirmedNote : status === 'cancelled' ? t.cancelledNote : t.pendingNote;
  const statusLabel = status === 'confirmed' ? t.confirmedStatus : status === 'cancelled' ? t.cancelledStatus : t.pendingStatus;

  return <div className="content-shell reservation-confirmation">
    <section className="reservation-confirmation-card" aria-labelledby="reservation-confirmation-title">
      <div className={`reservation-confirmation-heading ${status}`} role="status">
        {status === 'confirmed' && <span className="reservation-confirmation-check" aria-hidden="true"><svg width="28" height="28" viewBox="0 0 24 24" fill="none"><path d="m5 12 4 4L19 6" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" /></svg></span>}
        <h1 id="reservation-confirmation-title">{title}</h1>
        <p className="reservation-confirmation-note">{note}</p>
      </div>
      <h2>{t.details}</h2>
      <dl className="reservation-confirmation-details">
        <div className="reservation-confirmation-reference"><dt>{t.reference}</dt><dd>{reservation.id}</dd></div>
        <div><dt>{t.status}</dt><dd><span className={`reservation-confirmation-status ${status}`}>{statusLabel}</span></dd></div>
        <div><dt>{t.firstName}</dt><dd>{reservation.firstName}</dd></div>
        <div><dt>{t.lastName}</dt><dd>{reservation.lastName}</dd></div>
        <div><dt>{t.email}</dt><dd>{reservation.email}</dd></div>
        <div><dt>{t.phone}</dt><dd>{reservation.phone || t.notSupplied}</dd></div>
        <div><dt>{t.table}</dt><dd>{tableName}</dd></div>
        <div><dt>{t.duration}</dt><dd>{new Intl.NumberFormat(locale, { maximumFractionDigits: 2 }).format(duration)} {t.minutes}</dd></div>
        <div><dt>{t.start}</dt><dd><time dateTime={reservation.start}>{start.toFormat('cccc, dd LLLL yyyy')}<br />{start.toFormat('HH:mm')}</time></dd></div>
        <div><dt>{t.end}</dt><dd><time dateTime={reservation.end}>{end.toFormat('cccc, dd LLLL yyyy')}<br />{end.toFormat('HH:mm')}</time></dd></div>
        <div><dt>{t.timezone}</dt><dd>{start.toFormat('ZZZZZ (ZZ)')}{start.offset !== end.offset && <> → {end.toFormat('ZZZZZ (ZZ)')}</>}</dd></div>
      </dl>
      <div className="reservation-confirmation-actions"><a className="button primary" href="/">{t.another}</a></div>
    </section>
  </div>;
}
