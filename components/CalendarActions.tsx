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
      <button className="button secondary" type="button" onClick={download}>Apple {de ? 'Kalender' : 'Calendar'} / ICS {de ? 'herunterladen' : 'download'}</button>
    </div>
    <p className="hint">{de ? 'Die ICS-Datei kann in Apple Kalender, Outlook und Thunderbird importiert werden. Der Termin ist vorläufig und bestätigt die Reservierung nicht.' : 'Import the ICS file into Apple Calendar, Outlook or Thunderbird. This tentative event does not confirm your reservation.'}</p>
    <p className="hint">{de ? 'Google und Outlook erhalten Veranstaltungsort und Terminangaben erst, wenn du den jeweiligen Link öffnest. Kontaktdaten und Bestätigungslink werden nicht übertragen.' : 'Google and Outlook receive the venue and event details only when you open their link. Contact details and the confirmation link are not shared.'}</p>
  </div>;
}
