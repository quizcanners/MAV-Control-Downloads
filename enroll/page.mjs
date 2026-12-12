import {readInvitation, appLink, readRootSetup, universalTestFlightLink, readDownloadGrant} from './link.mjs';

const messages = {
  upgrade: ['This invitation needs a newer version of MAV Control.', 'Для цього запрошення потрібна новіша версія MAV Control.'],
  missing: ['The link is missing the invitation.', 'У посиланні немає запрошення.'],
  length: ['The invitation link is too long.', 'Посилання на запрошення задовге.'],
  format: ['Unrecognized invitation format.', 'Невідомий формат запрошення.'],
  encoding: ['The invitation link is damaged.', 'Посилання на запрошення пошкоджено.'],
  code: ['The invitation code is incomplete or damaged.', 'Код запрошення неповний або пошкоджений.'],
  identity: ['The network details are incomplete or damaged.', 'Дані мережі неповні або пошкоджені.'],
  name: ['The network name is invalid.', 'Некоректна назва мережі.'],
  endpoint: ['The invitation has an invalid server address.', 'У запрошенні некоректна адреса сервера.'],
  root: ['The Root Admin link is incomplete or damaged.', 'Посилання Root Admin неповне або пошкоджене.'],
  unknown: ['Could not read the invitation link.', 'Не вдалося прочитати запрошення.'],
};

const byId = id => document.getElementById(id);
const ukrainian = /^uk(-|$)/i.test(navigator.language);
let revision = 0;
function showInvitation() {
  // A second scan can change only the fragment in an already open tab.
  revision++;
  const open = byId('open');
  const invalid = byId('invalid');
  for (const id of ['open', 'install', 'directInstall', 'downloadUnavailable', 'invalid']) byId(id).hidden = true;
  if (retry) retry.hidden = true;
  open.removeAttribute('href');
  byId('install').removeAttribute('href');
  byId('downloadGrant').value = '';
  try {
    const {fragment, grant} = location.origin === 'https://install.prublyda.com' && location.pathname === '/android/'
      ? readDownloadGrant(location.hash) : {fragment: location.hash, grant: null};
    // This separate installer can be opened in a browser even if an obsolete app intercepts /enroll/.
    if (!fragment && grant) {
      void showInstaller(null, grant, revision, true);
      return;
    }
    let network, androidInstaller, liteToken, requiresToken = false;
    if (fragment.startsWith('#root=')) {
      const setup = readRootSetup(fragment);
      ({network, androidInstaller} = setup);
      const target = new URL(setup.app);
      open.href = location.origin === target.origin
        ? 'https://install.prublyda.com/root-admin/' + fragment
        : target.href;
    } else {
      const member = readInvitation(fragment);
      network = member.network;
      requiresToken = member.invite.includes('.');
      if (requiresToken) liteToken = member.invite.split('.')[1];
      open.href = appLink(member.invite, network);
    }
    open.textContent = network ? (ukrainian ? 'Приєднатися до ' : 'Join ') + network
      : ukrainian ? 'Приєднатися до мережі' : 'Join network';
    open.hidden = false;
    void showInstaller(androidInstaller, grant, revision, requiresToken, liteToken);
  } catch (error) {
    const message = messages[error.reason] ?? messages.unknown;
    invalid.textContent = message[ukrainian ? 1 : 0];
    invalid.hidden = false;
  }
}

// A cached copy of the previous HTML can load the new module during publication.
const retry = byId('retryDownload');
if (retry) {
  retry.textContent = ukrainian ? 'Повторити' : 'Try again';
  retry.onclick = showInvitation;
}
showInvitation();
window.addEventListener('hashchange', showInvitation);

async function showInstaller(androidInstaller, grant, requestRevision, requiresToken, liteToken) {
  const android = /Android/i.test(navigator.userAgent);
  const ios = /iPhone|iPad|iPod/i.test(navigator.userAgent)
    || navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1;
  if (android && !grant && liteToken) {
    try {
      const input = new TextEncoder().encode('MAV-LITE-1\n' + liteToken);
      const bytes = await crypto.subtle.digest('SHA-256', input);
      if (requestRevision !== revision) return;
      grant = btoa(String.fromCharCode(...new Uint8Array(bytes))).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
    } catch { /* The invitation still opens on an installed device. */ }
  }
  if (android && grant) {
    // An ordinary scan only checks availability. The grant leaves the browser on the user's click.
    let status = 0;
    try {
      const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(grant));
      if (requestRevision !== revision) return;
      const digest = Array.from(new Uint8Array(bytes), b => b.toString(16).padStart(2, '0')).join('');
      const response = await fetch('https://install.prublyda.com/android-install/request', {
        method: 'POST', body: new URLSearchParams({check: digest}), credentials: 'omit',
        cache: 'no-store', referrerPolicy: 'no-referrer', redirect: 'error', signal: AbortSignal.timeout(8000),
      });
      status = response.status;
    } catch { /* Join remains available even when the release host is offline. */ }
    if (requestRevision !== revision) return;
    if (status === 204) {
      byId('downloadGrant').value = grant;
      byId('directInstall').hidden = false;
    } else {
      const message = byId('downloadUnavailable');
      message.textContent = status === 404
        ? (ukrainian ? 'Завантаження для Android за цим посиланням недоступне.' : 'Android download unavailable for this link.')
        : status === 503
          ? (ukrainian ? 'Версія для Android ще не готова.' : 'Android download isn’t ready yet.')
          : (ukrainian ? 'Не вдалося перевірити доступність версії для Android.' : 'Couldn’t check the Android download.');
      message.hidden = false;
      if (retry) retry.hidden = false;
    }
    return;
  }
  if (!android && !ios && !grant) return;

  try {
    let url = android && androidInstaller;
    if (ios) {
      const catalogPath = location.hostname === 'install.prublyda.com' ? './catalog.json' : '/catalog.json';
      const response = await fetch(catalogPath, {credentials: 'omit', referrerPolicy: 'no-referrer',
        cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(8000)});
      if (response.ok) {
        url = universalTestFlightLink(await response.json(), requiresToken);
      }
    }
    if (requestRevision !== revision) return;
    if (url) {
      const install = byId('install');
      install.href = url;
      install.hidden = false;
      return;
    }
  } catch { /* The invitation remains usable when the catalog cannot be checked. */ }
  if (requestRevision !== revision) return;
  const unavailable = byId('downloadUnavailable');
  unavailable.textContent = android
    ? (ukrainian ? 'Завантаження для Android за цим посиланням недоступне.' : 'Android download unavailable for this link.')
    : (ukrainian ? 'Сумісна версія наразі недоступна.' : 'Compatible download currently unavailable.');
  unavailable.hidden = false;
}
