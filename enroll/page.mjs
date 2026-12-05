import {readInvitation, appLink, testFlightLink} from './link.mjs';

const $ = id => document.getElementById(id);

try {
  const invitation = readInvitation(location.hash);
  $('open').href = appLink(invitation);
  $('actions').hidden = false;
  $('invalid').hidden = true;

  $('copy').addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(invitation);
      $('status').textContent = 'Invitation copied. / Запрошення скопійовано.';
    } catch {
      $('manual').value = invitation;
      $('manual').hidden = false;
      $('manual').select();
    }
  });

  const device = navigator.userAgent;
  const apple = /iPhone|iPad|iPod/i.test(device) || navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1;
  if (apple) {
    $('apple').hidden = false;
    try {
      const response = await fetch('/catalog.json', {credentials: 'omit', redirect: 'error', referrerPolicy: 'no-referrer'});
      if (response.ok) {
        const link = testFlightLink(await response.json());
        if (link) {
          $('install').href = link;
          $('install').hidden = false;
          $('need-invite').hidden = true;
        }
      }
    } catch {
      // The original invitation remains available while the catalogue is offline.
    }
  } else {
    $('other').hidden = false;
  }
} catch {
  $('invalid').hidden = false;
}
