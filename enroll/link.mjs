const prefix = 'MAVJOIN1:';
const identityBytes = 96;
const maximumEnvelopeBytes = identityBytes + 384;

export function readInvitation(fragment) {
  if (typeof fragment !== 'string' || !fragment.startsWith('#invite=') || fragment.length > 659 || fragment.includes('&'))
    throw new Error('Invalid invitation');
  const invite = decodeURIComponent(fragment.slice(8));
  const token = invite.slice(prefix.length);
  if (!invite.startsWith(prefix) || !/^[A-Za-z0-9_-]+$/.test(token))
    throw new Error('Invalid invitation');
  const bytes = atob(token.replace(/-/g, '+').replace(/_/g, '/'));
  const canonical = btoa(bytes).replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');
  if (bytes.length <= identityBytes || bytes.length > maximumEnvelopeBytes || canonical !== token)
    throw new Error('Invalid invitation');

  for (let offset = 0; offset < identityBytes; offset += 32)
    if (!/[^\u0000]/.test(bytes.slice(offset, offset + 32))) throw new Error('Invalid invitation');
  if (bytes.slice(32, 64) === bytes.slice(64, 96)) throw new Error('Invalid invitation');

  const endpoint = new TextDecoder('utf-8', {fatal: true}).decode(Uint8Array.from(bytes.slice(identityBytes), c => c.charCodeAt(0)));
  const address = new URL(endpoint);
  if (address.href !== endpoint || address.protocol !== 'https:' || address.pathname !== '/enrollment'
      || address.username || address.password || endpoint.includes('?') || endpoint.includes('#'))
    throw new Error('Invalid invitation');
  return invite;
}

export function appLink(invite) {
  return 'mavcontrol://enroll#invite=' + encodeURIComponent(invite);
}

export function testFlightLink(catalog) {
  if (!Array.isArray(catalog?.ios)) return null;
  const candidates = catalog.ios.filter(release => release.division === 'Universal'
    && Number.isSafeInteger(release.version)
    && typeof release.url === 'string'
    && /^https:\/\/testflight\.apple\.com\/join\/[A-Za-z0-9]{8}$/.test(release.url));
  candidates.sort((a, b) => b.version - a.version);
  return candidates[0]?.url ?? null;
}
