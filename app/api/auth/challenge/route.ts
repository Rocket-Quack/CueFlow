import { issueChallenge } from '@/lib/altcha';
import { HttpError } from '@/lib/booking';
import { api, sameOrigin, throttle } from '@/lib/http';

export const runtime = 'nodejs';
const handleChallenge = api(async request => {
  const fetchSite = request.headers.get('sec-fetch-site');
  if (fetchSite && fetchSite !== 'same-origin' && fetchSite !== 'none') throw new HttpError(403, 'Request origin is not allowed.');
  // Browsers normally omit Origin for the widget's same-origin GET request.
  if (request.headers.has('origin')) sameOrigin(request);
  await throttle(request, 'altcha-challenge', 30, 900);
  return Response.json(await issueChallenge());
});

export async function GET(request: Request, context: Parameters<typeof handleChallenge>[1]) {
  const response = await handleChallenge(request, context);
  response.headers.set('Cache-Control', 'no-store');
  return response;
}
