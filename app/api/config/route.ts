import { api } from '@/lib/http';
import { getConfig } from '@/lib/db';
export const runtime = 'nodejs';
export const GET = api(async () => Response.json(await getConfig()));
