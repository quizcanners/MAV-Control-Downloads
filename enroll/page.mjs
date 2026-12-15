import {readInvitation, appLink, readRootSetup, readDownloadGrant} from './link.mjs';

// The public Universal Enrollment group page contains both Get TestFlight and View MAV Control Beta.
// Apple manages available builds. Never forward the invitation fragment or a network-specific group.
const universalTestFlightPage = 'https://testflight.apple.com/join/Hy1mGHfw';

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
  document.title = ukrainian ? 'Приєднатися до мережі · MAV Control' : 'Join network · MAV Control';
  const open = byId('open');
  const invalid = byId('invalid');
  for (const id of ['open', 'install', 'directInstall', 'downloadUnavailable', 'invalid']) byId(id).hidden = true;
  if (retry) retry.hidden = true;
  open.removeAttribute('href');
  byId('install').removeAttribute('href');
  byId('directInstall').removeAttribute('action');
  byId('downloadGrant').value = '';
  try {
    const {fragment, grant} = location.origin === 'https://install.prublyda.com' && location.pathname === '/android/'
      ? readDownloadGrant(location.hash) : {fragment: location.hash, grant: null};
    // This separate installer can be opened in a browser even if an obsolete app intercepts /enroll/.
    if (!fragment && grant) {
      document.title = ukrainian ? 'Завантажити MAV Control' : 'Download MAV Control';
      void showInstaller(null, grant, revision);
      return;
    }
    let network, androidInstaller, memberToken;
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
      memberToken = member.invite.split('.')[1];
      open.href = appLink(member.invite, network);
    }
    open.textContent = network ? (ukrainian ? 'Приєднатися до ' : 'Join ') + network
      : ukrainian ? 'Приєднатися до мережі' : 'Join network';
    open.hidden = false;
    void showInstaller(androidInstaller, grant, revision, memberToken);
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

async function showInstaller(androidInstaller, grant, requestRevision, memberToken) {
  const android = /Android/i.test(navigator.userAgent);
  const windows = !android && /Windows NT/i.test(navigator.userAgent);
  const linux = !android && !windows && /Linux (?:x86_64|amd64)\b/i.test(navigator.userAgent);
  // iPadOS can identify itself as a Mac when requesting a desktop page.
  if (!android && !windows && (/iPhone|iPad|iPod|Macintosh|Mac OS X/i.test(navigator.userAgent)
      || /^Mac/.test(navigator.platform))) {
    const install = byId('install');
    install.href = universalTestFlightPage;
    install.textContent = ukrainian ? 'Завантажити через TestFlight' : 'Download via TestFlight';
    install.hidden = false;
    return;
  }
  const platform = windows ? 'Windows' : linux ? 'Linux' : 'Android';
  const endpoint = windows ? 'https://install.prublyda.com/windows-install/request'
    : linux ? 'https://install.prublyda.com/linux-install/request'
    : 'https://install.prublyda.com/android-install/request';
  // A manually attached recovery grant is Android-only. Desktop uses the Member token when available.
  if ((windows || linux || android && !grant) && memberToken) {
    grant = null;
    try {
      const input = new TextEncoder().encode('MAV-LITE-1\n' + memberToken);
      const bytes = await crypto.subtle.digest('SHA-256', input);
      if (requestRevision !== revision) return;
      grant = btoa(String.fromCharCode(...new Uint8Array(bytes))).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
    } catch { /* The invitation still opens on an installed device. */ }
  }
  if ((android || windows || linux) && (grant || memberToken)) {
    // The grant leaves the browser only on click. Check and redeem on the same platform.
    let status = 0;
    try {
      if (!grant) throw Error('Download permission unavailable');
      const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(grant));
      if (requestRevision !== revision) return;
      const digest = Array.from(new Uint8Array(bytes), b => b.toString(16).padStart(2, '0')).join('');
      const response = await fetch(endpoint, {
        method: 'POST', body: new URLSearchParams({check: digest}), credentials: 'omit',
        cache: 'no-store', referrerPolicy: 'no-referrer', redirect: 'error', signal: AbortSignal.timeout(8000),
      });
      status = response.status;
    } catch { /* Join remains available even when the release host is offline. */ }
    if (requestRevision !== revision) return;
    if (status === 204) {
      const form = byId('directInstall');
      form.action = endpoint;
      const button = form.querySelector('button');
      button.textContent = windows || linux ? (ukrainian ? `Завантажити для ${platform}` : `Download for ${platform}`)
        : (ukrainian ? 'Завантажити застосунок' : 'Download app');
      byId('downloadGrant').value = grant;
      form.hidden = false;
    } else {
      const message = byId('downloadUnavailable');
      message.textContent = status === 404
        ? (ukrainian ? `Завантаження для ${platform} за цим посиланням недоступне.` : `${platform} download unavailable for this link.`)
        : status === 503
          ? (ukrainian ? `Версія для ${platform} ще не готова.` : `${platform} download isn’t ready yet.`)
          : (ukrainian ? `Не вдалося перевірити доступність версії для ${platform}.` : `Couldn’t check the ${platform} download.`);
      message.hidden = false;
      if (retry) retry.hidden = false;
    }
    return;
  }
  if (!android && !grant) return;
  if (android && androidInstaller) {
    const install = byId('install');
    install.href = androidInstaller;
    install.hidden = false;
    return;
  }
  const unavailable = byId('downloadUnavailable');
  unavailable.textContent = android
    ? (ukrainian ? 'Завантаження для Android за цим посиланням недоступне.' : 'Android download unavailable for this link.')
    : (ukrainian ? 'Сумісна версія наразі недоступна.' : 'Compatible download currently unavailable.');
  unavailable.hidden = false;
}
