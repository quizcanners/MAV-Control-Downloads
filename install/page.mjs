import {validName} from '../join/invitation.mjs';
import {readHandoff, handoffFragment, appLink, compatible} from './handoff.mjs';

const node = id => document.getElementById(id);
let worker, objectUrl, state = 'idle';
let refreshControls;
function release() {
  worker?.terminate(); worker = undefined;
  if (objectUrl) URL.revokeObjectURL(objectUrl);
  objectUrl = undefined;
}
window.addEventListener('pagehide', () => {
  const interrupted = state === 'downloading' || state === 'cancelling' || state === 'ready';
  release();
  if (!interrupted) return;
  state = 'idle';
  node('save').hidden = true; node('save').removeAttribute('href');
  node('cancel').hidden = true;
  node('status').textContent = 'За потреби завантажте інсталятор знову. / Download the installer again if needed.';
  refreshControls?.();
});
window.addEventListener('pageshow', () => refreshControls?.());
window.addEventListener('hashchange', () => { release(); location.reload(); });
try {
  const entry = readHandoff(location.hash), name = node('name'), open = node('open');
  const fromUpdates = entry.fromUpdates, member = entry.setup === 'member';
  const needsName = !entry.installOnly && !member;
  const releaseDownload = node('releaseDownload'), filePicker = node('filePicker'), pick = node('pick');
  if (entry.setup === 'install') document.title = 'MAV Control · Установити / Install';
  const supported = compatible(entry.descriptor.platform, navigator.userAgent);
  pick.hidden = !fromUpdates || !supported;
  const label = { 'android-arm64': 'Android ARM64', 'windows-x64': 'Windows x64', 'linux-x64': 'Linux x64' }[entry.descriptor.platform];
  if (!needsName) for (const element of [node('nameLabel'), name, node('nameIssue')]) element.hidden = true;
  if (entry.installOnly) {
    node('inviter').hidden = true;
    open.parentElement.hidden = true;
    node('joinHelp').hidden = true;
    node('downloadHeading').hidden = true;
    node('resume').hidden = fromUpdates;
    if (!fromUpdates)
      node('resume').textContent = 'Після встановлення поверніться до запрошення Root Admin. / After installing, return to the Root Admin invitation.';
  } else if (member) node('inviter').textContent = entry.network ? `Приєднатися до ${entry.network} / Join ${entry.network}` : 'Приєднатися до мережі / Join network';
  else node('inviter').textContent = 'Запрошує / Invited by: ' + entry.inviter;
  node('package').textContent = label + ' · ' + entry.descriptor.division + ' · ' + entry.descriptor.channel + ' · ' + entry.descriptor.version;
  node('journey').hidden = false;
  if (!supported) node('platformIssue').textContent = 'Інсталятор призначений для ' + label + '. Відкрийте цю сторінку на тому пристрої. / This installer requires ' + label + '. Open this page on that device.';
  name.value = entry.name ?? '';
  function refresh() {
    const value = name.value.trim(), okay = !needsName || validName(value);
    open.setAttribute('aria-disabled', String(!okay));
    if (okay && !entry.installOnly) open.href = appLink(entry, value); else open.removeAttribute('href');
    history.replaceState(null, '', location.pathname + handoffFragment(entry, value));
    node('nameIssue').textContent = okay ? '' : 'Введіть ім’я щонайменше з 5 символів / Enter a name of at least 5 characters';
    const busy = state === 'downloading' || state === 'cancelling';
    node('prepare').disabled = !okay || !supported || busy;
    pick.disabled = busy;
    releaseDownload.hidden = busy || state === 'ready' || !releaseDownload.hasAttribute('href');
  }
  refreshControls = refresh;
  name.addEventListener('input', refresh);
  node('cancel').addEventListener('click', () => {
    if (state !== 'downloading') return;
    state = 'cancelling'; worker.postMessage({type: 'cancel'});
    node('cancel').disabled = true;
    node('status').textContent = 'Скасовуємо / Cancelling…';
  });
  node('prepare').addEventListener('click', () => prepare());
  pick.addEventListener('click', () => filePicker.click());
  filePicker.addEventListener('change', () => {
    const file = filePicker.files[0];
    filePicker.value = '';
    if (file) prepare(file);
  });

  function prepare(file) {
    if ((needsName && !validName(name.value.trim())) || !supported || state === 'downloading' || state === 'cancelling') return;
    release(); state = 'downloading'; node('save').hidden = true; node('save').removeAttribute('href');
    node('cancel').hidden = false; node('cancel').disabled = false;
    node('status').textContent = file ? 'Перевіряємо файл / Verifying file…'
      : 'Завантажуємо та перевіряємо / Downloading and verifying…';
    refresh();
    function fail(code, downloadUrl) {
      release(); state = 'failed'; node('cancel').hidden = true;
      if (downloadUrl && code !== 'cancelled') releaseDownload.href = downloadUrl;
      node('status').textContent = code === 'cancelled' ? 'Скасовано / Cancelled'
        : downloadUrl
          ? 'Сервер інсталятора недоступний. Завантажте збірку та виберіть файл тут. / Installer server unavailable. Download the build, then choose the file here.'
          : 'Не вдалося перевірити інсталятор. Повторіть спробу або попросіть нове посилання. / The installer could not be verified. Retry or ask the inviter for a new link.';
      refresh();
    }
    try {
      worker = new Worker('./download-worker.mjs', {type: 'module'});
      worker.onerror = () => fail('worker');
      worker.onmessage = event => {
        const data = event.data;
        if (data?.type === 'progress' && state === 'downloading') {
          node('status').textContent = (file ? 'Перевіряємо файл / Verifying file: '
            : 'Завантажуємо та перевіряємо / Downloading and verifying: ')
            + Math.min(100, Math.floor(100 * data.received / entry.descriptor.size)) + '%';
        } else if (data?.type === 'ready' && state === 'downloading' && data.file instanceof Blob
            && data.file.size > 0 && data.file.size <= entry.descriptor.size - 56) {
          objectUrl = URL.createObjectURL(data.file); state = 'ready';
          const save = node('save'); save.href = objectUrl; save.download = entry.descriptor.filename; save.hidden = false;
          node('cancel').hidden = true;
          node('status').textContent = 'Інсталятор перевірено. Збережіть і встановіть його. / Installer verified. Save and install it.';
          refresh(); // Keep the prepared file's exclusive owner until this page releases its Save URL.
        } else if (data?.type === 'error') fail(data.code, data.downloadUrl);
        else if (data?.type === 'ready') fail(state === 'cancelling' ? 'cancelled' : 'integrity');
      };
      const key = entry.key.slice().buffer;
      worker.postMessage({descriptor: entry.descriptor, key, fromUpdates, file}, [key]);
    } catch { fail('worker'); }
  }
  refresh();
} catch {
  release(); node('journey').hidden = true;
  node('inviter').textContent = 'Недійсне посилання. Попросіть новий QR-код. / Invalid installation link. Ask for a new QR code.';
}
