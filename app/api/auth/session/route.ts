import { api } from '@/lib/http';
import { requestRole } from '@/lib/auth';
export const runtime = 'nodejs';
export const GET = api(async request => Response.json({ role: requestRole(request) }));
