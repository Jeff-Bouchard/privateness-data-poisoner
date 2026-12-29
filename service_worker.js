// PrivateNESS Attribution Resistance - service_worker.js
// Manages configurations, per-origin keys, and messaging.

import { DEFAULT_SUITE, normalizeSuiteConfig, suiteOrigins } from './suite-core.js';

const DEFAULT_CONFIG = {
  // Professional 3-mode model: 'baseline' | 'moderate' | 'strict'
  mode: 'strict',
  // Global protection switch and diagnostics mode
  enabled: true,
  loggingEnabled: false,
  auditMode: false,
  modules: {
    canvasNoise: true,
    audioNoise: true,
    webglNoise: true,
    perfQuantize: true,
    navigatorClamp: true,
    timezone: true,
    storageHygiene: true,
    blockBeacons: true,
    stripHeadersLimited: true,
    poisonConfig: {
      poisonIncludeRid: true,
      poisonIncludeJitter: true,
      poisonIncludeSyntheticPII: false,
      poisonObjective: 'attribution_resistance',
      poisonDebugMarker: false,
      defunctNames: []
    }
  },
  // Show per-tab threats counter in UI (optional)
  statsPerTab: false,
  // User-managed origins where poisoning/suppression should be disabled
  whitelist: [],
  // Exact-origin captures for DNR initiator-based allow overrides
  whitelistExactHosts: [
     'proton.me', 'reddit.com',
  ],
  // User-managed exact path whitelist (origin + pathname, no query/fragment)
  whitelistPaths: [],
  // User-managed blacklist: always block/override allow rules
  blacklist: [],
  // User-managed exact path blacklist (origin + pathname)
  blacklistPaths: [],
  // Exact endpoint paths explicitly wired to Benji deterministic poisoning controls
  benjiEndpoints: [],
  // The user's own NESS Suite and the page that runs Skywire in a tab
  suite: { ...DEFAULT_SUITE },
  emercoinNvs: {
    localRpcUrl: 'http://127.0.0.1:6662/',
    localRpcUser: '',
    publicFallbackUrl: 'https://emerapi.info/graphql',
    publicFallbackEnabled: true,
    wormRecordPrefix: 'worm:'
  },
  // Basic denylist used in page-world sendBeacon overrides and content-side logic
  denyHosts: [
    'www.google-analytics.com', 'analytics.google.com', 'stats.g.doubleclick.net',
    'ssl.google-analytics.com', 'region1.google-analytics.com',
    'api.segment.io', 'cdn.segment.com', 'segment.io',
    'api.amplitude.com', 'amplitude.com', 'api2.amplitude.com',
    'api.mixpanel.com', 'decide.mixpanel.com',
    'facebook.com', 'www.facebook.com', 'connect.facebook.net', 'graph.facebook.com',
    'snapads.com', 'sc-analytics.appspot.com',
    'log.byteoversea.com', 'business-api.tiktok.com', 'analytics.tiktok.com',
    'px.ads.linkedin.com', 'api.linkedin.com',
    'bat.bing.com', 'app.link', 'cdn.branch.io',
    'action.metaffiliation.com', 'click.linksynergy.com', 'track.adform.net',
    'ib.adnxs.com', 'idsync.rlcdn.com', 'collector.github.com'
  ]
};

// The one browser identity used everywhere: page, payload and wired request headers.
// Name and version are the browser's own (Brave says Brave), because its ordinary requests
// already carry them and any other claim would contradict those. The system is always Windows.
let BROWSER_IDENTITY = null;
async function getBrowserIdentity() {
  if (BROWSER_IDENTITY) return BROWSER_IDENTITY;
  const major = (/Chrome\/(\d+)/.exec(navigator.userAgent) || [])[1];
  const brands = navigator.userAgentData?.brands || [];
  let high = {};
  try { high = await navigator.userAgentData.getHighEntropyValues(['fullVersionList', 'uaFullVersion']); } catch {}
  BROWSER_IDENTITY = {
    major: major || '',
    // Not Chromium (Firefox for Android): keep its own name.
    userAgent: major ? `Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${major}.0.0.0 Safari/537.36` : navigator.userAgent,
    brands,
    fullVersionList: high.fullVersionList || brands,
    fullVersion: high.uaFullVersion || '',
    // Brave shows pages a single language; Chrome shows the list.
    languages: brands.some(b => b.brand === 'Brave') ? ['en-US'] : ['en-US', 'en']
  };
  return BROWSER_IDENTITY;
}

const COMPATIBILITY_BYPASS_DOMAINS = [
  'youtube.com', 'youtu.be', 'youtube-nocookie.com', 'googlevideo.com',
  'ytimg.com', 'youtubei.googleapis.com', 'yt3.ggpht.com', 'yt3.googleusercontent.com'
];
function isCompatibilityBypassHost(hostname){
  const host = String(hostname || '').toLowerCase().replace(/\.$/, '');
  return COMPATIBILITY_BYPASS_DOMAINS.some(domain => host === domain || host.endsWith(`.${domain}`));
}

// Ephemeral in-memory recent events (kept for quick access), with persisted backup
let RECENT_EVENTS = [];
const RECENT_KEY = 'recent_events'; // persisted circular buffer
const RECENT_MAX = 100;
const EPHEMERAL_ENDPOINTS = new Map();
const EPHEMERAL_COMPARISONS = new Map();
const ENDPOINT_SESSION_KEY = 'ephemeral_endpoints';
const COMPARISON_INDEX_KEY = 'ephemeral_comparison_index';

// Log changes read, edit and write back, so they run one at a time. Two at once lost entries.
// Never call one inOrder function from inside another: the inner one would wait forever.
let logWrites = Promise.resolve();
function inOrder(change){
  const run = logWrites.then(change);
  logWrites = run.catch(() => {});
  return run;
}

function rememberEphemeral(map, key, value, limit = 100){
  map.set(key, value);
  while (map.size > limit) map.delete(map.keys().next().value);
}

async function rememberEndpoint(endpointId, endpoint){
  // The session outlives the worker. Merge previous endpoints before appending.
  if (!EPHEMERAL_ENDPOINTS.size && chrome.storage.session) {
    const stored = await chrome.storage.session.get(ENDPOINT_SESSION_KEY);
    for (const [id, value] of Object.entries(stored[ENDPOINT_SESSION_KEY] || {})) {
      rememberEphemeral(EPHEMERAL_ENDPOINTS, id, value);
    }
  }
  rememberEphemeral(EPHEMERAL_ENDPOINTS, endpointId, endpoint);
  if (chrome.storage.session) {
    await chrome.storage.session.set({ [ENDPOINT_SESSION_KEY]: Object.fromEntries(EPHEMERAL_ENDPOINTS) });
  }
}

async function getEndpoint(endpointId){
  const key = String(endpointId || '');
  try {
    if (chrome.storage.session) {
      const stored = await chrome.storage.session.get(ENDPOINT_SESSION_KEY);
      const endpoints = stored[ENDPOINT_SESSION_KEY];
      const endpoint = endpoints && typeof endpoints === 'object' ? String(endpoints[key] || '') : '';
      if (endpoint) {
        return endpoint;
      }
    }
  } catch {}
  return EPHEMERAL_ENDPOINTS.get(key) || '';
}

async function logsWithSessionEndpoints(logs){
  let storedEndpoints = {};
  try {
    if (chrome.storage.session) {
      const stored = await chrome.storage.session.get(ENDPOINT_SESSION_KEY);
      if (stored[ENDPOINT_SESSION_KEY] && typeof stored[ENDPOINT_SESSION_KEY] === 'object') storedEndpoints = stored[ENDPOINT_SESSION_KEY];
    }
  } catch {}
  const endpoints = { ...Object.fromEntries(EPHEMERAL_ENDPOINTS), ...storedEndpoints };
  return (Array.isArray(logs) ? logs : []).flatMap(log => {
    const endpointId = String(log?.request?.endpointId || '');
    if (endpointId === 'endpoint:not-applicable') return [{ ...log, request: { ...log.request, endpoint: 'Not applicable' } }];
    const endpoint = String(endpoints[endpointId] || '');
    return endpoint ? [{ ...log, request: { ...log.request, endpoint } }] : [];
  });
}

async function clearEndpoints(){
  EPHEMERAL_ENDPOINTS.clear();
  try { if (chrome.storage.session) await chrome.storage.session.remove(ENDPOINT_SESSION_KEY); } catch {}
}

async function privateToken(prefix, value){
  try {
    const secret = await getOrCreateSecret();
    return `${prefix}:${(await hmacHex(secret, String(value || ''))).slice(0, 16)}`;
  } catch { return `${prefix}:unavailable`; }
}

async function privateRequestDescriptor(url, initiator, method){
  const endpoint = normalizePathKey(url);
  const source = normalizePathKey(initiator);
  const endpointId = await privateToken('endpoint', endpoint);
  const sourceId = await privateToken('source', source);
  if (endpoint) await rememberEndpoint(endpointId, endpoint);
  return { endpointId, sourceId, method: method || 'N/A' };
}

async function rememberComparison(comparisonId, comparison){
  rememberEphemeral(EPHEMERAL_COMPARISONS, comparisonId, comparison);
  try {
    if (!chrome.storage.session) return;
    const stored = await chrome.storage.session.get(COMPARISON_INDEX_KEY);
    const previous = Array.isArray(stored[COMPARISON_INDEX_KEY]) ? stored[COMPARISON_INDEX_KEY] : [];
    const next = previous.filter(id => id !== comparisonId).concat(comparisonId).slice(-100);
    const expired = previous.filter(id => !next.includes(id)).map(id => `comparison:${id}`);
    if (expired.length) await chrome.storage.session.remove(expired);
    await chrome.storage.session.set({ [`comparison:${comparisonId}`]: comparison, [COMPARISON_INDEX_KEY]: next });
  } catch {}
}

async function getComparison(comparisonId){
  const inMemory = EPHEMERAL_COMPARISONS.get(comparisonId);
  if (inMemory) return inMemory;
  try {
    if (!chrome.storage.session) return null;
    const stored = await chrome.storage.session.get(`comparison:${comparisonId}`);
    return stored[`comparison:${comparisonId}`] || null;
  } catch { return null; }
}

async function clearComparisons(){
  EPHEMERAL_COMPARISONS.clear();
  try {
    if (!chrome.storage.session) return;
    const stored = await chrome.storage.session.get(COMPARISON_INDEX_KEY);
    const ids = Array.isArray(stored[COMPARISON_INDEX_KEY]) ? stored[COMPARISON_INDEX_KEY] : [];
    await chrome.storage.session.remove(ids.map(id => `comparison:${id}`).concat(COMPARISON_INDEX_KEY));
  } catch {}
}

// Per-tab threats counter storage key
const TAB_THREATS_KEY = 'tab_threats'; // { [tabId:number]: count }

async function getTabThreats(){
  try { const { tab_threats = {} } = await chrome.storage.local.get(TAB_THREATS_KEY); return (typeof tab_threats === 'object' && tab_threats) ? tab_threats : {}; } catch { return {}; }
}
async function setTabThreats(map){ try { await chrome.storage.local.set({ [TAB_THREATS_KEY]: map||{} }); } catch {} }
async function incTabThreat(tabId){ try { if (typeof tabId !== 'number' || tabId < 0) return; const cfg = await getConfig(); if (!cfg.statsPerTab) return; const m = await getTabThreats(); m[tabId] = (m[tabId]||0) + 1; await setTabThreats(m); } catch {}
}
async function clearTabThreat(tabId){ return inOrder(async () => { try { const m = await getTabThreats(); if (tabId in m){ delete m[tabId]; await setTabThreats(m); } } catch {}
}); }
async function pushRecent(entry){
  try {
    const cfg = await getConfig();
    if (!cfg.enabled || !cfg.loggingEnabled) return;
    RECENT_EVENTS = RECENT_EVENTS.concat(entry).slice(-RECENT_MAX);
    const { recent_events = [] } = await chrome.storage.local.get(RECENT_KEY);
    const next = recent_events.concat(entry).slice(-RECENT_MAX);
    await chrome.storage.local.set({ [RECENT_KEY]: next });
  } catch {}
}
async function countThreat(){
  const { threats_countered = 0 } = await chrome.storage.local.get('threats_countered');
  await chrome.storage.local.set({ threats_countered: (threats_countered || 0) + 1 });
}
async function clearRecent(){ return inOrder(async () => {
  try { RECENT_EVENTS = []; await clearEndpoints(); await clearComparisons(); await chrome.storage.local.remove(RECENT_KEY); } catch {}
}); }

async function clearActivityLogs(){ return inOrder(async () => {
  RECENT_EVENTS = [];
  await clearEndpoints();
  await clearComparisons();
  try { await chrome.storage.local.remove([RECENT_KEY, 'threat_logs', 'threats_countered', TAB_THREATS_KEY]); } catch {}
  try { await chrome.action.setBadgeText({ text: '' }); } catch {}
  try {
    for (const sub of Array.from(LIVE_SUBS)) sub.port.postMessage({ type: 'snapshot', logs: [] });
  } catch {}
}); }

async function purgeLegacyRawLogEntry(entry){
  try {
    const request = entry && entry.request || {};
    const clean = { ...entry };
    clean.request = {
      endpointId: request.endpointId || await privateToken('endpoint', request.url || ''),
      sourceId: request.sourceId || await privateToken('source', request.initiator || ''),
      method: request.method || 'N/A'
    };
    delete clean.preview;
    delete clean.beforePreview;
    delete clean.afterPreview;
    return clean;
  } catch { return { ts: Date.now(), type: 'purged', action: 'legacy_log_removed', request: { endpointId: 'endpoint:purged', sourceId: 'source:purged', method: 'N/A' } }; }
}

async function purgeLegacyRawLogs(){ return inOrder(async () => {
  try {
    const stored = await chrome.storage.local.get([RECENT_KEY, 'threat_logs']);
    const recent = [];
    for (const entry of (Array.isArray(stored[RECENT_KEY]) ? stored[RECENT_KEY] : [])) recent.push(await purgeLegacyRawLogEntry(entry));
    const threats = [];
    for (const entry of (Array.isArray(stored.threat_logs) ? stored.threat_logs : [])) threats.push(await purgeLegacyRawLogEntry(entry));
    await chrome.storage.local.set({ [RECENT_KEY]: recent.slice(-RECENT_MAX), threat_logs: threats.slice(-100) });
    return recent.slice(-RECENT_MAX);
  } catch { return []; }
}); }

 (async function initRecentFromStorage(){
  try {
    const cfg = await getConfig();
    if (!cfg.loggingEnabled) {
      await clearActivityLogs();
      return;
    }
    const recent_events = await purgeLegacyRawLogs();
    if (Array.isArray(recent_events) && recent_events.length) {
      RECENT_EVENTS = recent_events.slice(-RECENT_MAX);
    }
  } catch {}
})();

// Live log: manage subscribers and broadcast
const LIVE_SUBS = new Set(); // each: { port, scope: 'global'|'tab', tabId: number|null, size: 25|50|100 }
function snapshotRecent(size, scope, tabId){
  try {
    const arr = Array.isArray(RECENT_EVENTS) ? RECENT_EVENTS : [];
    const filtered = scope === 'tab' && typeof tabId === 'number'
      ? arr.filter(e => e && typeof e.tabId === 'number' && e.tabId === tabId)
      : arr;
    const n = [25,50,100].includes(size) ? size : 25;
    return filtered.slice(-n);
  } catch { return []; }
}
function broadcastLiveEvent(entry){
  try {
    for (const sub of Array.from(LIVE_SUBS)){
      try {
        if (sub.scope === 'tab') {
          if (!(typeof sub.tabId === 'number' && typeof entry.tabId === 'number' && entry.tabId === sub.tabId)) continue;
        }
        sub.port.postMessage({ type: 'event', entry });
      } catch {}
    }
  } catch {}
}
chrome.runtime.onConnect.addListener((port)=>{
  if (!trustedExtensionPage(port.sender)) { port.disconnect(); return; }
  if (port.name !== 'live-log') return;
  const sub = { port, scope: 'global', tabId: null, size: 25 };
  LIVE_SUBS.add(sub);
  try { port.postMessage({ type: 'snapshot', logs: snapshotRecent(sub.size, sub.scope, sub.tabId) }); } catch {}
  port.onMessage.addListener((msg)=>{
    try {
      if (msg && msg.type === 'subscribe') {
        sub.scope = (msg.scope === 'tab') ? 'tab' : 'global';
        sub.tabId = (typeof msg.tabId === 'number') ? msg.tabId : null;
        sub.size = [25,50,100].includes(msg.size) ? msg.size : 25;
        port.postMessage({ type: 'snapshot', logs: snapshotRecent(sub.size, sub.scope, sub.tabId) });
      }
    } catch {}
  });
  port.onDisconnect.addListener(()=>{ try { LIVE_SUBS.delete(sub); } catch {} });
});

// Register once: DNR rule matched events (feedback)
try {
  if (chrome.declarativeNetRequest && chrome.declarativeNetRequest.onRuleMatchedDebug) {
    chrome.declarativeNetRequest.onRuleMatchedDebug.addListener(info => inOrder(async () => {
      // Allow and header rules are not additional blocked requests.
      if (info.rule?.ruleId >= 1200000000 && info.rule.ruleId < 1300000000) return;
      if (info.rule?.ruleId >= 1400000000) return;
      try {
        const cfg = await getConfig();
        if (!cfg.enabled || !cfg.loggingEnabled) return;
        await countThreat();
        await updateBadge();
        // Build an event entry for logs/recent
        const entry = {
          ts: Date.now(),
          type: 'dnr',
          action: [1,5].includes(info.rule?.ruleId) ? 'redirect' : 'block',
          ruleId: String(info.rule?.ruleId || 'rule'),
          request: await privateRequestDescriptor(
            (info && info.request && info.request.url) ? String(info.request.url) : '',
            (info && info.request && info.request.initiator) ? String(info.request.initiator) : '',
            (info && info.request && info.request.method) ? String(info.request.method) : 'GET'
          )
        };
        if (typeof info.request.tabId === 'number') entry.tabId = info.request.tabId;
        if (cfg.auditMode) {
          entry.ruleId = String(entry.ruleId || 'rule') + ' (audit)';
          entry.action = 'audit';
        }
        await pushRecent(entry);
        // Per-tab increment (if enabled)
        if (typeof info.request.tabId === 'number') { await incTabThreat(info.request.tabId); }
        // Broadcast to live subscribers
        try { broadcastLiveEvent(entry); } catch {}
      } catch (e) {
        // ignore
      }
    }));
  }
} catch {}

// Build and sync DNR dynamic allow rules from whitelist and whitelistPaths
function escapeRegex(str){ return String(str).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }

// Heuristic base-domain extractor (PSL-lite). For ccTLDs, treat common SLDs as part of suffix.
function getBaseDomain(hostname){
  try {
    if (/^[0-9.]+$/.test(hostname)) return hostname;
    const parts = String(hostname||'').toLowerCase().split('.').filter(Boolean);
    if (parts.length <= 2) return parts.join('.');
    const tld = parts[parts.length-1];
    const sld = parts[parts.length-2];
    const commonCcSlds = new Set(['co','com','net','org','gov','ac','edu']);
    if (tld.length === 2 && commonCcSlds.has(sld) && parts.length >= 3) {
      return parts.slice(-3).join('.');
    }
    return parts.slice(-2).join('.');
  } catch { return String(hostname||''); }
}
function normalizeOriginToBase(origin){
  try {
    const u = new URL(origin);
    const base = getBaseDomain(u.hostname);
    return `${u.protocol}//${base}`;
  } catch { return String(origin||''); }
}

// Build and sync DNR dynamic block rules from blacklist and blacklistPaths
function buildBlockRulesFromConfig(cfg) {
  if (!cfg.enabled || cfg.auditMode) return [];
  const rules = [];
  let idBase = 1300000000; // distinct high range from allow rules and static rules
  
  // Track added rules to prevent duplicates
  const addedRules = new Set();
  
  // Higher priority for more specific rules (paths first, then domains)
  const addRule = (rule, isPathRule = false) => { 
    const ruleKey = JSON.stringify(rule.condition);
    if (addedRules.has(ruleKey)) return; // Skip duplicate rules
    
    rule.id = idBase++;
    // Set priority: path rules (3200) > domain rules (3100)
    rule.priority = isPathRule ? 3200 : 3100;
    rules.push(rule);
    addedRules.add(ruleKey);
  };

  // Path-based block (exact host; no subdomain widening)
  for (const pathKey of (cfg.blacklistPaths || [])) {
    try {
      const key = normalizePathKey(pathKey);
      const u = new URL(key);
      const host = escapeRegex(u.hostname);
      const pathEsc = escapeRegex(u.pathname);
      
      // Match exact path or subpaths, but not parent paths
      const rx = `^https?:\\/\\/${host}${pathEsc}(?:\/[^?#]*)?(?:[?#].*)?$`;
      
      addRule({ 
        action: { type: 'block' }, 
        condition: { 
          regexFilter: rx,
          resourceTypes: ['main_frame', 'sub_frame', 'script', 'stylesheet', 'image', 
                         'font', 'object', 'xmlhttprequest', 'ping', 'csp_report', 
                         'media', 'websocket', 'other']
        }
      }, true);
    } catch (e) {
      void e;
    }
  }

  // Origin-based block (base domain + any subdomain)
  for (const origin of (cfg.blacklist || [])) {
    try {
      const u = new URL(origin);
      const base = getBaseDomain(u.hostname);
      const host = escapeRegex(base);
      
      // Match any subdomain of the base domain
      const rx = `^https?:\\/\\/([^/]+\\.)*${host}(?:[:/].*)?$`;
      
      addRule({ 
        action: { type: 'block' }, 
        condition: { 
          regexFilter: rx,
          resourceTypes: ['main_frame', 'sub_frame', 'script', 'stylesheet', 'image', 
                         'font', 'object', 'xmlhttprequest', 'ping', 'csp_report', 
                         'media', 'websocket', 'other']
        }
      }, false);
    } catch (e) {
      void e;
    }
  }
  return rules;
}

async function syncDnrBlacklist(cfg) {
  try {
    if (!chrome.declarativeNetRequest?.updateDynamicRules) return;
    
    // Get current rules to remove (stored + any existing in our reserved block ranges)
    const { dnr_block_rule_ids = [] } = await chrome.storage.local.get('dnr_block_rule_ids');
    const storedIds = Array.isArray(dnr_block_rule_ids) ? dnr_block_rule_ids : [];
    let existingIdsInRange = [];
    try {
      const existing = await chrome.declarativeNetRequest.getDynamicRules();
      const ids = Array.isArray(existing) ? existing.map(r => r.id) : [];
      // Legacy block range: 910000-919999; Current block range: 1300000000-1399999999
      existingIdsInRange = ids.filter(id => (id >= 910000 && id <= 919999) || (id >= 1300000000 && id <= 1399999999));
    } catch {}
    const removeRuleIds = Array.from(new Set([...storedIds, ...existingIdsInRange]));
    
    // Generate new rules
    const addRules = buildBlockRulesFromConfig(cfg);
    
    // Update rules in a single batch
    if (removeRuleIds.length > 0 || addRules.length > 0) {
      await chrome.declarativeNetRequest.updateDynamicRules({ removeRuleIds, addRules });
      
      // Only update storage if the operation was successful
      await chrome.storage.local.set({ 
        dnr_block_rule_ids: addRules.map(r => r.id) 
      });
      
    }
  } catch (e) {
    void e;
  }
}
function hostFromOrigin(origin){ try { return new URL(origin).hostname; } catch { return ''; } }
function normalizePathKey(input){
  try {
    const u = new URL(input);
    return u.origin + u.pathname; // strip query/fragment
  } catch {
    return String(input||'').split('?')[0].split('#')[0];
  }
}
function normalizeBenjiPoisoning(value){
  const input = value && typeof value === 'object' ? value : {};
  let replacementUrl = String(input.replacementUrl || '').trim();
  if (replacementUrl) {
    try {
      const parsed = new URL(replacementUrl);
      if (!['http:', 'https:'].includes(parsed.protocol)) throw new Error();
      if (parsed.username || parsed.password) throw new Error();
      parsed.username = '';
      parsed.password = '';
      parsed.hash = '';
      replacementUrl = parsed.href;
    } catch { replacementUrl = ''; }
  }
  const organizationNames = (Array.isArray(input.organizationNames) ? input.organizationNames : [])
    .map(value => String(value || '').trim()).filter(Boolean).slice(0, 50);
  return {
    screenGeometry: input.screenGeometry !== false,
    browserIdentity: input.browserIdentity !== false,
    directIdentifiers: input.directIdentifiers !== false,
    privateUrls: input.privateUrls !== false,
    geography: input.geography !== false,
    organizations: input.organizations !== false,
    reputation: input.reputation !== false,
    replacementUrl,
    organizationNames
  };
}
function escapeWormXmlAttribute(value){
  return String(value || '')
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}
function createCanonicalWormObject(label, endpoint, poisoning){
  const policy = normalizeBenjiPoisoning(poisoning);
  const booleanAttribute = value => value ? 'true' : 'false';
  const attributes = [
    `screen-geometry="${booleanAttribute(policy.screenGeometry)}"`,
    `browser-identity="${booleanAttribute(policy.browserIdentity)}"`,
    `direct-identifiers="${booleanAttribute(policy.directIdentifiers)}"`,
    `private-urls="${booleanAttribute(policy.privateUrls)}"`,
    `geography="${booleanAttribute(policy.geography)}"`,
    `organizations="${booleanAttribute(policy.organizations)}"`,
    `reputation="${booleanAttribute(policy.reputation)}"`
  ];
  if (policy.replacementUrl) attributes.push(`replacement-url="${escapeWormXmlAttribute(policy.replacementUrl)}"`);
  if (policy.organizationNames.length) attributes.push(`organization-names="${escapeWormXmlAttribute(policy.organizationNames.join(','))}"`);
  return `<worm version="1">\n  <!-- Store as the value of an Emercoin NVS name beginning with worm: -->\n  <hub type="privateness-benji" name="PrivateNESS endpoint policies" tags="deterministic-events,data-poisoning">\n    <!-- One node per exact endpoint URL. Nothing is wired until the user inspects and confirms it. -->\n    <node type="benji-endpoint" name="${escapeWormXmlAttribute(label)}" url="${escapeWormXmlAttribute(endpoint)}" tags="deterministic-events,data-poisoning">\n      <!-- true enables transformation for that category; false preserves it. Optional replacement values apply only to recognized existing fields. -->\n      <poisoning ${attributes.join(' ')}/>\n    </node>\n  </hub>\n</worm>\n`;
}
async function normalizeBenjiEndpoints(bindings){
  const normalized = [];
  for (const binding of (Array.isArray(bindings) ? bindings : [])) {
    try {
      const supplied = new URL(binding && binding.endpoint);
      if (supplied.username || supplied.password) continue;
      const endpoint = normalizePathKey(supplied.href);
      const parsed = new URL(endpoint);
      if (!['http:', 'https:'].includes(parsed.protocol)) continue;
      const label = String(binding.label || 'Private endpoint').slice(0, 200);
      const poisoning = normalizeBenjiPoisoning(binding.poisoning);
      normalized.push({
        id: String(binding.id || crypto.randomUUID()),
        label,
        endpoint,
        endpointId: await privateToken('endpoint', endpoint),
        enabled: binding.enabled !== false,
        poisoning,
        wormObject: createCanonicalWormObject(label, endpoint, poisoning)
      });
    } catch {}
  }
  return normalized;
}

const EMERCOIN_RPC_PASSWORD_KEY = '__emercoin_rpc_password';
const EMERCOIN_READ_METHODS = new Set(['name_show', 'name_filter', 'name_list', 'name_mempool']);
const EMERCOIN_WRITE_METHODS = new Set(['name_new', 'name_update']);
const WORM_NVS_MAX_NAME_BYTES = 512;
const WORM_NVS_MAX_VALUE_BYTES = 20 * 1024;
const WORM_PUBLISH_PLAN_PREFIX = '__worm_publish_plan:';
const WORM_PUBLISH_PLAN_TTL_MS = 2 * 60 * 1000;

function normalizeEmercoinNvsConfig(value){
  const input = value && typeof value === 'object' ? value : {};
  let localRpcUrl = String(input.localRpcUrl || DEFAULT_CONFIG.emercoinNvs.localRpcUrl).trim();
  let publicFallbackUrl = String(input.publicFallbackUrl || DEFAULT_CONFIG.emercoinNvs.publicFallbackUrl).trim();
  try {
    const parsed = new URL(localRpcUrl);
    if (parsed.protocol !== 'http:' || !['127.0.0.1', 'localhost', '[::1]'].includes(parsed.hostname)) throw new Error();
    parsed.username = '';
    parsed.password = '';
    localRpcUrl = parsed.href;
  } catch { localRpcUrl = DEFAULT_CONFIG.emercoinNvs.localRpcUrl; }
  try {
    const parsed = new URL(publicFallbackUrl);
    if (parsed.protocol !== 'https:') throw new Error();
    parsed.username = '';
    parsed.password = '';
    publicFallbackUrl = parsed.href;
  } catch { publicFallbackUrl = DEFAULT_CONFIG.emercoinNvs.publicFallbackUrl; }
  let wormRecordPrefix = String(input.wormRecordPrefix || DEFAULT_CONFIG.emercoinNvs.wormRecordPrefix)
    .replace(/[\u0000-\u001f\u007f]/g, '') || DEFAULT_CONFIG.emercoinNvs.wormRecordPrefix;
  if (wormRecordPrefix === 'worm:benji:') wormRecordPrefix = 'worm:';
  return {
    localRpcUrl,
    localRpcUser: String(input.localRpcUser || '').slice(0, 200),
    publicFallbackUrl,
    publicFallbackEnabled: input.publicFallbackEnabled !== false,
    wormRecordPrefix
  };
}

function normalizeNvsName(value){
  const name = String(value || '').trim();
  if (!name || /[\u0000-\u001f\u007f]/.test(name)) throw new Error('Enter a valid Emercoin NVS name');
  if (!name.startsWith('worm:')) throw new Error('WORM NVS names and prefixes must begin with worm:');
  if (new TextEncoder().encode(name).byteLength > WORM_NVS_MAX_NAME_BYTES) throw new Error('Emercoin NVS names cannot exceed 512 UTF-8 bytes');
  return name;
}

function normalizePublishDays(value){
  const days = Number(value);
  if (!Number.isInteger(days) || days < 1 || days > 9999) throw new Error('Lease days must be a whole number from 1 to 9999');
  return days;
}

async function sha256Hex(value){
  const bytes = new TextEncoder().encode(String(value || ''));
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return [...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2, '0')).join('');
}

function validateCanonicalWormForPublish(binding){
  if (!binding || binding.enabled === false) throw new Error('Select an armed Benji before publishing');
  const endpoint = normalizePathKey(binding.endpoint);
  const parsedEndpoint = new URL(endpoint);
  if (!['http:', 'https:'].includes(parsedEndpoint.protocol) || parsedEndpoint.username || parsedEndpoint.password) throw new Error('The Benji endpoint is not publishable');
  const label = String(binding.label || '').trim();
  if (!label || label.length > 200) throw new Error('The WORM node name is invalid');
  const poisoning = normalizeBenjiPoisoning(binding.poisoning);
  const xml = createCanonicalWormObject(label, endpoint, poisoning);
  if (/<!DOCTYPE|<!ENTITY|<\?/i.test(xml)) throw new Error('Canonical WORM XML contains a forbidden declaration');
  const elementSequence = [...xml.matchAll(/<\/?([a-z][a-z-]*)\b/g)].map(match => match[1]);
  const expectedSequence = ['worm', 'hub', 'node', 'poisoning', 'node', 'hub', 'worm'];
  if (JSON.stringify(elementSequence) !== JSON.stringify(expectedSequence)) throw new Error('Canonical WORM XML does not match the PrivateNESS schema-v1 structure');
  if (!xml.startsWith('<worm version="1">\n') || !xml.endsWith('</worm>\n')) throw new Error('Canonical WORM XML is not normalized');
  if (binding.wormObject && binding.wormObject !== xml) throw new Error('Stored WORM XML differs from the canonical armed Benji object');
  const valueBytes = new TextEncoder().encode(xml).byteLength;
  if (valueBytes > WORM_NVS_MAX_VALUE_BYTES) throw new Error('WORM XML exceeds Emercoin NVS 20 KiB value limit');
  return { xml, valueBytes, endpoint, label, poisoning, schemaVersion:'1' };
}

async function fetchJsonWithTimeout(url, init, timeoutMs){
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url, { ...init, signal: controller.signal, cache: 'no-store', redirect:'error', credentials:'omit' });
    if (response.status === 401) throw new Error('Emercoin Core did not accept the user name or password');
    // Core sends its own explanation with status 404 or 500.
    const reply = await response.json().catch(() => null);
    if (!response.ok && !reply?.error) throw new Error(`HTTP ${response.status}`);
    return reply;
  } finally { clearTimeout(timeout); }
}

async function callLocalEmercoinRpc(cfg, method, params, requestId, timeoutMs = 2500){
  const stored = await chrome.storage.local.get(EMERCOIN_RPC_PASSWORD_KEY);
  const password = String(stored[EMERCOIN_RPC_PASSWORD_KEY] || '');
  const authorization = btoa(`${cfg.localRpcUser}:${password}`);
  const body = JSON.stringify({ jsonrpc: '1.0', id: requestId, method, params });
  const response = await fetchJsonWithTimeout(cfg.localRpcUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Basic ${authorization}` },
    body
  }, timeoutMs);
  if (response?.error) {
    const error = new Error(String(response.error.message || response.error));
    error.rpcCode = response.error.code;
    throw error;
  }
  if (response?.id !== requestId || response.result == null) throw new Error('Unexpected wallet response. Check Core before retrying.');
  return response.result;
}

async function callLocalEmercoin(cfg, method, params){
  if (!EMERCOIN_READ_METHODS.has(method)) throw new Error('Emercoin read RPC method is not permitted');
  return callLocalEmercoinRpc(cfg, method, params, 'privateness-worm-read');
}

async function callLocalEmercoinWrite(cfg, method, params){
  if (!EMERCOIN_WRITE_METHODS.has(method)) throw new Error('Emercoin write RPC method is not permitted');
  return callLocalEmercoinRpc(cfg, method, params, 'privateness-worm-publish', 15000);
}

async function callEmerapi(cfg, method, data){
  if (!EMERCOIN_READ_METHODS.has(method)) throw new Error('Emercoin API method is not permitted');
  const escapedData = JSON.stringify(JSON.stringify(data)).slice(1, -1);
  const query = `query { callwalletfunction(method: "${method}", data: "${escapedData}") { answer } }`;
  const response = await fetchJsonWithTimeout(cfg.publicFallbackUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ query })
  }, 10000);
  if (Array.isArray(response?.errors) && response.errors.length) throw new Error(String(response.errors[0]?.message || 'EmerAPI request failed'));
  const answer = response?.data?.callwalletfunction?.answer;
  const parsed = typeof answer === 'string' ? JSON.parse(answer) : answer;
  if (parsed?.error) throw new Error(String(parsed.error.message || parsed.error));
  return parsed?.result;
}

async function readEmercoinWithFallback(method, localParams, publicData){
  const cfg = normalizeEmercoinNvsConfig((await getConfig()).emercoinNvs);
  let localError = '';
  try {
    const result = await callLocalEmercoin(cfg, method, localParams);
    return { source: 'local_emercoin_core', result };
  } catch (error) {
    localError = String(error?.name === 'AbortError' ? 'Local Emercoin Core timed out' : (error?.message || error));
  }
  if (!cfg.publicFallbackEnabled) throw new Error(localError || 'Local Emercoin Core unavailable');
  const result = await callEmerapi(cfg, method, publicData);
  return { source: new URL(cfg.publicFallbackUrl).host, result, localError };
}

function rpcRecords(result){
  if (Array.isArray(result)) return result.filter(record => record && typeof record === 'object');
  return result && typeof result === 'object' ? [result] : [];
}

async function inspectLocalWormName(cfg, name){
  const waiting = rpcRecords(await callLocalEmercoin(cfg, 'name_mempool', []));
  if (waiting.some(record => String(record.name || '') === name)) {
    throw new Error('A change to that name is still waiting for a block. Try again after it is confirmed.');
  }
  const regexp = `^${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`;
  const visible = rpcRecords(await callLocalEmercoin(cfg, 'name_filter', [regexp, 0, 0, 10, '', '']))
    .find(record => String(record.name || '') === name && !(record.expired === true || Number(record.expires_in) < 0));
  if (!visible) return { operation:'name_new', existing:null };
  const owned = rpcRecords(await callLocalEmercoin(cfg, 'name_list', [name, '']))
    .find(record => String(record.name || '') === name && !(record.expired === true || Number(record.expires_in) < 0));
  // Core keeps listing a name after it was given away, marked as transferred.
  if (!owned || owned.transferred) throw new Error('That active NVS name is not owned by the configured local Emercoin wallet');
  // Only name_show carries the transaction that identifies this exact version of the record.
  const [shown] = rpcRecords(await callLocalEmercoin(cfg, 'name_show', [name]));
  if (!/^[0-9a-f]{64}$/i.test(shown?.txid)) throw new Error('Emercoin Core did not identify the existing record');
  return {
    operation:'name_update',
    existing:{
      name,
      valueHash:await sha256Hex(shown.value || ''),
      txid:shown.txid,
      address:String(shown.address || ''),
      expiresIn:Number.isFinite(Number(shown.expires_in)) ? Number(shown.expires_in) : null
    }
  };
}

async function prepareWormNvsPublish(message){
  if (!chrome.storage.session) throw new Error('In-memory publish plans are unavailable in this browser');
  const cfg = await getConfig();
  const bindingId = String(message.bindingId || '');
  const binding = (cfg.benjiEndpoints || []).find(item => item.id === bindingId);
  const canonical = validateCanonicalWormForPublish(binding);
  const name = normalizeNvsName(message.name);
  const days = normalizePublishDays(message.days);
  const emercoin = normalizeEmercoinNvsConfig(cfg.emercoinNvs);
  const state = await inspectLocalWormName(emercoin, name);
  const hash = await sha256Hex(canonical.xml);
  const token = crypto.randomUUID();
  const plan = {
    token,
    bindingId,
    name,
    days,
    operation:state.operation,
    xml:canonical.xml,
    valueBytes:canonical.valueBytes,
    hash,
    existing:state.existing,
    localRpcUrl:emercoin.localRpcUrl,
    localRpcUser:emercoin.localRpcUser,
    expiresAt:Date.now() + WORM_PUBLISH_PLAN_TTL_MS
  };
  await chrome.storage.session.set({ [`${WORM_PUBLISH_PLAN_PREFIX}${token}`]:plan });
  return {
    token,
    name,
    days,
    operation:plan.operation,
    xml:plan.xml,
    valueBytes:plan.valueBytes,
    hash:plan.hash,
    existing:plan.existing,
    expiresAt:plan.expiresAt,
    schemaVersion:canonical.schemaVersion,
    source:'local_emercoin_core'
  };
}

async function commitWormNvsPublish(message){
  if (String(message.confirmation || '') !== 'PUBLISH') throw new Error('Type PUBLISH to authorize the on-chain write');
  if (!chrome.storage.session) throw new Error('In-memory publish plans are unavailable in this browser');
  const token = String(message.token || '');
  const key = `${WORM_PUBLISH_PLAN_PREFIX}${token}`;
  const plan = await takePublishPlan(key);
  if (!plan || plan.token !== token) throw new Error('The prepared WORM write is missing; prepare it again');
  if (Date.now() >= Number(plan.expiresAt || 0)) throw new Error('The prepared WORM write expired; prepare it again');

  const cfg = await getConfig();
  const binding = (cfg.benjiEndpoints || []).find(item => item.id === plan.bindingId);
  const canonical = validateCanonicalWormForPublish(binding);
  const currentHash = await sha256Hex(canonical.xml);
  if (canonical.xml !== plan.xml || currentHash !== plan.hash || canonical.valueBytes !== plan.valueBytes) {
    throw new Error('The armed Benji changed after preparation; prepare the WORM write again');
  }
  const name = normalizeNvsName(plan.name);
  const days = normalizePublishDays(plan.days);
  const emercoin = normalizeEmercoinNvsConfig(cfg.emercoinNvs);
  if (plan.localRpcUrl !== emercoin.localRpcUrl || plan.localRpcUser !== emercoin.localRpcUser) {
    throw new Error('The wallet connection changed after preparation. Prepare again.');
  }
  const currentState = await inspectLocalWormName(emercoin, name);
  if (currentState.existing?.txid !== plan.existing?.txid || currentState.existing?.address !== plan.existing?.address ||
      currentState.existing?.valueHash !== plan.existing?.valueHash) throw new Error('The existing record changed after preparation. Prepare again.');
  if (Date.now() >= plan.expiresAt) throw new Error('The prepared write expired. Prepare again.');
  if (currentState.operation !== plan.operation) throw new Error('The NVS name state changed after preparation; prepare the WORM write again');
  const result = await callLocalEmercoinWrite(emercoin, plan.operation, [name, canonical.xml, days]);
  const transactionId = typeof result === 'string' ? result : String(result?.txid || result?.transaction || '');
  if (!/^[0-9a-f]{64}$/i.test(transactionId)) throw new Error('No valid transaction ID returned. Check the wallet before retrying.');
  return {
    name,
    operation:plan.operation,
    days,
    hash:plan.hash,
    valueBytes:plan.valueBytes,
    transactionId,
    source:'local_emercoin_core'
  };
}

function sanitizeNvsRecord(record){
  if (!record || typeof record !== 'object') throw new Error('Emercoin returned an invalid NVS record');
  const expiresIn = Number.isFinite(Number(record.expires_in)) ? Number(record.expires_in) : null;
  return {
    name: String(record.name || ''),
    value: String(record.value || '').slice(0, 131072),
    txid: String(record.txid || ''),
    address: String(record.address || ''),
    expires_in: expiresIn,
    expired: record.expired === true || (expiresIn !== null && expiresIn < 0)
  };
}
function buildAllowRulesFromConfig(cfg) {
  const rules = [];
  let idBase = 1200000000; // high reserved ID range for allow rules
  
  // Higher priority for more specific rules (paths first, then domains, then initiators)
  const addRule = (rule, isPathRule = false, isInitiatorRule = false) => { 
    rule.id = idBase++;
    // Set priority: path rules (2200) > domain rules (2100) > initiator rules (2000) > default (1000)
    if (isPathRule) rule.priority = 2200;
    else if (isInitiatorRule) rule.priority = 2000;
    else rule.priority = 2100; // domain rule
    rules.push(rule);
  };

  // Path-based allow (exact host; no subdomain widening)
  for (const pathKey of (cfg.whitelistPaths || [])) {
    try {
      const key = normalizePathKey(pathKey);
      const u = new URL(key);
      const host = escapeRegex(u.hostname);
      const pathEsc = escapeRegex(u.pathname);
      // Use urlFilter with origin+pathname prefix; this avoids complex regex limits
      const urlFilter = `${u.origin}${u.pathname}`;
      addRule({ 
        action: { type: 'allow' }, 
        condition: { urlFilter } 
      }, true);
    } catch (e) {
      void e;
    }
  }

  // Origin-based allow: allow base domain + subdomains via urlFilter substring (best-effort)
  for (const origin of (cfg.whitelist || [])) {
    try {
      const u = new URL(origin);
      const base = getBaseDomain(u.hostname);
      // urlFilter is a substring; keep it conservative to reduce false matches
      // Include protocol separator to anchor reasonably
      const urlFilter = `://${base}/`;
      addRule({ 
        action: { type: 'allow' }, 
        condition: { urlFilter } 
      }, false);
    } catch (e) {
      void e;
    }
  }
  // The user's own Suite and the Skywire desk are applications, never collectors.
  for (const origin of suiteOrigins(cfg.suite)) {
    addRule({
      action: { type: 'allowAllRequests' },
      condition: { urlFilter: `|${origin}/`, resourceTypes: ['main_frame', 'sub_frame'] }
    }, true);
  }
  // Exact-host initiator allow: full immunity for requests initiated by these hosts
  for (const host of new Set([...(cfg.whitelistExactHosts || []), ...COMPATIBILITY_BYPASS_DOMAINS])) {
    try {
      const h = String(host || '').trim().toLowerCase();
      if (!h) continue;
      // For allowAllRequests, Chromium requires resourceTypes, and only allows main_frame and sub_frame
      addRule({ 
        action: { type: 'allowAllRequests' }, 
        condition: { initiatorDomains: [h], resourceTypes: ['main_frame','sub_frame'] } 
      }, false, true);
    } catch (e) {
      void e;
    }
  }
  return rules;
}
async function syncDnrAllowlist(cfg) {
  try {
    if (!chrome.declarativeNetRequest?.updateDynamicRules) return;
    
    // Get current rules to remove (stored + any existing in our reserved allow ranges)
    const { dnr_allow_rule_ids = [] } = await chrome.storage.local.get('dnr_allow_rule_ids');
    const storedIds = Array.isArray(dnr_allow_rule_ids) ? dnr_allow_rule_ids : [];
    let existingIdsInRange = [];
    try {
      const existing = await chrome.declarativeNetRequest.getDynamicRules();
      const ids = Array.isArray(existing) ? existing.map(r => r.id) : [];
      // Legacy allow range: 900000-909999; Current allow range: 1200000000-1299999999
      existingIdsInRange = ids.filter(id => (id >= 900000 && id <= 909999) || (id >= 1200000000 && id <= 1299999999));
    } catch {}
    const removeRuleIds = Array.from(new Set([...storedIds, ...existingIdsInRange]));
    
    // Generate new rules
    const addRules = buildAllowRulesFromConfig(cfg);
    
    // Update rules in a single batch
    if (removeRuleIds.length > 0 || addRules.length > 0) {
      await chrome.declarativeNetRequest.updateDynamicRules({ 
        removeRuleIds, 
        addRules 
      });
      
      // Only update storage if the operation was successful
      await chrome.storage.local.set({ 
        dnr_allow_rule_ids: addRules.map(r => r.id) 
      });
      
    }
  } catch (e) {
    void e;
  }
}

// Armed Benji endpoints must pass the static analytics block rules so the
// page-world hook can send its deterministically poisoned payload.
function buildBenjiEndpointRules(cfg, identity) {
  if (!cfg.enabled || cfg.auditMode) return [];
  const rules = [];
  let idBase = 1400000000;
  for (const binding of (cfg.benjiEndpoints || [])) {
    if (!binding || binding.enabled === false) continue;
    try {
      const endpoint = normalizePathKey(binding.endpoint);
      const u = new URL(endpoint);
      if (isCompatibilityBypassHost(u.hostname)) continue;
      const secure = u.protocol === 'https:' || ['localhost', '127.0.0.1', '[::1]'].includes(u.hostname);
      const host = escapeRegex(u.host);
      const path = escapeRegex(u.pathname || '/');
      const condition = {
        regexFilter: `^${escapeRegex(u.protocol)}\\/\\/${host}${path}(?:[?#].*)?$`,
        isUrlFilterCaseSensitive: true,
        resourceTypes: ['xmlhttprequest', 'ping', 'other']
      };
      if (binding.poisoning?.browserIdentity !== false) {
        rules.push({
          id: idBase++,
          priority: 2600,
          action: {
            type: 'modifyHeaders',
            requestHeaders: [
            // The same identity the page shows (getBrowserIdentity).
            { header: 'user-agent', operation: 'set', value: identity.userAgent },
            // Already en-US: keep the browser's own header, since Brave varies its weight per site.
            ...(navigator.language === 'en-US' ? [] : [{ header: 'accept-language', operation: 'set', value: 'en-US,en;q=0.9' }]),
            // Chromium sends client hints only to secure addresses.
            ...(secure && identity.brands.length ? [
              { header: 'sec-ch-ua', operation: 'set', value: identity.brands.map(b => `"${b.brand}";v="${b.version}"`).join(', ') },
              { header: 'sec-ch-ua-mobile', operation: 'set', value: '?0' },
              { header: 'sec-ch-ua-platform', operation: 'set', value: '"Windows"' }
            ] : ['sec-ch-ua', 'sec-ch-ua-mobile', 'sec-ch-ua-platform'].map(header => ({ header, operation: 'remove' }))),
            { header: 'sec-ch-ua-arch', operation: 'remove' },
            { header: 'sec-ch-ua-bitness', operation: 'remove' },
            { header: 'sec-ch-ua-full-version', operation: 'remove' },
            { header: 'sec-ch-ua-full-version-list', operation: 'remove' },
            { header: 'sec-ch-ua-model', operation: 'remove' },
            { header: 'sec-ch-ua-platform-version', operation: 'remove' },
            { header: 'sec-ch-ua-form-factors', operation: 'remove' },
            { header: 'sec-ch-ua-wow64', operation: 'remove' },
            { header: 'sec-ch-prefers-color-scheme', operation: 'remove' }
            // Sec-Fetch-*, Priority and Sec-GPC stay: every Brave sends them, so removing them stands out.
            ]
          },
          condition
        });
      }
      rules.push({
        id: idBase++,
        priority: 2500,
        action: { type: 'allow' },
        condition
      });
    } catch (e) {
      void e;
    }
  }
  return rules;
}

async function syncDnrBenjiEndpoints(cfg) {
  try {
    if (!chrome.declarativeNetRequest?.updateDynamicRules) return { ok: false, error: 'dnr_unavailable' };
    const { dnr_benji_rule_ids = [] } = await chrome.storage.local.get('dnr_benji_rule_ids');
    const storedIds = Array.isArray(dnr_benji_rule_ids) ? dnr_benji_rule_ids : [];
    let existingIdsInRange = [];
    try {
      const existing = await chrome.declarativeNetRequest.getDynamicRules();
      existingIdsInRange = (existing || []).map(rule => rule.id).filter(id => id >= 1400000000 && id <= 1499999999);
    } catch {}
    const removeRuleIds = Array.from(new Set([...storedIds, ...existingIdsInRange]));
    const addRules = buildBenjiEndpointRules(cfg, await getBrowserIdentity());
    if (removeRuleIds.length || addRules.length) {
      await chrome.declarativeNetRequest.updateDynamicRules({ removeRuleIds, addRules });
      await chrome.storage.local.set({ dnr_benji_rule_ids: addRules.map(rule => rule.id) });
    }
    return { ok: true, activeRules: addRules.length };
  } catch (e) {
    void e;
    return { ok: false, error: String(e && e.message || e) };
  }
}

// Badge helper: show threats counter on the extension icon
async function updateBadge() {
  try {
    const cfg = await getConfig();
    if (!cfg.enabled || !cfg.loggingEnabled) {
      await chrome.action.setBadgeText({ text: '' });
      return;
    }
    const { threats_countered = 0 } = await chrome.storage.local.get('threats_countered');
    const text = threats_countered > 0 ? (threats_countered > 9999 ? '9K+' : String(threats_countered)) : '';
    await chrome.action.setBadgeBackgroundColor({ color: '#d23f31' });
    await chrome.action.setBadgeText({ text });
  } catch {}
}

function normalizeMode(m){
  const s = String(m||'').toLowerCase();
  if (['baseline','conservative','light'].includes(s)) return 'baseline';
  if (['moderate','standard','balanced','aggressive'].includes(s)) return 'moderate';
  if (['strict','maximum','max','active_data_poisoning','attribution_resistance'].includes(s)) return 'strict';
  return 'moderate';
}

async function getOrCreateSecret() {
  const { __max_poise_secret } = await chrome.storage.local.get('__max_poise_secret');
  if (__max_poise_secret) return __max_poise_secret;
  const arr = new Uint8Array(32);
  crypto.getRandomValues(arr);
  const secret = Array.from(arr).map(b => b.toString(16).padStart(2, '0')).join('');
  await chrome.storage.local.set({ __max_poise_secret: secret });
  return secret;
}

async function getConfig() {
  const stored = await chrome.storage.local.get(['config']);
  if (!stored.config) return structuredClone(DEFAULT_CONFIG);
  const cfg = { ...stored.config };
  let changed = false;
  // Normalize mode
  const normMode = normalizeMode(cfg.mode);
  if (cfg.mode !== normMode) { cfg.mode = normMode; changed = true; }
  // Ensure booleans exist
  if (typeof cfg.enabled !== 'boolean') { cfg.enabled = true; changed = true; }
  if (typeof cfg.loggingEnabled !== 'boolean') { cfg.loggingEnabled = false; changed = true; }
  if (typeof cfg.auditMode !== 'boolean') { cfg.auditMode = false; changed = true; }
  if (!cfg.loggingEnabled && cfg.auditMode) { cfg.auditMode = false; changed = true; }
  if (typeof cfg.statsPerTab !== 'boolean') { cfg.statsPerTab = false; changed = true; }
  // Remove legacy fields
  if ('ytMode' in cfg) { delete cfg.ytMode; changed = true; }
  // Ensure modules object exists with defaults where missing
  const mods = { ...DEFAULT_CONFIG.modules, ...(cfg.modules||{}) };
  mods.poisonConfig = {
    ...DEFAULT_CONFIG.modules.poisonConfig,
    ...(mods.poisonConfig || {}),
    poisonObjective: 'attribution_resistance'
  };
  if (JSON.stringify(mods) !== JSON.stringify(cfg.modules||{})) { cfg.modules = mods; changed = true; }
  // Ensure whitelist array exists
  if (!Array.isArray(cfg.whitelist)) { cfg.whitelist = []; changed = true; }
  if (!Array.isArray(cfg.whitelistExactHosts)) { cfg.whitelistExactHosts = []; changed = true; }
  if (!Array.isArray(cfg.whitelistPaths)) { cfg.whitelistPaths = []; changed = true; }
  // Ensure blacklist arrays exist
  if (!Array.isArray(cfg.blacklist)) { cfg.blacklist = []; changed = true; }
  if (!Array.isArray(cfg.blacklistPaths)) { cfg.blacklistPaths = []; changed = true; }
  if (!Array.isArray(cfg.benjiEndpoints)) { cfg.benjiEndpoints = []; changed = true; }
  const normalizedBenjiEndpoints = await normalizeBenjiEndpoints(cfg.benjiEndpoints);
  if (JSON.stringify(normalizedBenjiEndpoints) !== JSON.stringify(cfg.benjiEndpoints)) { cfg.benjiEndpoints = normalizedBenjiEndpoints; changed = true; }
  const normalizedEmercoinNvs = normalizeEmercoinNvsConfig(cfg.emercoinNvs);
  if (JSON.stringify(normalizedEmercoinNvs) !== JSON.stringify(cfg.emercoinNvs)) { cfg.emercoinNvs = normalizedEmercoinNvs; changed = true; }
  const normalizedSuite = normalizeSuiteConfig(cfg.suite);
  if (JSON.stringify(normalizedSuite) !== JSON.stringify(cfg.suite)) { cfg.suite = normalizedSuite; changed = true; }
  if (changed) {
    await chrome.storage.local.set({ config: cfg });
  }
  return cfg;
}

function hmacHex(key, msg) {
  // simple browser-native HMAC via subtle crypto; return hex string
  const enc = new TextEncoder();
  return crypto.subtle.importKey('raw', enc.encode(key), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
    .then(k => crypto.subtle.sign('HMAC', k, enc.encode(msg)))
    .then(sig => Array.from(new Uint8Array(sig)).map(b => b.toString(16).padStart(2, '0')).join(''));
}

chrome.runtime.onInstalled.addListener(async details => {
  await getOrCreateSecret();
  if (details?.reason === 'update') await clearActivityLogs();
  // Nothing is stored until the user changes something: writing the defaults here could overwrite what was just saved.
  const installedConfig = await getConfig();
  if (!installedConfig.loggingEnabled) await clearActivityLogs();
  // Ensure DNR ruleset state matches enabled/audit (disable if disabled or audit)
  try {
    const cfg = await getConfig();
    if (chrome.declarativeNetRequest?.updateEnabledRulesets) {
      const shouldDisable = (!cfg.enabled) || (!!cfg.auditMode);
      if (shouldDisable) await chrome.declarativeNetRequest.updateEnabledRulesets({ disableRulesetIds: ['rules_analytics'] });
      else await chrome.declarativeNetRequest.updateEnabledRulesets({ enableRulesetIds: ['rules_analytics'] });
    }
    // Sync allowlist overrides
    await syncDnrAllowlist(cfg);
    // Sync blacklist overrides
    await syncDnrBlacklist(cfg);
    // Sync explicitly wired Benji endpoint passage rules
    await syncDnrBenjiEndpoints(cfg);
  } catch {}
  // Initialize badge state
  try { await updateBadge(); } catch {}
});

// Also enforce ruleset state on browser startup
try {
  chrome.runtime.onStartup.addListener(async ()=>{
    try {
      const cfg = await getConfig();
      if (chrome.declarativeNetRequest?.updateEnabledRulesets) {
        const shouldDisable = (!cfg.enabled) || (!!cfg.auditMode);
        if (shouldDisable) await chrome.declarativeNetRequest.updateEnabledRulesets({ disableRulesetIds: ['rules_analytics'] });
        else await chrome.declarativeNetRequest.updateEnabledRulesets({ enableRulesetIds: ['rules_analytics'] });
      }
    } catch {}
    try { await syncDnrAllowlist(await getConfig()); } catch {}
    try { await syncDnrBlacklist(await getConfig()); } catch {}
    try { await syncDnrBenjiEndpoints(await getConfig()); } catch {}
    // Reset threats counter on every browser startup; preserve configs/whitelists
    try {
      await clearActivityLogs();
    } catch {}
    try { await updateBadge(); } catch {}
  });
} catch {}

// Open options page maximized in a tab when the toolbar icon is clicked
try {
  chrome.action.onClicked.addListener(async () => {
    try {
      const url = chrome.runtime.getURL('options.html');
      await chrome.tabs.create({ url });
    } catch {}
  });
} catch {}

// Keep private storage out of content scripts. Updates send a signal only.
async function restrictLocalStorage() {
  await chrome.storage.local.setAccessLevel({ accessLevel:'TRUSTED_CONTEXTS' });
}
void restrictLocalStorage().catch(error => console.error('Cannot restrict extension storage', error));
chrome.storage.onChanged.addListener(async (changes, area) => {
  if (area !== 'local' || !changes.config) return;
  await syncPageScript();
  const tabs = await chrome.tabs.query({});
  await Promise.allSettled(tabs.filter(tab => Number.isInteger(tab.id)).map(tab =>
    chrome.tabs.sendMessage(tab.id, { type:'POLICY_CHANGED' })));
});

function trustedExtensionPage(sender) {
  return sender?.id === chrome.runtime.id &&
    ['options.html','live.html','suite.html'].some(path => sender.url?.split(/[?#]/)[0] === chrome.runtime.getURL(path));
}

function skipPage(url, cfg, tabId) {
  if (!cfg.enabled || isCompatibilityBypassHost(url.hostname) || suiteOrigins(cfg.suite).includes(url.origin)) return true;
  const base = getBaseDomain(url.hostname);
  if (cfg.whitelist.some(entry => getBaseDomain(hostFromOrigin(entry)) === base)) return true;
  if (cfg.tabWhitelist?.[tabId]?.includes(url.origin)) return true;
  const path = url.origin + url.pathname.replace(/\/?$/, '/');
  return [...cfg.whitelistPaths, ...(cfg.tabWhitelistPaths?.[tabId] || [])].some(entry => {
    try { return path.startsWith(normalizePathKey(entry).replace(/\/?$/, '/')); }
    catch { return false; }
  });
}

// page.js is registered with the browser so that it runs before any page code. Protection off
// removes it. Excepted sites are left out, so they never see it at all.
function excludedPages(cfg) {
  const site = host => (/^[\d.]+$|^\[/.test(host) ? `*://${host}/*` : `*://*.${host}/*`);
  const out = COMPATIBILITY_BYPASS_DOMAINS.map(site);
  for (const entry of cfg.whitelist) {
    const host = getBaseDomain(hostFromOrigin(entry));
    if (host) out.push(site(host));
  }
  for (const origin of suiteOrigins(cfg.suite)) out.push(`${origin}/*`);
  for (const entry of cfg.whitelistPaths) {
    try {
      const url = new URL(entry), path = url.pathname.replace(/\/$/, '').replace(/\*/g, '%2A');
      out.push(`${url.origin}${path}/*`);
      if (path) out.push(`${url.origin}${path}`, `${url.origin}${path}?*`);
    } catch {}
  }
  return [...new Set(out)].sort();
}
let pageScriptSync = Promise.resolve();
function syncPageScript() {
  const run = async () => {
    const cfg = await getConfig();
    const [current] = await chrome.scripting.getRegisteredContentScripts({ ids:['page'] });
    if (!cfg.enabled) {
      if (current) await chrome.scripting.unregisterContentScripts({ ids:['page'] });
      return;
    }
    const excludeMatches = excludedPages(cfg);
    if (current && JSON.stringify([...(current.excludeMatches || [])].sort()) === JSON.stringify(excludeMatches)) return;
    const script = {
      id:'page', js:['page.js'], matches:['<all_urls>'], excludeMatches, world:'MAIN',
      runAt:'document_start', allFrames:true, matchOriginAsFallback:true, persistAcrossSessions:true
    };
    if (current) await chrome.scripting.updateContentScripts([script]);
    else await chrome.scripting.registerContentScripts([script]);
  };
  const next = pageScriptSync.then(run);
  pageScriptSync = next.catch(error => console.error('Cannot register page protection', error));
  return next;
}
void syncPageScript();

// Right after installing, the browser can lose page.js although it still lists it. content.js notices. The script is
// then registered anew and the page loaded once more. If that does not help, the icon of that tab says so.
let repairedAt = 0;
const reloadedTabs = new Map();
async function pageScriptMissing(tabId) {
  if (!(await getConfig()).enabled) return;
  // A page in which no script may run at all is not missing anything.
  const [ran] = await chrome.scripting.executeScript({ target:{ tabId }, world:'MAIN', injectImmediately:true, func:() => 1 }).catch(() => []);
  if (ran?.result !== 1) return;
  if (Date.now() - repairedAt > 2000) {
    repairedAt = Date.now();
    pageScriptSync = pageScriptSync.then(() => chrome.scripting.unregisterContentScripts({ ids:['page'] })).catch(() => {});
  }
  await syncPageScript();
  if (Date.now() - (reloadedTabs.get(tabId) || 0) > 60000) {
    reloadedTabs.set(tabId, Date.now());
    await chrome.tabs.reload(tabId);
    return;
  }
  await chrome.action.setBadgeBackgroundColor({ tabId, color:'#d23f31' });
  await chrome.action.setBadgeText({ tabId, text:'!' });
  await chrome.action.setTitle({ tabId, title:'PrivateNESS: this page runs without protection. Close the browser and open it again.' });
}
chrome.tabs.onRemoved.addListener(tabId => reloadedTabs.delete(tabId));

function pageUrl(sender) {
  // Blank and generated frames carry the origin of the page that made them.
  for (const value of [sender.url, sender.origin, sender.tab.url]) {
    try { const url = new URL(value); if (/^(https?|file):$/.test(url.protocol)) return url; } catch {}
  }
  throw new Error('No page address');
}
async function pagePolicy(sender) {
  let url;
  try { url = pageUrl(sender); } catch { url = new URL('about:blank'); } // an empty window that no page made has rules too
  const cfg = await getConfig();
  let enabled = !skipPage(url, cfg, sender.tab.id);
  // Everything inside an excepted site follows that site.
  if (enabled && sender.frameId !== 0) try { enabled = !skipPage(new URL(sender.tab.url), cfg, sender.tab.id); } catch {}
  const modules = {};
  for (const name of ['canvasNoise','audioNoise','webglNoise','perfQuantize','navigatorClamp','timezone','storageHygiene']) {
    modules[name] = cfg.modules[name] !== false;
  }
  const policy = { enabled, mode:cfg.mode, modules };
  // A positive list. Suite, wallet, labels, XML and disabled bindings stay here.
  if (enabled) Object.assign(policy, {
    loggingEnabled:cfg.loggingEnabled, auditMode:cfg.auditMode,
    denyHosts:[...cfg.denyHosts, 'www.google-analytics.com', 'analytics.google.com'],
    whitelist:cfg.whitelist, whitelistPaths:cfg.whitelistPaths, blacklist:cfg.blacklist, blacklistPaths:cfg.blacklistPaths,
    defunctNames:(cfg.modules.poisonConfig.defunctNames || []).filter(name => typeof name === 'string' && name.trim()).map(name => name.trim()),
    benjiEndpoints:cfg.benjiEndpoints.filter(b => b.enabled).map(({ endpoint, poisoning }) => ({ endpoint, poisoning })),
    seed:await hmacHex(await getOrCreateSecret(), url.origin)
  });
  return { ok:true, policy };
}

// Serialize only the consumption of a prepared plan, never the network operation.
let consumingPlan = Promise.resolve();
function takePublishPlan(key) {
  const take = async () => {
    const stored = await chrome.storage.session.get(key);
    if (stored[key]) await chrome.storage.session.remove(key);
    return stored[key];
  };
  const next = consumingPlan.then(take, take);
  consumingPlan = next.then(() => undefined, () => undefined);
  return next;
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  (async () => {
    if (!trustedExtensionPage(sender)) {
      const page = sender?.id === chrome.runtime.id && Number.isInteger(sender.tab?.id);
      if (page && message?.type === 'GET_PAGE_POLICY') {
        sendResponse(await pagePolicy(sender));
        return;
      }
      if (page && message?.type === 'PAGE_SCRIPT_MISSING') {
        if (sender.frameId === 0) await pageScriptMissing(sender.tab.id);
        sendResponse({ ok:true });
        return;
      }
      if (!page || message?.type !== 'POISONED_EVENT') throw new Error('Only the extension interface can do this');
    }
    if (message?.type === 'GET_CONFIG') {
      sendResponse({ ok: true, config: await getConfig(), identity: await getBrowserIdentity() });
      return;
    }
    if (message?.type === 'SET_EMERCOIN_RPC_PASSWORD') {
      const password = String(message.password || '');
      if (password.length > 1024) throw new Error('Emercoin RPC password is too long');
      if (password) await chrome.storage.local.set({ [EMERCOIN_RPC_PASSWORD_KEY]: password });
      else await chrome.storage.local.remove(EMERCOIN_RPC_PASSWORD_KEY);
      sendResponse({ ok: true, passwordStored: !!password });
      return;
    }
    if (message?.type === 'GET_EMERCOIN_RPC_PASSWORD_STATE') {
      const stored = await chrome.storage.local.get(EMERCOIN_RPC_PASSWORD_KEY);
      sendResponse({ ok: true, passwordStored: !!stored[EMERCOIN_RPC_PASSWORD_KEY] });
      return;
    }
    if (message?.type === 'PREPARE_WORM_NVS_PUBLISH') {
      const prepared = await prepareWormNvsPublish(message);
      sendResponse({ ok:true, prepared });
      return;
    }
    if (message?.type === 'COMMIT_WORM_NVS_PUBLISH') {
      const published = await commitWormNvsPublish(message);
      sendResponse({ ok:true, published });
      return;
    }
    if (message?.type === 'RESOLVE_WORM_NVS_RECORD') {
      const name = normalizeNvsName(message.name);
      const response = await readEmercoinWithFallback('name_show', [name], { name });
      sendResponse({ ok: true, source: response.source, localError: response.localError || '', record: sanitizeNvsRecord(response.result) });
      return;
    }
    if (message?.type === 'LIST_WORM_NVS_RECORDS') {
      const cfg = normalizeEmercoinNvsConfig((await getConfig()).emercoinNvs);
      const prefix = normalizeNvsName(message.prefix || cfg.wormRecordPrefix);
      const regexp = `^${prefix.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`;
      const response = await readEmercoinWithFallback(
        'name_filter', [regexp, 0, 0, 100, '', ''],
        { regexp, maxage: 0, from: 0, nb: 100, stat: '', valuetype: '' }
      );
      const records = (Array.isArray(response.result) ? response.result : []).map(sanitizeNvsRecord);
      sendResponse({ ok: true, source: response.source, localError: response.localError || '', records });
      return;
    }
    if (message?.type === 'SET_CONFIG') {
      const current = await getConfig();
      const next = { ...current, ...(message.config||{}) };
      // Deep-merge modules
      next.modules = { ...current.modules, ...((message.config||{}).modules||{}) };
      next.modules.poisonConfig = { ...current.modules.poisonConfig, ...message.config?.modules?.poisonConfig };
      // Normalize booleans
      if (typeof next.enabled !== 'boolean') next.enabled = current.enabled;
      if (typeof next.loggingEnabled !== 'boolean') next.loggingEnabled = current.loggingEnabled;
      if (typeof next.auditMode !== 'boolean') next.auditMode = current.auditMode;
      if (message.config?.loggingEnabled === false) next.auditMode = false;
      if (next.auditMode) next.loggingEnabled = true;
      if (!next.loggingEnabled) next.auditMode = false;
      // Preserve denyHosts and whitelist unless explicitly provided
      if (!Array.isArray((message.config||{}).denyHosts)) next.denyHosts = current.denyHosts;
      if (!Array.isArray((message.config||{}).whitelist)) next.whitelist = current.whitelist;
      if (!Array.isArray((message.config||{}).whitelistExactHosts)) next.whitelistExactHosts = current.whitelistExactHosts;
      if (!Array.isArray((message.config||{}).whitelistPaths)) next.whitelistPaths = current.whitelistPaths;
      if (!Array.isArray((message.config||{}).blacklist)) next.blacklist = current.blacklist;
      if (!Array.isArray((message.config||{}).blacklistPaths)) next.blacklistPaths = current.blacklistPaths;
      if (!Array.isArray((message.config||{}).benjiEndpoints)) next.benjiEndpoints = current.benjiEndpoints;
      else next.benjiEndpoints = await normalizeBenjiEndpoints((message.config||{}).benjiEndpoints);
      next.emercoinNvs = normalizeEmercoinNvsConfig({ ...current.emercoinNvs, ...((message.config||{}).emercoinNvs || {}) });
      next.suite = normalizeSuiteConfig({ ...current.suite, ...((message.config||{}).suite || {}) });
      // Persist new config
      await chrome.storage.local.set({ config: next });
      await syncPageScript();
      // A logging transition always starts from an empty, unambiguous activity state.
      try {
        if (current.enabled !== next.enabled || current.loggingEnabled !== next.loggingEnabled) await clearActivityLogs();
      } catch {}
      // Toggle DNR ruleset based on enabled/audit state to ensure proper behavior
      try {
        if (chrome.declarativeNetRequest?.updateEnabledRulesets) {
          const shouldDisable = (!next.enabled) || (!!next.auditMode);
          if (shouldDisable) await chrome.declarativeNetRequest.updateEnabledRulesets({ disableRulesetIds: ['rules_analytics'] });
          else await chrome.declarativeNetRequest.updateEnabledRulesets({ enableRulesetIds: ['rules_analytics'] });
        }
      } catch {}
      // Sync DNR allowlist overrides for updated whitelist
      try { await syncDnrAllowlist(next); } catch {}
      // Sync DNR blacklist overrides
      try { await syncDnrBlacklist(next); } catch {}
      // Sync DNR passage for armed Benji endpoints
      let benjiDnr = { ok: false, error: 'sync_not_run' };
      try { benjiDnr = await syncDnrBenjiEndpoints(next); } catch (e) { benjiDnr = { ok: false, error: String(e && e.message || e) }; }
      try { await updateBadge(); } catch {}
      sendResponse({ ok: true, config: next, benjiDnr });
      return;
    }
    if (message?.type === 'GET_WHITELIST') {
      const cfg = await getConfig();
      sendResponse({ ok: true, whitelist: cfg.whitelist || [] });
      return;
    }
    if (message?.type === 'GET_BLACKLIST') {
      const cfg = await getConfig();
      sendResponse({ ok: true, blacklist: cfg.blacklist || [] });
      return;
    }
    if (message?.type === 'GET_WHITELIST_PATHS') {
      const cfg = await getConfig();
      sendResponse({ ok: true, whitelistPaths: cfg.whitelistPaths || [] });
      return;
    }
    if (message?.type === 'GET_BLACKLIST_PATHS') {
      const cfg = await getConfig();
      sendResponse({ ok: true, blacklistPaths: cfg.blacklistPaths || [] });
      return;
    }
    if (message?.type === 'ADD_TO_WHITELIST') {
      const origin = String(message.origin||'').trim(); // expected "https://host"
      try {
        if (!origin) { sendResponse({ ok:false, error:'no_origin' }); return; }
        const cfg = await getConfig();
        const set = new Set(cfg.whitelist||[]);
        const norm = normalizeOriginToBase(origin);
        set.add(norm);
        cfg.whitelist = Array.from(set).sort();
        // Track exact host for initiator-based allow
        const host = hostFromOrigin(origin);
        const hexact = new Set(cfg.whitelistExactHosts||[]);
        if (host) { hexact.add(host.toLowerCase()); }
        cfg.whitelistExactHosts = Array.from(hexact).sort();
        await chrome.storage.local.set({ config: cfg });
        await syncPageScript();
        try { await syncDnrAllowlist(cfg); } catch {}
        sendResponse({ ok: true, whitelist: cfg.whitelist });
      } catch (e) { sendResponse({ ok:false, error: String(e&&e.message||e) }); }
      return;
    }
    if (message?.type === 'ADD_TO_BLACKLIST') {
      const origin = String(message.origin||'').trim();
      try {
        if (!origin) { sendResponse({ ok:false, error:'no_origin' }); return; }
        const cfg = await getConfig();
        const set = new Set(cfg.blacklist||[]);
        const norm = normalizeOriginToBase(origin);
        set.add(norm);
        cfg.blacklist = Array.from(set).sort();
        await chrome.storage.local.set({ config: cfg });
        await syncPageScript();
        try { await syncDnrBlacklist(cfg); } catch {}
        sendResponse({ ok: true, blacklist: cfg.blacklist });
      } catch (e) { sendResponse({ ok:false, error: String(e&&e.message||e) }); }
      return;
    }
    if (message?.type === 'ADD_TO_WHITELIST_PATHS') {
      const path = normalizePathKey(String(message.path||'').trim());
      try {
        if (!path) { sendResponse({ ok:false, error:'no_path' }); return; }
        const cfg = await getConfig();
        const set = new Set(cfg.whitelistPaths||[]);
        set.add(path);
        cfg.whitelistPaths = Array.from(set).sort();
        await chrome.storage.local.set({ config: cfg });
        await syncPageScript();
        try { await syncDnrAllowlist(cfg); } catch {}
        sendResponse({ ok: true, whitelistPaths: cfg.whitelistPaths });
      } catch (e) { sendResponse({ ok:false, error: String(e&&e.message||e) }); }
      return;
    }
    if (message?.type === 'ADD_TO_BLACKLIST_PATHS') {
      const path = normalizePathKey(String(message.path||'').trim());
      try {
        if (!path) { sendResponse({ ok:false, error:'no_path' }); return; }
        const cfg = await getConfig();
        const set = new Set(cfg.blacklistPaths||[]);
        set.add(path);
        cfg.blacklistPaths = Array.from(set).sort();
        await chrome.storage.local.set({ config: cfg });
        await syncPageScript();
        try { await syncDnrBlacklist(cfg); } catch {}
        sendResponse({ ok: true, blacklistPaths: cfg.blacklistPaths });
      } catch (e) { sendResponse({ ok:false, error: String(e&&e.message||e) }); }
      return;
    }
    if (message?.type === 'REMOVE_FROM_WHITELIST') {
      const origin = String(message.origin||'').trim();
      try {
        const cfg = await getConfig();
        const base = normalizeOriginToBase(origin);
        cfg.whitelist = (cfg.whitelist||[]).filter(o => o !== origin && o !== base);
        // Adding an exception also recorded the exact host, such as www. Leave none of them behind.
        const site = getBaseDomain(hostFromOrigin(origin));
        cfg.whitelistExactHosts = (cfg.whitelistExactHosts||[]).filter(host => getBaseDomain(host) !== site);
        await chrome.storage.local.set({ config: cfg });
        await syncPageScript();
        try { await syncDnrAllowlist(cfg); } catch {}
        sendResponse({ ok: true, whitelist: cfg.whitelist });
      } catch (e) { sendResponse({ ok:false, error: String(e&&e.message||e) }); }
      return;
    }
    if (message?.type === 'REMOVE_FROM_BLACKLIST') {
      const origin = String(message.origin||'').trim();
      try {
        const cfg = await getConfig();
        cfg.blacklist = (cfg.blacklist||[]).filter(o => o !== origin);
        await chrome.storage.local.set({ config: cfg });
        await syncPageScript();
        try { await syncDnrBlacklist(cfg); } catch {}
        sendResponse({ ok: true, blacklist: cfg.blacklist });
      } catch (e) { sendResponse({ ok:false, error: String(e&&e.message||e) }); }
      return;
    }
    if (message?.type === 'REMOVE_FROM_WHITELIST_PATHS') {
      const path = normalizePathKey(String(message.path||'').trim());
      try {
        const cfg = await getConfig();
        cfg.whitelistPaths = (cfg.whitelistPaths||[]).filter(p => p !== path);
        await chrome.storage.local.set({ config: cfg });
        await syncPageScript();
        try { await syncDnrAllowlist(cfg); } catch {}
        sendResponse({ ok: true, whitelistPaths: cfg.whitelistPaths });
      } catch (e) { sendResponse({ ok:false, error: String(e&&e.message||e) }); }
      return;
    }
    if (message?.type === 'REMOVE_FROM_BLACKLIST_PATHS') {
      const path = normalizePathKey(String(message.path||'').trim());
      try {
        const cfg = await getConfig();
        cfg.blacklistPaths = (cfg.blacklistPaths||[]).filter(p => p !== path);
        await chrome.storage.local.set({ config: cfg });
        await syncPageScript();
        try { await syncDnrBlacklist(cfg); } catch {}
        sendResponse({ ok: true, blacklistPaths: cfg.blacklistPaths });
      } catch (e) { sendResponse({ ok:false, error: String(e&&e.message||e) }); }
      return;
    }
    if (message?.type === 'GET_STATS') {
      const cfg = await getConfig();
      if (!cfg.enabled || !cfg.loggingEnabled) { sendResponse({ ok: true, threats: 0, perTab: 0 }); return; }
      const { threats_countered = 0 } = await chrome.storage.local.get('threats_countered');
      let perTab = null;
      try {
        if (cfg.statsPerTab && typeof message.tabId === 'number') {
          const m = await getTabThreats();
          perTab = m[message.tabId] || 0;
        }
      } catch {}
      sendResponse({ ok: true, threats: threats_countered, perTab });
      return;
    }
    if (message?.type === 'GET_LOGS') {
      const cfg = await getConfig();
      if (!cfg.enabled || !cfg.loggingEnabled) { sendResponse({ ok: true, logs: [] }); return; }
      const { recent_events = [] } = await chrome.storage.local.get(RECENT_KEY);
      sendResponse({ ok: true, logs: (await logsWithSessionEndpoints(recent_events)).slice(-100) });
      return;
    }
    if (message?.type === 'CLEAR_ACTIVITY_LOGS') {
      await clearActivityLogs();
      sendResponse({ ok: true, threats: 0, logs: [] });
      return;
    }
    if (message?.type === 'RESET_STATS') {
      await clearActivityLogs();
      await updateBadge();
      sendResponse({ ok: true, threats: 0, perTab: 0 });
      return;
    }
    if (message?.type === 'WIPE_DATA') {
      try {
        const types = message.types;
        const allowed = ['history','downloads','cookies','cache','cacheStorage','localStorage','indexedDB','serviceWorkers','fileSystems','formData'];
        const hours = { hour:1, day:24, week:168, month:720, all:0 };
        if (!Array.isArray(types) || !types.length || !types.every(t => allowed.includes(t)) ||
            !Object.hasOwn(hours, message.preset) || message.confirmed !== true) throw new Error('Review the selected data and time range first.');
        const since = message.preset === 'all' ? 0 : Date.now() - hours[message.preset] * 3600000;
        const removal = {};
        for (const t of types) { removal[String(t)] = true; }
        const originTypes = { unprotectedWeb: true, protectedWeb: false, extension: false }; 
        await chrome.browsingData.remove({ since, originTypes }, removal);
        const cfg = await getConfig();
        if (cfg.enabled && cfg.loggingEnabled) {
          const entry = { ts: Date.now(), type: 'wipe', action: 'browsingData.remove', ruleId: 'wipe', request: { endpointId: 'endpoint:not-applicable', sourceId: 'source:not-applicable', method: types.join(',') } };
          await inOrder(async () => { await pushRecent(entry); broadcastLiveEvent(entry); });
        }
        sendResponse({ ok: true, wiped: Object.keys(removal), since });
      } catch (e) {
        sendResponse({ ok: false, error: String(e && e.message || e) });
      }
      return;
    }
    if (message?.type === 'GET_RECENT') {
      const cfg = await getConfig();
      if (!cfg.enabled || !cfg.loggingEnabled) { sendResponse({ ok: true, logs: [] }); return; }
      // Return persisted recent events if available; fallback to in-memory
      try {
        const { recent_events = [] } = await chrome.storage.local.get(RECENT_KEY);
        sendResponse({ ok: true, logs: (await logsWithSessionEndpoints(recent_events)).slice(-100) });
      } catch {
        sendResponse({ ok: true, logs: (await logsWithSessionEndpoints(RECENT_EVENTS)).slice(-100) });
      }
      return;
    }
    if (message?.type === 'GET_COMPARISON') {
      const cfg = await getConfig();
      if (!cfg.enabled || !cfg.loggingEnabled) { sendResponse({ ok: false, error: 'logging_disabled' }); return; }
      const comparison = await getComparison(String(message.comparisonId || ''));
      sendResponse(comparison ? { ok: true, comparison } : { ok: false, error: 'comparison_expired' });
      return;
    }
    if (message?.type === 'RESOLVE_EPHEMERAL_ENDPOINT') {
      const cfg = await getConfig();
      if (!cfg.enabled || !cfg.loggingEnabled) { sendResponse({ ok: false, error: 'logging_disabled' }); return; }
      const endpoint = await getEndpoint(message.endpointId);
      sendResponse(endpoint ? { ok: true, endpoint } : { ok: false, error: 'endpoint_expired' });
      return;
    }
    if (message?.type === 'POISONED_EVENT') {
      await inOrder(async () => {
        // Page events are diagnostics, never authority. Limit persisted fields to fixed values.
        const ev = message.event || {};
        if (!['modify','suppress','audit','benji_modify','benji_audit','unchanged'].includes(ev.action) ||
            typeof ev.url !== 'string' || ev.url.length > 16384) throw new Error('Invalid activity');
        const page = pageUrl(sender).href;
        const endpoint = new URL(ev.url, page);
        if (!['https:', 'http:', 'ws:', 'wss:'].includes(endpoint.protocol)) throw new Error('Invalid activity URL');
        const cfg = await getConfig();
        if (!cfg.enabled || !cfg.loggingEnabled) { sendResponse({ ok: true, logged: false }); return; }
        await countThreat();
        await updateBadge();

        const comparisonId = (ev.beforePreview || ev.afterPreview) ? crypto.randomUUID() : '';
        if (comparisonId) {
          await rememberComparison(comparisonId, {
            before: typeof ev.beforePreview === 'string' ? ev.beforePreview.slice(0, 16384) : '',
            after: typeof ev.afterPreview === 'string' ? ev.afterPreview.slice(0, 16384) : ''
          });
        }
        const entry = {
          ts: Date.now(),
          type: 'poison',
          action: ev.action || 'poison',
          ruleId: ev.action.startsWith('benji_') ? 'benji_endpoint' : 'poison',
          comparisonId,
          request: await privateRequestDescriptor(
            endpoint.href, page,
            ['GET','POST','PUT','DELETE','HEAD','PATCH','OPTIONS','fetch','xhr','beacon','ws'].includes(ev.method) ? ev.method : 'N/A'
          )
        };
        try { const tabId = sender?.tab?.id; if (typeof tabId === 'number') entry.tabId = tabId; } catch {}
        await pushRecent(entry);
        // Per-tab increment (if enabled)
        try { const tabId = sender?.tab?.id; if (typeof tabId === 'number') { await incTabThreat(tabId); } } catch {}
        // Broadcast to live subscribers
        try { broadcastLiveEvent(entry); } catch {}
        sendResponse({ ok: true });
      });
      return;
    }
    
    sendResponse({ ok: false });
  })().catch(error => {
    try { sendResponse({ ok: false, error: String(error?.message || error || 'Request failed') }); } catch {}
  });
  return true; // async
});

// Clean up per-tab counter when a tab is closed
try {
  if (chrome.tabs && chrome.tabs.onRemoved) {
    chrome.tabs.onRemoved.addListener(async (tabId) => { try { await clearTabThreat(tabId); } catch {} });
  }
} catch {}
