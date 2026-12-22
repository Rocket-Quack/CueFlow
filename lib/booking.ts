import { DateTime } from 'luxon';
import type { Closure, Settings } from './types';

export class HttpError extends Error { constructor(public status: number, message: string) { super(message); } }
export function requireValue(condition: unknown, message: string): asserts condition { if (!condition) throw new HttpError(400, message); }
export function closureForDate(date: string, settings: Settings): Closure | undefined {
  return settings.closures?.find(closure => closure.startDate <= date && date <= closure.endDate);
}
export function serviceWindow(date: string, settings: Settings): { open: DateTime; close: DateTime } | null {
  requireValue(/^\d{4}-\d{2}-\d{2}$/.test(date), 'Use a date in YYYY-MM-DD format.');
  const day = DateTime.fromISO(date, { zone: settings.timezone });
  requireValue(day.isValid && day.toISODate() === date, 'Invalid booking date.');
  if (closureForDate(date, settings)) return null;
  const hours = settings.openingHours.find(h => h.day === day.weekday % 7);
  if (!hours || hours.closed) return null;
  // A closing time equal to opening means a full 24-hour service day.
  const closeDay = hours.close <= hours.open ? day.plus({ days: 1 }) : day;
  const localTime = (d: DateTime, time: string) => {
    const [hour, minute] = time.split(':').map(Number);
    const local = d.set({ hour, minute, second: 0, millisecond: 0 });
    // On a fall-back transition consistently select the first occurrence.
    return local.getPossibleOffsets().sort((a, b) => a.toMillis() - b.toMillis())[0];
  };
  const open = localTime(day, hours.open);
  let close = localTime(closeDay, hours.close);
  // A closure starts at local midnight, including an earlier service day's spillover.
  if (closureForDate(closeDay.toISODate()!, settings)) close = closeDay.startOf('day');
  return close > open ? { open, close } : null;
}
export function bookingSlots(date: string, duration: number, settings: Settings, now: DateTime = DateTime.utc()): { start: string; end: string }[] {
  requireValue(settings.durations.includes(duration), 'Choose one of the configured booking durations.');
  const window = serviceWindow(date, settings);
  const today = now.setZone(settings.timezone).startOf('day');
  const serviceDay = DateTime.fromISO(date, { zone: settings.timezone });
  // Yesterday is accepted only for an overnight service still open after midnight.
  requireValue(serviceDay >= today.minus({ days: 1 }) && serviceDay < today.plus({ days: settings.bookingDays }), 'Date is outside the booking window.');
  if (!window) return [];
  const slots: { start: string; end: string }[] = [];
  for (let start = window.open; start.plus({ minutes: duration }) <= window.close; start = start.plus({ minutes: settings.slotInterval })) {
    if (start < now) continue;
    slots.push({ start: start.toUTC().toISO()!, end: start.plus({ minutes: duration }).toUTC().toISO()! });
  }
  return slots;
}
export function requestedSlot(date: string, start: string, duration: number, settings: Settings, now: DateTime = DateTime.utc()) {
  requireValue(typeof start === 'string' && /(?:Z|[+-]\d{2}:\d{2})$/.test(start), 'Start must include a timezone offset.');
  const instant = DateTime.fromISO(start, { setZone: true });
  requireValue(instant.isValid, 'Invalid start time.');
  const slot = bookingSlots(date, duration, settings, now).find(s => DateTime.fromISO(s.start).toMillis() === instant.toMillis());
  requireValue(slot, 'This time is outside opening hours, unavailable, or not aligned to a booking slot.');
  return slot;
}
