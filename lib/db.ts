import { Pool, type PoolClient } from 'pg';
import type { PublicConfig } from './types';
import { HttpError } from './booking';
import { legalTemplate } from './legal';

const globalDb = globalThis as unknown as { cueflowPool?: Pool };
export function pool() {
  if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is not configured. Configure PostgreSQL and run npm run db:init.');
  return globalDb.cueflowPool ??= new Pool({ connectionString: process.env.DATABASE_URL, max: 10, connectionTimeoutMillis: 5000 });
}
export async function transaction<T>(fn: (client: PoolClient) => Promise<T>): Promise<T> {
  const client = await pool().connect();
  try { await client.query('BEGIN'); await client.query("SET LOCAL lock_timeout = '10s'"); await client.query('SELECT pg_advisory_xact_lock(80421861)'); const value = await fn(client); await client.query('COMMIT'); return value; }
  catch (error) { await client.query('ROLLBACK'); throw error; } finally { client.release(); }
}
export async function expireHolds(client: PoolClient) {
  await client.query('DELETE FROM reservations WHERE ends_at <= clock_timestamp()');
  await client.query("UPDATE reservations SET status='cancelled', active=false, token_hash=NULL WHERE status='pending' AND (expires_at IS NULL OR expires_at <= clock_timestamp() OR starts_at <= clock_timestamp())");
}
export const defaultConfig: PublicConfig = {
  settings: { venueName: 'CueFlow', timezone: 'Europe/Berlin', openingHours: Array.from({ length: 7 }, (_, day) => ({ day, open: '14:00', close: '02:00', closed: false })), durations: [60, 90, 120, 180], slotInterval: 30, holdMinutes: 15, bookingDays: 60 },
  tables: Array.from({ length: 6 }, (_, index) => ({ id: `table-${index + 1}`, name: `Table ${index + 1}`, x: 70 + (index % 3) * 230, y: 80 + Math.floor(index / 3) * 230, width: 170, height: 100, rotation: 0, active: true })),
  features: [{ id: 'wall-north', kind: 'wall', x: 20, y: 20, width: 780, height: 12, rotation: 0 }, { id: 'window-west', kind: 'window', x: 20, y: 100, width: 12, height: 260, rotation: 0 }],
};
export async function getConfig(client?: PoolClient): Promise<PublicConfig> {
  const result = await (client ?? pool()).query('SELECT config FROM venue_config WHERE id=1');
  if (!result.rows[0]) throw new Error('Database has not been initialized. Run npm run db:init.');
  const config: PublicConfig = result.rows[0].config;
  const holdMinutes = config.settings.holdMinutes;
  return { ...config, settings: { ...config.settings, holdMinutes: typeof holdMinutes === 'number' && Number.isInteger(holdMinutes) ? Math.min(30, Math.max(15, holdMinutes)) : 15 } };
}
export async function initializeDatabase() {
  await transaction(async client => {
    await client.query(`CREATE EXTENSION IF NOT EXISTS btree_gist WITH SCHEMA public;
      CREATE TABLE IF NOT EXISTS venue_config (id integer PRIMARY KEY CHECK(id=1), config jsonb NOT NULL);
      CREATE TABLE IF NOT EXISTS smtp_config (id integer PRIMARY KEY CHECK(id=1), config jsonb NOT NULL);
      CREATE TABLE IF NOT EXISTS reservations (
        id uuid PRIMARY KEY, table_id text NOT NULL, first_name text NOT NULL, last_name text NOT NULL,
        email text NOT NULL, phone text NOT NULL, starts_at timestamptz NOT NULL, ends_at timestamptz NOT NULL,
        status text NOT NULL CHECK(status IN ('pending','confirmed','cancelled')), active boolean NOT NULL,
        locale text NOT NULL CHECK(locale IN ('en','de')), token_hash text UNIQUE, expires_at timestamptz,
        created_at timestamptz NOT NULL DEFAULT now(), CHECK(ends_at > starts_at),
        CHECK(active = (status IN ('pending','confirmed'))),
        EXCLUDE USING gist (table_id WITH =, tstzrange(starts_at, ends_at, '[)') WITH &&) WHERE (active)
      );
      CREATE INDEX IF NOT EXISTS reservations_date ON reservations(starts_at);
      CREATE TABLE IF NOT EXISTS rate_limits (key text PRIMARY KEY, count integer NOT NULL, reset_at timestamptz NOT NULL);
      CREATE TABLE IF NOT EXISTS altcha_challenges (signature text PRIMARY KEY, challenge jsonb NOT NULL, expires_at timestamptz NOT NULL);
      CREATE INDEX IF NOT EXISTS altcha_challenges_expiry ON altcha_challenges(expires_at);`);
    await client.query('INSERT INTO venue_config(id,config) VALUES(1,$1) ON CONFLICT(id) DO NOTHING', [JSON.stringify(defaultConfig)]);
    const current = await client.query('SELECT config FROM venue_config WHERE id=1');
    const config = current.rows[0]?.config;
    if (config?.legal && Object.keys(config.legal).some(key => key !== 'privacyMarkdown' && key !== 'imprintMarkdown')) {
      config.legal = { ...legalTemplate(config.legal), ...(typeof config.legal.privacyMarkdown === 'string' ? { privacyMarkdown: config.legal.privacyMarkdown } : {}), ...(typeof config.legal.imprintMarkdown === 'string' ? { imprintMarkdown: config.legal.imprintMarkdown } : {}) };
      await client.query('UPDATE venue_config SET config=$1 WHERE id=1', [JSON.stringify(config)]);
    }
  });
}
export async function rateLimit(key: string, maximum: number, seconds: number) {
  const result = await pool().query(`INSERT INTO rate_limits(key,count,reset_at) VALUES($1,1,now()+$2*interval '1 second')
    ON CONFLICT(key) DO UPDATE SET count=CASE WHEN rate_limits.reset_at <= now() THEN 1 ELSE rate_limits.count+1 END,
    reset_at=CASE WHEN rate_limits.reset_at <= now() THEN EXCLUDED.reset_at ELSE rate_limits.reset_at END RETURNING count`, [key, seconds]);
  if (result.rows[0].count > maximum) throw new HttpError(429, 'Too many requests. Please try again later.');
}
export async function retainData() {
  await transaction(async client => {
    await expireHolds(client);
    await client.query('DELETE FROM rate_limits WHERE reset_at < now()');
    await client.query('DELETE FROM altcha_challenges WHERE expires_at <= clock_timestamp()');
  });
}
