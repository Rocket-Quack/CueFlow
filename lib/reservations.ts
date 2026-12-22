import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { DateTime } from 'luxon';
import type { PoolClient } from 'pg';
import { expireHolds, getConfig, transaction } from './db';
import { bookingSlots, HttpError, requestedSlot, requireValue, serviceWindow } from './booking';
import { record, text } from './validation';
import { sendConfirmation, sendConfirmedReservation } from './mail';
import type { Reservation, ReservationConfirmation } from './types';
import { getSmtpConfig } from './smtp';

export const reservationColumns = `id, table_id AS "tableId", first_name AS "firstName", last_name AS "lastName", email, phone, starts_at AS start, ends_at AS end, status, locale`;
export function reservationJson(row: Record<string, unknown>): Reservation {
  // PostgreSQL returns timestamptz as Date; other fields originate in our constrained schema.
  const reservation = row as unknown as Reservation;
  return { ...reservation, start: row.start instanceof Date ? row.start.toISOString() : String(row.start), end: row.end instanceof Date ? row.end.toISOString() : String(row.end) };
}
async function freeTables(client: PoolClient, start: string, end: string, ignoreId: string | null = null) {
  const config = await getConfig(client);
  const occupied = await client.query("SELECT table_id FROM reservations WHERE active AND (status='confirmed' OR (status='pending' AND expires_at > clock_timestamp() AND starts_at > clock_timestamp())) AND starts_at < $2 AND ends_at > $1 AND ($3::uuid IS NULL OR id <> $3::uuid)", [start, end, ignoreId]);
  const ids = new Set(occupied.rows.map(r => r.table_id));
  return config.tables.filter(t => t.active && !ids.has(t.id));
}
export async function availability(date: string, duration: number) {
  return transaction(async client => {
    await expireHolds(client);
    const config = await getConfig(client);
    const slots = bookingSlots(date, duration, config.settings);
    if (!slots.length) return { slots: [] };
    const rows = await client.query("SELECT table_id, starts_at, ends_at FROM reservations WHERE active AND (status='confirmed' OR (status='pending' AND expires_at > clock_timestamp() AND starts_at > clock_timestamp())) AND starts_at < $2 AND ends_at > $1", [slots[0].start, slots[slots.length - 1].end]);
    return { slots: slots.map(slot => ({ ...slot, tableIds: config.tables.filter(t => t.active && !rows.rows.some(r => r.table_id === t.id && r.starts_at.getTime() < Date.parse(slot.end) && r.ends_at.getTime() > Date.parse(slot.start))).map(t => t.id) })).filter(slot => slot.tableIds.length > 0) };
  });
}
export async function createManualReservation(body: Record<string, unknown>): Promise<{ reservation: Reservation }> {
  const firstName = text(body.firstName, 'First name', 80), lastName = text(body.lastName, 'Last name', 80);
  requireValue(body.locale === 'de' || body.locale === 'en', 'Choose English or German.');
  const locale = body.locale;
  const date = text(body.date, 'Date', 10), start = text(body.start, 'Start', 40);
  requireValue(typeof body.duration === 'number', 'Choose a duration.');
  const duration = body.duration, tableId = text(body.tableId, 'Table', 80);
  return transaction(async client => {
    await expireHolds(client);
    const config = await getConfig(client);
    const slot = requestedSlot(date, start, duration, config.settings);
    const free = await freeTables(client, slot.start, slot.end);
    if (!free.some(table => table.id === tableId)) throw new HttpError(409, 'This table is no longer available. Choose another table or time.');
    const result = await client.query(`INSERT INTO reservations(id,table_id,first_name,last_name,email,phone,starts_at,ends_at,status,active,locale,token_hash,expires_at)
      VALUES($1,$2,$3,$4,'','',$5,$6,'confirmed',true,$7,NULL,NULL)
      RETURNING ${reservationColumns}`, [randomUUID(), tableId, firstName, lastName, slot.start, slot.end, locale]);
    return { reservation: reservationJson(result.rows[0]) };
  });
}
export async function createReservation(body: Record<string, unknown>) {
  const firstName = text(body.firstName, 'First name', 80), lastName = text(body.lastName, 'Last name', 80);
  const email = text(body.email, 'Email', 254).toLowerCase();
  const phone = body.phone === undefined || body.phone === '' ? '' : text(body.phone, 'Phone', 40);
  requireValue(/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(email), 'Enter a valid email address.');
  requireValue(phone === '' || /^[+\d\s()./-]{5,40}$/.test(phone), 'Enter a valid phone number.');
  requireValue(body.locale === 'de' || body.locale === 'en', 'Choose English or German.');
  const locale = body.locale;
  const date = text(body.date, 'Date', 10), start = text(body.start, 'Start', 40);
  requireValue(typeof body.duration === 'number', 'Choose a duration.');
  const duration = body.duration;
  const tableId = body.tableId === undefined ? undefined : text(body.tableId, 'Table', 80);
  const token = randomBytes(32).toString('base64url'), id = randomUUID();
  const hash = createHash('sha256').update(token).digest('hex');
  const reservation = await transaction(async client => {
    await expireHolds(client);
    const config = await getConfig(client);
    const slot = requestedSlot(date, start, duration, config.settings);
    const free = await freeTables(client, slot.start, slot.end);
    const table = tableId ? free.find(t => t.id === tableId) : free[0];
    if (!table) throw new HttpError(409, 'This table is no longer available. Choose another table or time.');
    const inserted = await client.query(`INSERT INTO reservations(id,table_id,first_name,last_name,email,phone,starts_at,ends_at,status,active,locale,token_hash,expires_at)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8,'pending',true,$9,$10,LEAST(clock_timestamp()+$11*interval '1 minute',$7::timestamptz))
      RETURNING starts_at, ends_at, expires_at`, [id, table.id, firstName, lastName, email, phone, slot.start, slot.end, locale, hash, config.settings.holdMinutes]);
    const row = inserted.rows[0];
    return { start: row.starts_at.toISOString(), end: row.ends_at.toISOString(), expiresAt: row.expires_at.toISOString(), settings: config.settings, tableName: table.name };
  });
  try { await sendConfirmation({ ...reservation, email, firstName, token }); }
  catch (error) {
    await transaction(async client => { await client.query("UPDATE reservations SET active=false,status='cancelled',token_hash=NULL WHERE id=$1 AND status='pending'", [id]); });
    throw error;
  }
  return { id, start: reservation.start, end: reservation.end, tableName: reservation.tableName, expiresAt: reservation.expiresAt, message: locale === 'de' ? 'Bitte bestätige deine Reservierung über den Link in deiner E-Mail.' : 'Please confirm your reservation using the link in your email.' };
}
export async function confirmReservation(token: string | null): Promise<Reservation | false> {
  if (!token || !/^[A-Za-z0-9_-]{43}$/.test(token)) return false;
  const hash = createHash('sha256').update(token).digest('hex');
  const smtp = await getSmtpConfig();
  return transaction(async client => {
    await expireHolds(client);
    const result = await client.query(`UPDATE reservations SET status='confirmed',token_hash=NULL,expires_at=NULL WHERE token_hash=$1 AND status='pending' AND expires_at > clock_timestamp() AND starts_at > clock_timestamp() RETURNING ${reservationColumns}`, [hash]);
    if (!result.rows[0]) return false;
    const reservation = reservationJson(result.rows[0]), config = await getConfig(client);
    // Keep the link usable if SMTP rejects the confirmed booking email.
    try { await sendConfirmedReservation({ id: reservation.id, email: reservation.email, firstName: reservation.firstName, start: reservation.start, end: reservation.end, tableName: config.tables.find(table => table.id === reservation.tableId)?.name ?? reservation.tableId, settings: config.settings }, smtp); }
    catch { throw new HttpError(503, reservation.locale === 'de' ? 'Die Bestätigungs-E-Mail konnte nicht versendet werden. Bitte öffne den Bestätigungslink vor Ablauf der Frist erneut.' : 'The confirmation email could not be sent. Please open this link again before its deadline.'); }
    return reservation;
  });
}
export async function getReservationConfirmation(id: string): Promise<ReservationConfirmation> {
  return transaction(async client => {
    const result = await client.query(`SELECT ${reservationColumns} FROM reservations WHERE id=$1 AND status IN ('confirmed','cancelled')`, [id]);
    if (!result.rows[0]) throw new HttpError(404, 'Reservation not found.');
    const reservation = reservationJson(result.rows[0]), config = await getConfig(client);
    return { reservation, tableName: config.tables.find(table => table.id === reservation.tableId)?.name ?? reservation.tableId, timezone: config.settings.timezone };
  });
}
export async function listReservations(date: string) {
  return transaction(async client => {
    await expireHolds(client);
    const config = await getConfig(client);
    const window = serviceWindow(date, config.settings);
    const day = DateTime.fromISO(date, { zone: config.settings.timezone });
    const start = window?.open ?? day.startOf('day'), end = window?.close ?? day.plus({ days: 1 }).startOf('day');
    const result = await client.query(`SELECT ${reservationColumns} FROM reservations WHERE starts_at < $2 AND ends_at > $1 ORDER BY starts_at,table_id`, [start.toISO(), end.toISO()]);
    return { reservations: result.rows.map(reservationJson) };
  });
}
export async function updateReservation(id: string, body: unknown) {
  requireValue(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id), 'Invalid reservation ID.');
  const changes = record(body);
  return transaction(async client => {
    await expireHolds(client);
    const existing = await client.query('SELECT * FROM reservations WHERE id=$1', [id]);
    if (!existing.rows[0]) throw new HttpError(404, 'Reservation not found.');
    if (changes.status === 'cancelled') {
      await client.query("UPDATE reservations SET status='cancelled',active=false,token_hash=NULL WHERE id=$1", [id]);
    } else {
      requireValue(changes.status === undefined && existing.rows[0].status !== 'cancelled', 'Cancelled reservations cannot be moved.');
      requireValue(typeof changes.duration === 'number', 'Choose a duration.');
      const config = await getConfig(client), start = text(changes.start, 'Start', 40);
      const local = DateTime.fromISO(start, { zone: config.settings.timezone });
      requireValue(local.isValid, 'Invalid start time.');
      // A time after midnight may belong to the previous opening day.
      let slot: { start: string; end: string } | undefined;
      for (const date of [local.toISODate()!, local.minus({ days: 1 }).toISODate()!]) {
        try { slot = requestedSlot(date, start, changes.duration, config.settings); break; } catch (error) { if (!(error instanceof HttpError)) throw error; }
      }
      requireValue(slot, 'This time is outside opening hours or the booking window.');
      const tableId = text(changes.tableId, 'Table', 80);
      const free = await freeTables(client, slot.start, slot.end, id);
      if (!free.some(t => t.id === tableId)) throw new HttpError(409, 'This table is unavailable.');
      // An administrator move is final, even if the original guest hold was pending.
      await client.query("UPDATE reservations SET table_id=$2,starts_at=$3,ends_at=$4,status='confirmed',active=true,token_hash=NULL,expires_at=NULL WHERE id=$1", [id, tableId, slot.start, slot.end]);
    }
    const result = await client.query(`SELECT ${reservationColumns} FROM reservations WHERE id=$1`, [id]);
    return { reservation: reservationJson(result.rows[0]) };
  });
}
