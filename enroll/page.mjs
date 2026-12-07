import {readInvitation, appLink, readRootSetup, universalInstallLink} from './link.mjs';

try {
  const open = document.getElementById('open');
  if (location.hash.startsWith('#root=')) {
    const target = new URL(readRootSetup(location.hash));
    if (location.origin === target.origin) {
      open.href = 'https://install.prublyda.com/root-admin/' + target.hash;
      open.textContent = 'Continue Root Admin setup';
    } else {
      open.href = target.href;
      void showInstaller();
    }
  } else {
    const {invite, network} = readInvitation(location.hash);
    open.href = appLink(invite, network);
  }
  open.hidden = false;
} catch {
  document.getElementById('invalid').hidden = false;
}

async function showInstaller() {
  const platform = /Android/i.test(navigator.userAgent) ? 'android'
    : /iPhone|iPad|iPod/i.test(navigator.userAgent) || navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1 ? 'ios' : null;
  if (!platform) return;
  try {
    const response = await fetch('./catalog.json', {credentials: 'omit', referrerPolicy: 'no-referrer'});
    if (!response.ok) return;
    const url = universalInstallLink(await response.json(), platform);
    if (!url) return;
    const install = document.getElementById('install');
    install.href = url;
    install.hidden = false;
  } catch { /* An installed app can still open the invitation. */ }
}
