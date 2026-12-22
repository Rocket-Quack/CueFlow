import type { Locale } from './types';

export class CustomerRequestError extends Error {
  constructor(public readonly status: number, message: string) {
    super(message);
    this.name = 'CustomerRequestError';
  }
}

const messages = {
  de: {
    taken: 'Dieser Tisch oder diese Startzeit ist inzwischen vergeben. Bitte wähle eine andere Startzeit oder einen anderen Tisch.',
    limited: 'Bitte warte einen Moment und versuche es später erneut.',
    invalid: 'Bitte prüfe deine Kontaktdaten und deine Auswahl und versuche es erneut.',
    unavailable: 'Bitte versuche es in einem Moment erneut. Falls es weiterhin nicht klappt, kontaktiere das Team vor Ort.',
  },
  en: {
    taken: 'This table or start time is no longer available. Please choose another time or table.',
    limited: 'Please wait a moment and try again later.',
    invalid: 'Please check your contact details and selection, then try again.',
    unavailable: 'Please try again in a moment. If the problem persists, contact the team at the venue.',
  },
};

export function customerErrorMessage(error: unknown, locale: Locale): string {
  const t = messages[locale];
  if (error instanceof CustomerRequestError) {
    if (error.status === 409) return t.taken;
    if (error.status === 429) return t.limited;
    if (error.status === 400) return t.invalid;
  }
  return t.unavailable;
}
