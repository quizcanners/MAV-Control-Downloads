import {readInvitation, validName, openLink} from '../join/invitation.mjs';

const fields = ['invite', 'name', 'build', 'platform', 'file', 'size', 'sha256', 'setup'];
const encoder = new TextEncoder();

export function readHandoff(fragment) {
  if (typeof fragment !== 'string' || fragment.length > 4096) throw Error('Invalid installation link');
  const values = new Map();
  for (const pair of fragment.replace(/^#/, '').split('&')) {
    const equals = pair.indexOf('=');
    const field = pair.slice(0, equals);
    if (equals < 1 || !fields.includes(field) || values.has(field)) throw Error('Invalid installation link');
    values.set(field, decodeURIComponent(pair.slice(equals + 1).replace(/\+/g, ' ')));
  }
  const setup = values.get('setup');
  const installOnly = setup === 'root-admin' || setup === 'install';
  if (values.has('setup') && (!installOnly || values.has('invite') || values.has('name'))) throw Error('Invalid installer setup');
  for (const field of fields) if (field !== 'name' && field !== 'setup' && !(installOnly && field === 'invite')
      && !values.has(field)) throw Error('Incomplete installation link');
  const entry = installOnly ? {name: ''} : readInvitation('#invite=' + encodeURIComponent(values.get('invite'))
    + (values.has('name') ? '&name=' + encodeURIComponent(values.get('name')) : ''));
  const build = values.get('build');
  const platform = values.get('platform'), filename = values.get('file'), sizeText = values.get('size');
  const [prefix, division, channel, version, source, ...capability] = build.split('|');
  const scoped = setup === 'install';
  const keyText = capability.at(-1);
  if ((scoped ? prefix !== 'mavkey:2' || capability.length !== 2 || capability[0] !== platform
      : prefix !== 'mavkey:1' || capability.length !== 1)
      || !/^[A-Za-z0-9][A-Za-z0-9_-]{0,47}$/.test(division)
      || !['test', 'stable'].includes(channel) || !/^[1-9][0-9]{0,9}$/.test(version)
      || Number(version) > 2147483647 || !/^[a-f0-9]{40}$/.test(source)
      || !/^[A-Za-z0-9+/]{43}=$/.test(keyText)) throw Error('Invalid build identity');
  const key = Uint8Array.from(atob(keyText), c => c.charCodeAt(0));
  if (key.length !== 32 || btoa(String.fromCharCode(...key)) !== keyText) throw Error('Invalid build key');
  const sha256 = values.get('sha256');
  if (!['android-arm64', 'windows-x64'].includes(platform)
      || !/^[A-Za-z0-9][A-Za-z0-9._ -]{0,159}$/.test(filename)
      || !filename.toLowerCase().endsWith(platform === 'android-arm64' ? '.apk' : '.exe')
      || !/^[1-9][0-9]{0,9}$/.test(sizeText) || Number(sizeText) < 57 || Number(sizeText) >= 2147483648
      || !/^[a-fA-F0-9]{64}$/.test(sha256)) throw Error('Invalid installer identity');
  // Re-encoding is canonical and must retain the same small envelope, including Unicode names.
  if (encoder.encode(fragment).length > 4096) throw Error('Installation link exceeds its limit');
  if (setup === 'root-admin' && (division !== 'Universal' || Number(version) < 927 || platform !== 'android-arm64'))
    throw Error('Root Admin setup requires a compatible Universal Android installer');
  return {...entry, setup, installOnly, descriptor: {platform, filename, size: Number(sizeText), sha256: sha256.toLowerCase(),
    division, channel, version: Number(version), source}, key, build};
}

export function handoffFragment(entry, name) {
  const invitation = entry.installOnly ? {setup: entry.setup} : {invite: entry.invitation, ...(validName(name) ? {name} : {})};
  const values = {...invitation, build: entry.build,
    platform: entry.descriptor.platform, file: entry.descriptor.filename, size: String(entry.descriptor.size), sha256: entry.descriptor.sha256};
  const fragment = '#' + Object.entries(values).map(([key, value]) => key + '=' + encodeURIComponent(value)).join('&');
  readHandoff(fragment);
  return fragment;
}

export function appLink(entry, name) {
  // Package capability stays in the browser. The installed app receives only the existing named invitation.
  return entry.installOnly ? null : openLink(entry.invitation, name);
}

export function compatible(platform, userAgent) {
  return platform === 'android-arm64' ? /Android/i.test(userAgent)
    : platform === 'windows-x64' && /Windows NT/i.test(userAgent) && !/Android/i.test(userAgent);
}
