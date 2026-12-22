'use client';

import { useEffect, useRef } from 'react';
import { createCalendarIcs, googleCalendarUrl, outlookCalendarUrl } from '../lib/calendar';
import type { CalendarEvent } from '../lib/calendar';
import type { Locale } from '../lib/types';

export default function CalendarActions({ event, locale }: { event: CalendarEvent; locale: Locale }) {
  const downloads = useRef(new Map<string, number>());
  const de = locale === 'de';

  useEffect(() => {
    const pending = downloads.current;
    return () => {
      for (const [url, timer] of pending) {
        window.clearTimeout(timer);
        URL.revokeObjectURL(url);
      }
      pending.clear();
    };
  }, []);

  function download() {
    const url = URL.createObjectURL(new Blob([createCalendarIcs(event)], { type: 'text/calendar;charset=utf-8' }));
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = 'cueflow-reservation.ics';
    document.body.appendChild(anchor);
    try {
      anchor.click();
    } finally {
      anchor.remove();
      // Do not revoke immediately: browsers may consume the download asynchronously.
      const timer = window.setTimeout(() => {
        URL.revokeObjectURL(url);
        downloads.current.delete(url);
      }, 60_000);
      downloads.current.set(url, timer);
    }
  }

  return <div className="calendar-actions" role="group" aria-label={de ? 'Zum Kalender hinzufügen' : 'Add to calendar'}>
    <div className="calendar-buttons">
      <a className="button secondary" href={googleCalendarUrl(event)} target="_blank" rel="noopener noreferrer" aria-label={de ? 'Google Kalender (öffnet einen neuen Tab)' : 'Google Calendar (opens a new tab)'}>Google {de ? 'Kalender' : 'Calendar'}</a>
      <a className="button secondary" href={outlookCalendarUrl(event)} target="_blank" rel="noopener noreferrer" aria-label={de ? 'Outlook (öffnet einen neuen Tab)' : 'Outlook (opens a new tab)'}>Outlook</a>
      <button className="button secondary" type="button" onClick={download}>{de ? 'Kalenderdatei herunterladen' : 'Download calendar file'}</button>
    </div>
    <p className="hint">{de ? 'Für Apple Kalender, Outlook und andere Kalender. Bestätige deine Buchung rechtzeitig per E-Mail. Kalendereinträge bestätigen keine Buchung und werden bei Änderungen nicht automatisch aktualisiert.' : 'For Apple Calendar, Outlook and other calendars. Confirm your booking by email before the deadline. Calendar entries do not confirm bookings or update automatically when details change.'}</p>
    <p className="hint">{de ? 'Beim Öffnen eines Google- oder Outlook-Links erhält der Anbieter den Ort und die Terminangaben, aber keine Kontaktdaten oder Bestätigungslinks.' : 'Opening a Google or Outlook link shares the venue and event details with that provider, but not your contact details or confirmation link.'}</p>
  </div>;
}
