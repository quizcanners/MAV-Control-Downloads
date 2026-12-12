import {readInvitation, appLink, readRootSetup, universalTestFlightLink, readDownloadGrant} from './link.mjs';

const messages = {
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
  open.removeAttribute('href');
  byId('install').removeAttribute('href');
  byId('downloadGrant').value = '';
  try {
    const {fragment, grant} = location.origin === 'https://install.prublyda.com' && location.pathname === '/android/'
      ? readDownloadGrant(location.hash) : {fragment: location.hash, grant: null};
    let network, androidInstaller;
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
      open.href = appLink(member.invite, network);
    }
    open.textContent = network ? `Join ${network}` : 'Join network';
    open.hidden = false;
    void showInstaller(androidInstaller, grant, revision);
  } catch (error) {
    const message = messages[error.reason] ?? messages.unknown;
    invalid.textContent = message[ukrainian ? 1 : 0];
    invalid.hidden = false;
  }
}

showInvitation();
window.addEventListener('hashchange', showInvitation);

async function showInstaller(androidInstaller, grant, requestRevision) {
  const android = /Android/i.test(navigator.userAgent);
  const ios = /iPhone|iPad|iPod/i.test(navigator.userAgent)
    || navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1;
  if (android && grant) {
    byId('downloadGrant').value = grant;
    byId('directInstall').hidden = false;
    return;
  }
  if (!android && !ios) return;

  try {
    let url = android && androidInstaller;
    if (ios) {
      const catalogPath = location.hostname === 'install.prublyda.com' ? './catalog.json' : '/catalog.json';
      const response = await fetch(catalogPath, {credentials: 'omit', referrerPolicy: 'no-referrer'});
      if (response.ok) {
        url = universalTestFlightLink(await response.json());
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
  if (android) unavailable.textContent = 'This invitation has no Android installer. Ask the sender for the Universal APK.';
  unavailable.hidden = false;
}
