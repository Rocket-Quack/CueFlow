import { isIP } from 'node:net';
import { HttpError, requireValue } from './booking';
import { pool, transaction } from './db';
import type { Locale } from './types';

export type SmtpConfig = { host: string; port: number; secure: boolean; user: string; password: string; from: string; emailLanguage: Locale };
export type AdminSmtpConfig = Omit<SmtpConfig, 'password'> & { passwordConfigured: boolean };

function environmentConfig(): SmtpConfig {
  return {
    host: process.env.SMTP_HOST ?? '', port: Number(process.env.SMTP_PORT ?? '587'),
    secure: process.env.SMTP_SECURE === 'true', user: process.env.SMTP_USER ?? '',
    password: process.env.SMTP_PASSWORD ?? '', from: process.env.SMTP_FROM ?? '', emailLanguage: 'de',
  };
}
function missingTable(error: unknown): never {
  if (error !== null && typeof error === 'object' && 'code' in error && error.code === '42P01') {
    throw new HttpError(503, 'SMTP settings database has not been initialized. Run npm run db:init.');
  }
  throw error;
}
export async function getSmtpConfig(): Promise<SmtpConfig> {
  try {
    const result = await pool().query('SELECT config FROM smtp_config WHERE id=1');
    const config: SmtpConfig | undefined = result.rows[0]?.config;
    if (!config) return environmentConfig();
    return config.emailLanguage === 'de' || config.emailLanguage === 'en' ? config : { ...config, emailLanguage: 'de' };
  } catch (error) { return missingTable(error); }
}
export function adminSmtpConfig(config: SmtpConfig): AdminSmtpConfig {
  return { host: config.host, port: config.port, secure: config.secure, user: config.user, from: config.from, emailLanguage: config.emailLanguage, passwordConfigured: Boolean(config.password) };
}
export function validateSmtpConfig(value: unknown, current: SmtpConfig): SmtpConfig {
  requireValue(value !== null && typeof value === 'object' && !Array.isArray(value), 'Expected SMTP settings.');
  const body = value as Record<string, unknown>;
  requireValue(typeof body.host === 'string' && body.host.length > 0 && body.host.length <= 253 && !/\s|[\x00-\x1f\x7f-\x9f]/.test(body.host), 'SMTP host must contain 1–253 characters with no whitespace.');
  const host = body.host as string;
  requireValue(/^[a-zA-Z0-9](?:[a-zA-Z0-9._-]*[a-zA-Z0-9])?$/.test(host) || isIP(host) === 6, 'Enter an SMTP hostname or IP address without a URL scheme or port.');
  requireValue(typeof body.port === 'number' && Number.isInteger(body.port) && body.port >= 1 && body.port <= 65535, 'SMTP port must be an integer between 1 and 65535.');
  requireValue(typeof body.secure === 'boolean', 'SMTP secure must be a boolean.');
  requireValue(body.emailLanguage === 'de' || body.emailLanguage === 'en', 'Choose German or English for outgoing emails.');
  requireValue(typeof body.user === 'string' && body.user.length <= 320 && !/[\x00-\x1f\x7f-\x9f]/.test(body.user), 'SMTP username must contain at most 320 characters and no control characters.');
  const user = body.user as string;
  requireValue(body.password === undefined || (typeof body.password === 'string' && body.password.length <= 1000), 'SMTP password must contain at most 1000 characters.');
  requireValue(typeof body.from === 'string' && body.from.length <= 320 && !/[\x00-\x1f\x7f-\x9f]/.test(body.from), 'Enter a single sender email address, optionally with a display name.');
  const from = (body.from as string).trim();
  const named = /^[^<>,;:@\\]+<([^<>]+)>$/.exec(from);
  const address = named ? named[1] : from;
  requireValue(address.length <= 254 && /^[^\s@<>,;:"\\]+@[^\s@<>,;:"\\]+\.[^\s@<>,;:"\\]+$/.test(address), 'Enter one valid sender email address.');
  const supplied = typeof body.password === 'string' ? body.password : '';
  const password = !user ? '' : supplied || (user === current.user ? current.password : '');
  requireValue(!user || password.length > 0, 'Enter a password when setting or changing the SMTP username.');
  return { host, port: body.port as number, secure: body.secure as boolean, user, password, from, emailLanguage: body.emailLanguage as Locale };
}
export async function saveSmtpConfig(value: unknown): Promise<SmtpConfig> {
  try {
    return await transaction(async client => {
      const result = await client.query('SELECT config FROM smtp_config WHERE id=1 FOR UPDATE');
      const config = validateSmtpConfig(value, result.rows[0]?.config ?? environmentConfig());
      // Private server-only table: never include this value in venue_config or public responses.
      await client.query('INSERT INTO smtp_config(id,config) VALUES(1,$1) ON CONFLICT(id) DO UPDATE SET config=EXCLUDED.config', [JSON.stringify(config)]);
      return config;
    });
  } catch (error) { return missingTable(error); }
}
