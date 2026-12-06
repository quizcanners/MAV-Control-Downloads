import {readInvitation, appLink} from './link.mjs?v=3';

try {
  const {invite, network} = readInvitation(location.hash);
  const open = document.getElementById('open');
  open.href = appLink(invite, network);
  open.hidden = false;
} catch {
  document.getElementById('invalid').hidden = false;
}
