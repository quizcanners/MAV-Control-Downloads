import {readInvitation, appLink, readRootSetup, universalAndroidLink, universalTestFlightLink} from './link.mjs';

try {
  const open = document.getElementById('open');
  let network, androidInstaller;
  if (location.hash.startsWith('#root=')) {
    const setup = readRootSetup(location.hash);
    ({network, androidInstaller} = setup);
    const target = new URL(setup.app);
    open.href = location.origin === target.origin
      ? 'https://install.prublyda.com/root-admin/' + location.hash
      : target.href;
  } else {
    const member = readInvitation(location.hash);
    network = member.network;
    open.href = appLink(member.invite, network);
  }
  open.textContent = network ? `Join ${network}` : 'Join network';
  open.hidden = false;
  void showInstaller(androidInstaller);
} catch {
  document.getElementById('invalid').hidden = false;
}

async function showInstaller(androidInstaller) {
  const android = /Android/i.test(navigator.userAgent);
  const ios = /iPhone|iPad|iPod/i.test(navigator.userAgent)
    || navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1;
  if (!android && !ios) return;

  try {
    let url = android && androidInstaller;
    if (!url) {
      const catalogPath = location.hostname === 'install.prublyda.com' ? './catalog.json' : '/catalog.json';
      const response = await fetch(catalogPath, {credentials: 'omit', referrerPolicy: 'no-referrer'});
      if (response.ok) {
        const catalog = await response.json();
        url = ios ? universalTestFlightLink(catalog) : universalAndroidLink(catalog);
      }
    }
    if (url) {
      const install = document.getElementById('install');
      install.href = url;
      install.hidden = false;
      return;
    }
  } catch { /* The invitation remains usable when the catalog cannot be checked. */ }
  document.getElementById('downloadUnavailable').hidden = false;
}
