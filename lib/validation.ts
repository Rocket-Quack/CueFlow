import { DateTime, IANAZone } from 'luxon';
import { requireValue } from './booking';
import { roomContains } from './room';
import type { Closure, LegalSettings, PublicConfig, Table, RoomFeature, RoomSize } from './types';
import { MAX_LOGO_BYTES, MAX_LOGO_DIMENSION } from './logo';

export function record(value: unknown): Record<string, unknown> { requireValue(value !== null && typeof value === 'object' && !Array.isArray(value), 'Expected an object.'); return value as Record<string, unknown>; }
export function text(value: unknown, label: string, maximum = 100): string { requireValue(typeof value === 'string' && value.trim().length > 0 && value.trim().length <= maximum && !/[\x00-\x1f\x7f]/.test(value), `${label} is required and must be at most ${maximum} characters.`); return value.trim(); }
function number(value: unknown, min: number, max: number, integer = false): number { requireValue(typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max && (!integer || Number.isInteger(value)), `Expected ${integer ? 'an integer' : 'a number'} between ${min} and ${max}.`); return value; }
function identifier(value: unknown) { const id = text(value, 'ID', 80); requireValue(/^[a-zA-Z0-9_-]+$/.test(id), 'IDs may only contain letters, numbers, underscores and hyphens.'); return id; }
function geometry(value: Record<string, unknown>) { return { id: identifier(value.id), x: number(value.x, 0, 10000), y: number(value.y, 0, 10000), width: number(value.width, 1, 2000), height: number(value.height, 1, 2000), rotation: number(value.rotation, -360, 360) }; }
function closureDate(value: unknown): string {
  requireValue(typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value), 'Closure dates must use YYYY-MM-DD.');
  const date = DateTime.fromISO(value, { zone: 'UTC' });
  requireValue(date.isValid && date.toISODate() === value, 'Invalid closure date.');
  return value;
}
function closures(value: unknown): Closure[] {
  requireValue(Array.isArray(value) && value.length <= 100, 'Configure at most 100 closure dates or ranges.');
  const result = value.map(item => {
    const source = record(item), startDate = closureDate(source.startDate), endDate = closureDate(source.endDate);
    requireValue(startDate <= endDate, 'A closure end date must be on or after its start date.');
    const note = source.note === undefined ? '' : source.note;
    requireValue(typeof note === 'string' && note.trim().length <= 200 && !/[\x00-\x1f\x7f-\x9f<>]/.test(note), 'The public closure note must be plain text of at most 200 characters.');
    return { id: identifier(source.id), startDate, endDate, note: note.trim() };
  });
  requireValue(new Set(result.map(item => item.id)).size === result.length, 'Closure IDs must be unique.');
  return result;
}
function legalSettings(value: unknown): LegalSettings {
  const source = record(value);
  const result: LegalSettings = {};
  for (const key of ['privacyMarkdown', 'imprintMarkdown'] as const) {
    const value = source[key];
    if (value === undefined) continue;
    requireValue(typeof value === 'string', `${key} must be Markdown text.`);
    const normalized = (value as string).replace(/\r\n?/g, '\n').trim();
    requireValue(normalized.length <= 24000 && !/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f]/.test(normalized), `${key} must contain at most 24000 characters and no control characters.`);
    result[key] = normalized;
  }
  return result;
}
function pngLogo(value: unknown): string {
  requireValue(typeof value === 'string' && value.length <= 22 + Math.ceil(MAX_LOGO_BYTES / 3) * 4, 'Logo must be a PNG of at most 512 KiB.');
  if (value === '') return '';
  requireValue(/^data:image\/png;base64,[A-Za-z0-9+/]+={0,2}$/.test(value), 'Logo must be a base64 PNG image.');
  const encoded = value.slice(22), bytes = Buffer.from(encoded, 'base64');
  requireValue(bytes.length >= 45 && bytes.length <= MAX_LOGO_BYTES && bytes.toString('base64') === encoded && bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])) && bytes.readUInt32BE(8) === 13 && bytes.toString('ascii', 12, 16) === 'IHDR', 'Invalid PNG image.');
  requireValue(bytes.readUInt32BE(16) > 0 && bytes.readUInt32BE(16) <= MAX_LOGO_DIMENSION && bytes.readUInt32BE(20) > 0 && bytes.readUInt32BE(20) <= MAX_LOGO_DIMENSION, 'Logo must be at most 2048 × 2048 pixels.');
  requireValue(bytes.subarray(-12).equals(Buffer.from('0000000049454e44ae426082', 'hex')), 'Incomplete PNG image.');
  return value;
}
export function validateConfig(value: unknown): PublicConfig {
  const body = record(value), s = record(body.settings);
  const timezone = text(s.timezone, 'Timezone'); requireValue(IANAZone.isValidZone(timezone), 'Choose a valid IANA timezone.');
  requireValue(Array.isArray(s.openingHours) && s.openingHours.length === 7, 'Configure all seven weekdays.');
  const openingHours = s.openingHours.map(item => { const h = record(item); requireValue(typeof h.closed === 'boolean', 'Invalid closed flag.'); requireValue(typeof h.open === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(h.open) && typeof h.close === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(h.close), 'Opening hours must use HH:MM.'); return { day: number(h.day, 0, 6, true), open: h.open, close: h.close, closed: h.closed }; });
  requireValue(new Set(openingHours.map(h => h.day)).size === 7, 'Weekdays must be unique.');
  requireValue(Array.isArray(s.durations) && s.durations.length >= 1 && s.durations.length <= 24, 'Configure between 1 and 24 durations.');
  const durations = s.durations.map(d => number(d, 15, 1440, true)); requireValue(new Set(durations).size === durations.length, 'Durations must be unique.');
  requireValue(Array.isArray(body.tables) && body.tables.length >= 1 && body.tables.length <= 100, 'Configure between 1 and 100 tables.');
  const tables: Table[] = body.tables.map(item => { const t = record(item); requireValue(typeof t.active === 'boolean', 'Invalid table active flag.'); return { ...geometry(t), name: text(t.name, 'Table name', 80), active: t.active }; });
  requireValue(Array.isArray(body.features) && body.features.length <= 200, 'Configure at most 200 room features.');
  const features: RoomFeature[] = body.features.map(item => { const f = record(item); requireValue(f.kind === 'wall' || f.kind === 'window', 'Invalid room feature.'); return { ...geometry(f), kind: f.kind }; });
  requireValue(new Set([...tables, ...features].map(t => t.id)).size === tables.length + features.length, 'Room object IDs must be unique.');
  let room: RoomSize | undefined;
  if (body.room !== undefined) {
    const source = record(body.room);
    room = { width: number(source.width, 200, 12000, true), height: number(source.height, 200, 12000, true) };
    requireValue(roomContains(tables, features, room), 'Room dimensions must contain all tables and room features, including their rotation.');
  }
  const venueSlogan = s.venueSlogan;
  if (venueSlogan !== undefined) requireValue(typeof venueSlogan === 'string' && venueSlogan.trim().length <= 200 && !/[\x00-\x1f\x7f-\x9f]/.test(venueSlogan), 'Venue slogan must be plain text of at most 200 characters.');
  return { settings: { venueName: text(s.venueName, 'Venue name'), ...(venueSlogan === undefined ? {} : { venueSlogan: (venueSlogan as string).trim() }), timezone, openingHours, durations, slotInterval: number(s.slotInterval, 5, 120, true), holdMinutes: number(s.holdMinutes, 15, 30, true), bookingDays: number(s.bookingDays, 1, 365, true), ...(s.closures === undefined ? {} : { closures: closures(s.closures) }) }, tables, features, ...(room === undefined ? {} : { room }), ...(body.legal === undefined ? {} : { legal: legalSettings(body.legal) }), ...(body.logo === undefined ? {} : { logo: pngLogo(body.logo) }) };
}
