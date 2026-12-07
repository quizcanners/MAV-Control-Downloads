import {readInvitation, appLink, readRootSetup, universalTestFlightLink} from './link.mjs';

try {
  const open = document.getElementById('open');
  if (location.hash.startsWith('#root=')) {
    const {app, androidInstaller} = readRootSetup(location.hash);
    const target = new URL(app);
    if (location.origin === target.origin) {
      open.href = 'https://install.prublyda.com/root-admin/' + target.hash;
      open.textContent = 'Continue Root Admin setup';
    } else {
      open.href = target.href;
      void showInstaller(androidInstaller);
    }
  } else {
    const {invite, network} = readInvitation(location.hash);
    open.href = appLink(invite, network);
  }
  open.hidden = false;
} catch {
  document.getElementById('invalid').hidden = false;
}

async function showInstaller(androidInstaller) {
  const android = /Android/i.test(navigator.userAgent);
  const ios = /iPhone|iPad|iPod/i.test(navigator.userAgent)
    || navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1;
  if (!android && !ios) return;
  try {
    let url = androidInstaller;
    if (ios) {
      const response = await fetch('./catalog.json', {credentials: 'omit', referrerPolicy: 'no-referrer'});
      if (!response.ok) return;
      url = universalTestFlightLink(await response.json());
    }
    if (!url) return;
    const install = document.getElementById('install');
    install.href = url;
    install.hidden = false;
  } catch { /* An installed app can still open the invitation. */ }
}
