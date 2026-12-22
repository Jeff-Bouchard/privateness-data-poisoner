// PrivateNESS - suite-core.js
// Pure helpers for the NESS Suite page and the service worker. No DOM, no network.

export const DEFAULT_SUITE = Object.freeze({
  // The Suite on this computer (NESS hub default port).
  localUrl: 'http://127.0.0.1:46601',
  // The page that runs Skywire in a browser tab, used exactly as Skycoin publishes it.
  deskUrl: 'https://skywire.dev',
  // The user's own node on Skywire: <53-character key>.skynet, with :<port> unless it is 80.
  meshAddress: ''
});

const B32 = 'abcdefghijklmnopqrstuvwxyz234567';
const SITE_RE = /^([a-z2-7]{53}|0[23][0-9a-f]{64})(?:\.skynet)?(?::([0-9]{1,5}))?(\/[^\s]*)?$/i;

export function keyToLabel(hex) {
  const bytes = hex.match(/../g).map(h => parseInt(h, 16));
  let bits = 0, value = 0, out = '';
  for (const b of bytes) {
    value = (value << 8) | b; bits += 8;
    while (bits >= 5) { out += B32[(value >>> (bits - 5)) & 31]; bits -= 5; value &= (1 << bits) - 1; }
  }
  if (bits) out += B32[(value << (5 - bits)) & 31];
  return out;
}

export function labelToKey(label) {
  if (!/^[a-z2-7]{53}$/i.test(label)) return '';
  let bits = 0, value = 0, out = '';
  for (const c of label.toLowerCase()) {
    value = (value << 5) | B32.indexOf(c); bits += 5;
    if (bits >= 8) { out += ((value >>> (bits - 8)) & 255).toString(16).padStart(2, '0'); bits -= 8; value &= (1 << bits) - 1; }
  }
  // 53 characters hold 265 bits: 264 of key and one that must be zero.
  return /^0[23][0-9a-f]{64}$/.test(out) && value === 0 ? out : '';
}

function isPrivateHost(host) {
  const h = String(host || '').replace(/^\[|\]$/g, '').toLowerCase();
  if (h === 'localhost' || h === '::1') return true;
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(h);
  if (!m) return false;
  const [a, b] = [Number(m[1]), Number(m[2])];
  return a === 127 || a === 10 || (a === 192 && b === 168) || (a === 172 && b >= 16 && b <= 31);
}

// An origin, never a path or credentials. Plain http is accepted only for this computer or the LAN.
export function normalizeOrigin(input) {
  let u;
  try { u = new URL(String(input || '').trim()); } catch { throw new Error('That is not a complete address.'); }
  if (u.username || u.password) throw new Error('Leave user names and passwords out of the address.');
  if (u.protocol !== 'https:' && !(u.protocol === 'http:' && isPrivateHost(u.hostname))) {
    throw new Error('Use https, or http for an address on this computer or your own network.');
  }
  return u.origin;
}

// Accepts what the Suite console shows: an invite link, a .skynet address, or <key>:<port>. No port means 80.
export function parseMeshInput(input) {
  let text = String(input || '').trim();
  if (!text) throw new Error('Paste your invite link or your node\'s Skywire address.');
  if (text.length > 2048) throw new Error('That is too long to be a Skywire address.');
  if (/^https:\/\//i.test(text)) {
    const u = new URL(text);
    const h = new URLSearchParams(u.hash.replace(/^#/, ''));
    const site = u.searchParams.get('skynet') || h.get('skynet');
    if (site) text = site;
  }
  text = text.replace(/^https?:\/\//i, '');
  const m = SITE_RE.exec(text);
  if (!m) throw new Error('This is not a Skywire node address. It looks like <key>.skynet.');
  const label = m[1].length === 66 ? keyToLabel(m[1].toLowerCase()) : m[1].toLowerCase();
  if (!labelToKey(label)) throw new Error('The Skywire key in this address is damaged. Copy it again.');
  const port = m[2] ? Number(m[2]) : 80;
  if (port < 1 || port > 65535) throw new Error('The port in this address is not valid.');
  const path = m[3] || '';
  return { address: port === 80 ? `${label}.skynet` : `${label}.skynet:${port}`, path, invite: /^\/mesh\/pair\/[\w-]+$/.test(path) };
}

// Skywire's tab browser drops the port of a .skynet address and always asks for port 80
// (deskhost/browseorigin_js.go reads URL.hostname; seen at commit a199b751, December 2026).
export function hasLostPort(address) { return /:\d+$/.test(address || ''); }

// Skywire reads the same keys after '#'. A fragment never leaves the browser, so the site that
// serves the desk sees neither which node is opened nor a one-time invite code.
export function meshLink(deskUrl, address, path) {
  const site = `${address}${path && path.startsWith('/') ? path : '/mesh'}`;
  return `${normalizeOrigin(deskUrl)}/#skynet=${encodeURIComponent(site)}&kiosk=1`;
}

export function normalizeSuiteConfig(raw) {
  const out = { ...DEFAULT_SUITE };
  try { if (raw?.localUrl) out.localUrl = normalizeOrigin(raw.localUrl); } catch {}
  try { if (raw?.deskUrl) out.deskUrl = normalizeOrigin(raw.deskUrl); } catch {}
  try { if (raw?.meshAddress) out.meshAddress = parseMeshInput(raw.meshAddress).address; } catch {}
  return out;
}

// Pages the extension leaves completely alone: the user's own Suite, the Skywire desk, and the
// node's .skynet name when Skywire's resolving proxy is in use.
export function suiteOrigins(raw) {
  const s = normalizeSuiteConfig(raw);
  return [s.localUrl, s.deskUrl, ...(s.meshAddress ? [`http://${s.meshAddress}`] : [])];
}

// {checked, ok} stays two facts: a check that did not run is never shown as a pass or a failure.
export function readComponent(components, id) {
  const c = components && components[id];
  if (!c || typeof c.state !== 'string') return { checked: false, ok: false, text: 'Not checked' };
  const via = String(c.via || '').slice(0, 120);
  if (c.state === 'live') {
    return via === 'process'
      ? { checked: false, ok: false, text: 'Program found, but its port did not answer' }
      : { checked: true, ok: true, text: via ? `Running (${via})` : 'Running' };
  }
  if (c.state === 'down') return { checked: true, ok: false, text: via ? `Not running (${via})` : 'Not running' };
  if (c.state === 'absent') return { checked: true, ok: false, text: 'Not installed on this computer' };
  return { checked: false, ok: false, text: 'Not checked' };
}
