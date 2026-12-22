import { DateTime } from 'luxon';
import { api, jsonBody, sameOrigin } from '@/lib/http';
import { requireRole } from '@/lib/auth';
import { validateConfig } from '@/lib/validation';
import { expireHolds, getConfig, transaction } from '@/lib/db';
import { HttpError } from '@/lib/booking';
import type { Settings, Reservation } from '@/lib/types';

type Interval = { start: number; end: number };
function closureIntervals(settings: Settings): Interval[] {
  const intervals = (settings.closures ?? []).map(closure => ({
    start: DateTime.fromISO(closure.startDate, { zone: settings.timezone }).startOf('day').toMillis(),
    end: DateTime.fromISO(closure.endDate, { zone: settings.timezone }).plus({ days: 1 }).startOf('day').toMillis(),
  })).sort((a, b) => a.start - b.start);
  const merged: Interval[] = [];
  for (const interval of intervals) {
    const previous = merged.at(-1);
    if (previous && interval.start <= previous.end) previous.end = Math.max(previous.end, interval.end);
    else merged.push({ ...interval });
  }
  return merged;
}
function newlyClosedIntervals(settings: Settings, previous: Settings): Interval[] {
  const existing = closureIntervals(previous), added: Interval[] = [];
  for (const interval of closureIntervals(settings)) {
    let start = interval.start;
    for (const old of existing) {
      if (old.end <= start) continue;
      if (old.start >= interval.end) break;
      if (old.start > start) added.push({ start, end: old.start });
      start = Math.max(start, old.end);
      if (start >= interval.end) break;
    }
    if (start < interval.end) added.push({ start, end: interval.end });
  }
  return added;
}
export const runtime = 'nodejs';
export const PUT = api(async request => {
  sameOrigin(request); requireRole(request, true);
  const body = await jsonBody(request, 1024 * 1024), config = validateConfig(body);
  const closureConflicts = await transaction(async client => {
    await expireHolds(client);
    const activeIds = config.tables.filter(t => t.active).map(t => t.id);
    const conflicts = await client.query('SELECT id FROM reservations WHERE active AND ends_at > now() AND NOT (table_id = ANY($1::text[])) LIMIT 1', [activeIds]);
    if (conflicts.rowCount) throw new HttpError(409, 'A table with upcoming reservations cannot be removed or deactivated.');
    const previous = await getConfig(client);
    const added = newlyClosedIntervals(config.settings, previous.settings);
    if (added.length && body.acknowledgeClosures !== true) {
      const conflicts = await client.query<Reservation>(`SELECT id, table_id AS "tableId", first_name AS "firstName", last_name AS "lastName",
        email, phone, starts_at AS start, ends_at AS "end", status, locale
        FROM reservations WHERE active AND ends_at > now() AND EXISTS (
          SELECT 1 FROM unnest($1::timestamptz[], $2::timestamptz[]) AS closure(starts_at, ends_at)
          WHERE reservations.starts_at < closure.ends_at AND reservations.ends_at > closure.starts_at
        ) ORDER BY starts_at, table_id, id`,
      [added.map(interval => new Date(interval.start).toISOString()), added.map(interval => new Date(interval.end).toISOString())]);
      if (conflicts.rows.length) return conflicts.rows;
    }
    await client.query('UPDATE venue_config SET config=$1 WHERE id=1', [JSON.stringify(config)]);
    return [];
  });
  if (closureConflicts.length) return Response.json({ error: 'These closures overlap existing reservations. Review them and acknowledge to save without cancelling any reservation.', closureConflicts }, { status: 409 });
  return Response.json(config);
});
