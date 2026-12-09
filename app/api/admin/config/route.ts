import { api, jsonBody, sameOrigin } from '@/lib/http';
import { requireRole } from '@/lib/auth';
import { validateConfig } from '@/lib/validation';
import { expireHolds, transaction } from '@/lib/db';
import { HttpError } from '@/lib/booking';
export const runtime = 'nodejs';
export const PUT = api(async request => {
  sameOrigin(request); requireRole(request, true); const config = validateConfig(await jsonBody(request, 524288));
  await transaction(async client => {
    await expireHolds(client);
    const activeIds = config.tables.filter(t => t.active).map(t => t.id);
    const conflicts = await client.query('SELECT id FROM reservations WHERE active AND ends_at > now() AND NOT (table_id = ANY($1::text[])) LIMIT 1', [activeIds]);
    if (conflicts.rowCount) throw new HttpError(409, 'A table with upcoming reservations cannot be removed or deactivated.');
    await client.query('UPDATE venue_config SET config=$1 WHERE id=1', [JSON.stringify(config)]);
  });
  return Response.json(config);
});
