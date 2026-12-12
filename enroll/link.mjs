const prefix = 'MAVJOIN1:';
const identityBytes = 96;
const maximumEnvelopeBytes = identityBytes + 384;
const maximumInviteField = 659 + 44;

// Only these fixed reasons can reach the page. Never display a URL, parser exception or credential.
function reject(reason) {
  const error = new Error('Invalid invitation');
  error.reason = reason;
  throw error;
}

function decode(value, reason) {
  try { return decodeURIComponent(value); }
  catch { reject(reason); }
}

export function readInvitation(fragment) {
  if (typeof fragment !== 'string' || !fragment || fragment === '#invite=') reject('missing');
  if (fragment.length > maximumInviteField + 9 + 80 * 12) reject('length');
  const [invitation, networkField, ...extra] = fragment.split('&');
  if (invitation.length > maximumInviteField) reject('length');
  if (!invitation.startsWith('#invite=') || extra.length || networkField !== undefined && !networkField.startsWith('network='))
    reject('format');
  const network = networkField === undefined ? null : readNetworkName(networkField.slice(8));

  const invite = decode(invitation.slice(8), 'encoding');
  if (/^MAVJOIN(?:[2-9]|[1-9][0-9]{1,2}):./.test(invite)) reject('upgrade');
  if (!invite.startsWith(prefix)) reject('format');
  const [identity, joinToken, ...extraParts] = invite.slice(prefix.length).split('.');
  if (extraParts.length || joinToken !== undefined && readBase64Url(joinToken, 'code').length !== 32)
    reject('code');
  const bytes = readBase64Url(identity, 'identity');
  if (bytes.length <= identityBytes || bytes.length > maximumEnvelopeBytes) reject('identity');

  for (let offset = 0; offset < identityBytes; offset += 32)
    if (!/[^\u0000]/.test(bytes.slice(offset, offset + 32))) reject('identity');
  if (bytes.slice(32, 64) === bytes.slice(64, 96)) reject('identity');

  let endpoint, address;
  try {
    endpoint = new TextDecoder('utf-8', {fatal: true}).decode(Uint8Array.from(bytes.slice(identityBytes), c => c.charCodeAt(0)));
    address = new URL(endpoint);
  } catch { reject('endpoint'); }
  if (address.href !== endpoint || address.protocol !== 'https:' || address.pathname !== '/enrollment'
      || address.username || address.password || endpoint.includes('?') || endpoint.includes('#'))
    reject('endpoint');
  return {invite, network};
}

function readBase64Url(text, reason) {
  if (!/^[A-Za-z0-9_-]+$/.test(text) || text.length % 4 === 1) reject(reason);
  const bytes = atob(text.replace(/-/g, '+').replace(/_/g, '/'));
  if (btoa(bytes).replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_') !== text) reject(reason);
  return bytes;
}

function readNetworkName(value) {
  const label = decode(value, 'name');
  if (label.length > 80 || /[<>\p{Cc}\p{Cf}]/u.test(label) || /[\uD800-\uDFFF]/.test(label) || !label.trim())
    reject('name');
  return label.trim();
}

export function appLink(invite, network) {
  const link = 'mavcontrol://enroll#invite=' + encodeURIComponent(invite);
  return network ? link + '&network=' + encodeURIComponent(network) : link;
}

export function readRootSetup(fragment) {
  if (typeof fragment !== 'string' || fragment.length > 1600) reject('root');
  const match = /^#root=([A-Za-z0-9_-]{43})&invite=([^&]+)(?:&network=([^&]+))?(?:&android=([^&]+))?$/.exec(fragment);
  if (!match || readBase64Url(match[1], 'root').length !== 32) reject('root');
  const {invite} = readInvitation('#invite=' + match[2]);
  const network = match[3] ? readNetworkName(match[3]) : null;
  const installerFragment = match[4] && decode(match[4], 'encoding');
  const androidInstaller = installerFragment?.startsWith('setup=root-admin&') && !/[#\r\n]/.test(installerFragment)
    ? 'https://prublyda.com/install/#' + installerFragment : null;
  return { app: 'https://prublyda.com/enroll/#root=' + match[1] + '&invite=' + encodeURIComponent(invite), androidInstaller, network };
}

// 949 still read the entire MAVJOIN1 body as one base64url string. 950 reads the revocable token.
export function universalTestFlightLink(catalog, requiresToken = false) {
  if (catalog?.schema !== 1 || !Array.isArray(catalog.ios)) return null;
  const matching = catalog.ios.filter(row => row?.division === 'Universal' && Number.isSafeInteger(row.version)
    && row.version >= (requiresToken ? 950 : 927) && typeof row.url === 'string' && /^https:\/\/testflight\.apple\.com\/join\/[A-Za-z0-9]{8}$/.test(row.url));
  return matching.sort((a, b) => b.version - a.version)[0]?.url ?? null;
}

export function readDownloadGrant(fragment) {
  const standalone = /^#download=([A-Za-z0-9_-]{43})$/.exec(fragment);
  if (standalone) return {fragment: '', grant: standalone[1]};
  const match = /&download=([A-Za-z0-9_-]{43})$/.exec(fragment);
  return match ? {fragment: fragment.slice(0, match.index), grant: match[1]} : {fragment, grant: null};
}
