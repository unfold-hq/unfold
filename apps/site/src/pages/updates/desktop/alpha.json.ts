import { DESKTOP_RELEASE } from '../../../data/desktop-release.ts';

export function GET(): Response {
  if (!DESKTOP_RELEASE || !/^\d+\.\d+\.\d+-alpha\.[1-9]\d*$/.test(DESKTOP_RELEASE.version))
    throw new Error('Expected a reviewed Desktop alpha.');
  return Response.json({ version: DESKTOP_RELEASE.version, channel: 'alpha' });
}
