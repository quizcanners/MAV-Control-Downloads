import {readInvitation, appLink, readRootSetup, universalTestFlightLink, readDownloadGrant} from './link.mjs';

try {
  const open = document.getElementById('open');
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
  void showInstaller(androidInstaller, grant);
} catch {
  document.getElementById('invalid').hidden = false;
}

async function showInstaller(androidInstaller, grant) {
  const android = /Android/i.test(navigator.userAgent);
  const ios = /iPhone|iPad|iPod/i.test(navigator.userAgent)
    || navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1;
  if (android && grant) {
    document.getElementById('downloadGrant').value = grant;
    document.getElementById('directInstall').hidden = false;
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
    if (url) {
      const install = document.getElementById('install');
      install.href = url;
      install.hidden = false;
      return;
    }
  } catch { /* The invitation remains usable when the catalog cannot be checked. */ }
  const unavailable = document.getElementById('downloadUnavailable');
  if (android) unavailable.textContent = 'This invitation has no Android installer. Ask the sender for the Universal APK.';
  unavailable.hidden = false;
}
