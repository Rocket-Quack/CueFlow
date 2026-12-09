import { requireRole } from '@/lib/auth';
import { api, jsonBody, sameOrigin } from '@/lib/http';
import { adminSmtpConfig, getSmtpConfig, saveSmtpConfig } from '@/lib/smtp';

export const runtime = 'nodejs';
export const GET = api(async request => {
  requireRole(request, true);
  return Response.json(adminSmtpConfig(await getSmtpConfig()));
});
export const PUT = api(async request => {
  sameOrigin(request);
  requireRole(request, true);
  const config = await saveSmtpConfig(await jsonBody(request, 65536));
  return Response.json(adminSmtpConfig(config));
});
