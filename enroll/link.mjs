const prefix = 'MAVJOIN1:';
const identityBytes = 96;
const maximumEnvelopeBytes = identityBytes + 384;

export function readInvitation(fragment) {
  if (typeof fragment !== 'string' || !fragment.startsWith('#invite=') || fragment.length > 659 + 9 + 80 * 12)
    throw new Error('Invalid invitation');
  const [invitation, networkField, ...extra] = fragment.split('&');
  if (invitation.length > 659 || extra.length || networkField !== undefined && !networkField.startsWith('network='))
    throw new Error('Invalid invitation');
  let network = null;
  if (networkField !== undefined) {
    const label = decodeURIComponent(networkField.slice(8));
    if (label.length > 80 || /[<>\p{Cc}\p{Cf}]/u.test(label) || /[\uD800-\uDFFF]/.test(label) || !label.trim())
      throw new Error('Invalid network name');
    network = label.trim();
  }

  const invite = decodeURIComponent(invitation.slice(8));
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
  return {invite, network};
}

export function appLink(invite, network) {
  const link = 'mavcontrol://enroll#invite=' + encodeURIComponent(invite);
  return network ? link + '&network=' + encodeURIComponent(network) : link;
}

export function readRootSetup(fragment) {
  if (typeof fragment !== 'string' || fragment.length > 710) throw new Error('Invalid Root Admin invitation');
  const match = /^#root=([A-Za-z0-9_-]{43})&invite=([^&]+)$/.exec(fragment);
  if (!match) throw new Error('Invalid Root Admin invitation');
  const token = atob(match[1].replace(/-/g, '+').replace(/_/g, '/'));
  if (token.length !== 32 || btoa(token).replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_') !== match[1])
    throw new Error('Invalid Root Admin invitation');
  const {invite} = readInvitation('#invite=' + match[2]);
  return 'https://prublyda.com/enroll/#root=' + match[1] + '&invite=' + encodeURIComponent(invite);
}

// Release selection takes public catalog metadata only. The claim stays in the original tab's fragment.
export function universalInstallLink(catalog, platform) {
  if (catalog?.schema !== 1 || !['ios', 'android'].includes(platform)) return null;
  const rows = platform === 'ios' ? catalog.ios : catalog.packages;
  if (!Array.isArray(rows)) return null;
  const source = platform === 'ios'
    ? /^https:\/\/testflight\.apple\.com\/join\/[A-Za-z0-9]{8}$/
    : /^https:\/\/github\.com\/quizcanners\/MAV-Control-Downloads\/releases\/download\/[A-Za-z0-9._-]+\/[A-Za-z0-9._-]+\.apk$/i;
  // Build 926 was shipped before Root Admin QR support.
  const matching = rows.filter(row => row?.division === 'Universal' && Number.isSafeInteger(row.version) && row.version >= 927
    && (platform === 'ios' || row.platform === 'android-arm64') && typeof row.url === 'string' && source.test(row.url));
  return matching.sort((a, b) => b.version - a.version)[0]?.url ?? null;
}
