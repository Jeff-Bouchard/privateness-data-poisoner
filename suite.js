// PrivateNESS - suite.js
// The NESS Suite page: one button that opens the user's own Suite. On this computer when it
// answers there, otherwise through Skywire in a tab. The Suite and Skywire stay separate and optional.
import { DEFAULT_SUITE, hasLostPort, meshLink, normalizeOrigin, normalizeSuiteConfig, parseMeshInput, readComponent } from './suite-core.js';

const $ = id => document.getElementById(id);
const SERVICES = [
  ['NESS TempMail', 'Temporary email', '/'],
  ['NESS Burn', 'Notes and files that expire', '/burn'],
  ['NESS Pay', 'Payment requests', '/invoice'],
  ['NESS Storage', 'Your encrypted vault', '/storage'],
  ['NESS Wormhole', 'Move data between devices', '/wormhole'],
  ['EmerSSH', 'SSH public keys', '/ssh-access'],
  ['NESS Voice', 'Private calls', '/voip'],
  ['Console', 'Your node and its meshes', '/console']
];
const CHECKS = [['skywire', 'Skywire'], ['yggdrasil', 'Yggdrasil'], ['i2p', 'I2P']];

let suite = { ...DEFAULT_SUITE };
let local = { checked: false, ok: false, components: null };

async function send(message) {
  const r = await chrome.runtime.sendMessage(message);
  if (!r || !r.ok) throw new Error((r && r.error) || 'The extension did not answer. Reload this page.');
  return r;
}

async function save(change) {
  const r = await send({ type: 'SET_CONFIG', config: { suite: change } });
  suite = normalizeSuiteConfig(r.config.suite);
}

// Only an answer in the Suite's own format counts; another program on that port does not.
async function checkLocal() {
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), 8000);
  try {
    const r = await fetch(`${suite.localUrl}/api/console/status`, { cache: 'no-store', credentials: 'omit', redirect: 'error', signal: abort.signal });
    const j = await r.json();
    const ok = r.ok && !!j && typeof j.probes === 'boolean' && j.suite !== null && typeof j.suite === 'object' && !Array.isArray(j.suite);
    local = { checked: true, ok, components: ok && j.probes ? j.components : null };
  } catch {
    local = { checked: true, ok: false, components: null };
  } finally { clearTimeout(timer); }
}

function problem(text) {
  $('problem').textContent = text || '';
  $('problem').hidden = !text;
}

function render() {
  const meshReady = !!suite.meshAddress && !hasLostPort(suite.meshAddress);
  const ready = local.ok || meshReady;
  $('mesh-open').disabled = !meshReady;
  $('route').textContent = local.ok
    ? ('Suite answered at ' + suite.localUrl + '.')
    : meshReady
      ? 'Your Suite did not answer directly. Connect will open your saved node through Skywire.'
      : 'Your Suite did not answer. Check the address or add a Skywire node below.';
  $('connect').disabled = !ready;
  for (const b of $('services').querySelectorAll('button')) b.disabled = !ready;

  const rows = [['NESS Suite', { checked: local.checked, ok: local.ok, text: local.ok ? 'Running' : local.checked ? `No answer at ${suite.localUrl}` : 'Not checked' }]];
  for (const [id, name] of CHECKS) rows.push([name, readComponent(local.components, id)]);
  $('checks').replaceChildren(...rows.map(([name, s]) => {
    const row = document.createElement('div');
    const dt = document.createElement('dt'); dt.textContent = name;
    const dd = document.createElement('dd'); dd.textContent = s.text;
    if (s.checked) dd.className = s.ok ? 'ok' : 'bad';
    row.append(dt, dd);
    return row;
  }));

  $('mesh-saved').hidden = !suite.meshAddress;
  $('mesh-address').textContent = suite.meshAddress;
  $('mesh-port').hidden = !hasLostPort(suite.meshAddress);

}

async function refresh() {
  $('again').disabled = true;
  await checkLocal();
  render();
  $('again').disabled = false;
}

async function open(path, viaMesh) {
  problem('');
  if (!viaMesh) {
    await refresh(); // it may have stopped since the page was opened
    if (local.ok) { await chrome.tabs.create({ url: suite.localUrl + path }); return; }
  }
  if (!suite.meshAddress) { problem('Your Suite is not answering. Start it, then try again.'); return; }
  await chrome.tabs.create({ url: meshLink(suite.deskUrl, suite.meshAddress, path === '/suite' ? '/mesh' : path) });
}

function guard(fn) {
  return async event => {
    event?.preventDefault?.();
    try { await fn(event); } catch (e) { problem(String((e && e.message) || e)); }
  };
}

$('services').append(...SERVICES.map(([name, what, path]) => {
  const b = document.createElement('button');
  b.type = 'button';
  const s = document.createElement('strong'); s.textContent = name;
  const d = document.createElement('span'); d.textContent = what;
  b.append(s, d);
  b.disabled = true;
  b.addEventListener('click', guard(() => open(path)));
  return b;
}));
$('connect').disabled = true;
$('connect').addEventListener('click', guard(() => open('/suite')));
$('again').addEventListener('click', guard(refresh));
$('mesh-open').addEventListener('click', guard(() => open('/suite', true)));
$('mesh-forget').addEventListener('click', guard(async () => { await save({ meshAddress: '' }); render(); }));
$('mesh-form').addEventListener('submit', guard(async () => {
  problem('');
  const node = parseMeshInput($('mesh').value);
  const port = hasLostPort(node.address)
    ? '\n\nThis invite names a port, but Skywire in a tab currently opens port 80. It works only if the node also answers there. Ask its owner first if you are not sure: the code can be used once.' : '';
  if (node.invite && !confirm('Open this one-time invite using ' + suite.deskUrl + '? The page can read the invite code. Continue only if you trust it.' + port)) return;
  await save({ meshAddress: node.address }); // the one-time code is never stored
  $('mesh').value = '';
  render();
  if (node.invite) await chrome.tabs.create({ url: meshLink(suite.deskUrl, node.address, node.path) });
}));
$('address-form').addEventListener('submit', guard(async () => {
  $('address-result').textContent = '';
  problem('');
  await save({ localUrl: normalizeOrigin($('local').value), deskUrl: normalizeOrigin($('desk').value) });
  $('local').value = suite.localUrl;
  $('desk').value = suite.deskUrl;
  $('address-result').textContent = 'Saved.';
  await refresh();
}));

(async () => {
  try {
    suite = normalizeSuiteConfig((await send({ type: 'GET_CONFIG' })).config.suite);
    $('local').value = suite.localUrl;
    $('desk').value = suite.deskUrl;
    await refresh();
  } catch (e) { problem(String((e && e.message) || e)); }
})();
