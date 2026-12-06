import {readInvitation, appLink} from './link.mjs';

try {
  const invite = readInvitation(location.hash);
  const open = document.getElementById('open');
  open.href = appLink(invite);
  open.hidden = false;
} catch {
  document.getElementById('invalid').hidden = false;
}
