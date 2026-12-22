/* PrivateNESS Attribution Resistance - injector.js (page world)
   Patches high-value fingerprinting/analytics surfaces with deterministic, cohort-shaped noise.
   This file runs in page world via script injection from content.js
*/
(function () {
  // Prefer CSP-safe DOM bridge injected by content.js; fallback to globals
  let CFG = { mode: 'aggressive', modules: {} };
  let KEY = '';
  try {
    const meta = document.getElementById('__MAX_POISE_DATA');
    if (meta) {
      const cfgAttr = meta.getAttribute('data-cfg');
      const keyAttr = meta.getAttribute('data-key');
      if (cfgAttr) { try { CFG = JSON.parse(cfgAttr); } catch {} }
      if (keyAttr) { KEY = keyAttr; }
    } else {
      CFG = (window.__MAX_POISE_CFG || CFG);
      KEY = (window.__MAX_POISE_KEY || KEY);
    }
  } catch {}

  // Global analytics denylist and URL poisoning decision helper
  // Professional 3-mode normalization: 'baseline' | 'moderate' | 'strict'
  function normalizeMode(m){
    const s = String(m||'').toLowerCase();
    if (['baseline','conservative','light'].includes(s)) return 'baseline';
    if (['moderate','standard','balanced','aggressive'].includes(s)) return 'moderate';
    if (['strict','maximum','max','active_data_poisoning','attribution_resistance'].includes(s)) return 'strict';
    return 'moderate';
  }
  let MODE = normalizeMode(CFG.mode);
  let ENABLED = (CFG.enabled !== false);
  let AUDIT = !!CFG.auditMode;
  let WHITELIST = Array.isArray(CFG.whitelist) ? CFG.whitelist : [];
  let WHITELIST_PATHS = Array.isArray(CFG.whitelistPaths) ? CFG.whitelistPaths : [];
  let BLACKLIST = Array.isArray(CFG.blacklist) ? CFG.blacklist : [];
  let BLACKLIST_PATHS = Array.isArray(CFG.blacklistPaths) ? CFG.blacklistPaths : [];
  let BENJI_ENDPOINTS = Array.isArray(CFG.benjiEndpoints) ? CFG.benjiEndpoints : [];
  // Track whether the current page itself is whitelisted (domain or path)
  let PAGE_WHITELISTED = false;
  // Custom defunct names from config (for brand/company/org replacement)
  let DEFUNCT_CUSTOM = [];
  try { const arr = CFG?.modules?.poisonConfig?.defunctNames; if (Array.isArray(arr)) DEFUNCT_CUSTOM = arr.filter(x=>typeof x==='string' && x.trim()).map(x=>x.trim()); } catch {}

  // We no longer rely on static trusted origin lists. Compatibility is preserved by
  // applying mutations only to known analytics/telemetry endpoints and keeping
  // functional APIs untouched.

  const DENY = new Set((CFG.denyHosts || []).concat([
    'www.google-analytics.com','analytics.google.com','stats.g.doubleclick.net',
    'api.segment.io','api.amplitude.com','api.mixpanel.com','bat.bing.com',
    'px.ads.linkedin.com','analytics.tiktok.com','business-api.tiktok.com','connect.facebook.net'
  ]));

  const COMPATIBILITY_BYPASS_DOMAINS = [
    'youtube.com', 'youtu.be', 'youtube-nocookie.com', 'googlevideo.com',
    'ytimg.com', 'youtubei.googleapis.com', 'yt3.ggpht.com', 'yt3.googleusercontent.com'
  ];
  function isCompatibilityBypassHost(hostname){
    const host = String(hostname || '').toLowerCase().replace(/\.$/, '');
    return COMPATIBILITY_BYPASS_DOMAINS.some(domain => host === domain || host.endsWith(`.${domain}`));
  }
  function isCompatibilityBypassUrl(url){
    try { return isCompatibilityBypassHost(new URL(url, location.href).hostname); } catch { return false; }
  }

  function normalizePathKey(input){
    try { const u = new URL(input, location.href); return u.origin + u.pathname; } catch { return String(input||'').split('?')[0].split('#')[0]; }
  }
  function getBaseDomain(hostname){
    try {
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
  function sameBase(hostA, hostB){
    return getBaseDomain(hostA) === getBaseDomain(hostB);
  }
  function isBlacklisted(url){
    try {
      const u = new URL(url, location.href);
      // Origin-level: match by base domain
      for (const entry of BLACKLIST){
        try { const e = new URL(entry, location.href); if (sameBase(u.hostname, e.hostname)) return true; } catch {}
      }
      const reqKey = normalizePathKey(u.toString());
      for (const entry of BLACKLIST_PATHS){
        try {
          const e = new URL(normalizePathKey(entry), location.href);
          // Path rules: require exact host match (no subdomain widening)
          if (u.hostname !== e.hostname) continue;
          const key = e.origin + e.pathname;
          // Normalize trailing slash semantics for exact path and subpaths
          const reqDir = reqKey.endsWith('/') ? reqKey : (reqKey + '/');
          const keyDir = key.endsWith('/') ? key : (key + '/');
          // Exact path match should succeed regardless of trailing slash
          if (reqKey === key || (reqKey + '/') === keyDir || (key + '/') === reqDir) return true;
          // Subpath match
          if (reqDir.startsWith(keyDir)) return true;
        } catch {}
      }
      return false;
    } catch { return false; }
  }

  // Determine if the current page (location) is whitelisted by origin or path
  function pageIsWhitelisted(){
    try {
      const href = location.href;
      // Origin-level check: compare base domain of page vs whitelist entries
      try {
        const u = new URL(href);
        for (const entry of WHITELIST){
          try {
            const e = new URL(entry, location.href);
            if (sameBase(u.hostname, e.hostname)) return true;
          } catch {}
        }
      } catch {}
      // Path-level check: require exact host and prefix match
      try {
        const u = new URL(href);
        const reqKey = normalizePathKey(u.toString());
        for (const entry of WHITELIST_PATHS){
          try {
            const e = new URL(normalizePathKey(entry), location.href);
            if (u.hostname !== e.hostname) continue;
            const key = e.origin + e.pathname;
            const reqDir = reqKey.endsWith('/') ? reqKey : (reqKey + '/');
            const keyDir = key.endsWith('/') ? key : (key + '/');
            if (reqKey === key || (reqKey + '/') === keyDir || (key + '/') === reqDir) return true;
            if (reqDir.startsWith(keyDir)) return true;
          } catch {}
        }
      } catch {}
      return false;
    } catch { return false; }
  }
  function isWhitelisted(url){
    try {
      const u = new URL(url, location.href);
      // Origin-level: match by base domain
      for (const entry of WHITELIST){
        try { const e = new URL(entry, location.href); if (sameBase(u.hostname, e.hostname)) return true; } catch {}
      }
      const reqKey = normalizePathKey(u.toString());
      for (const entry of WHITELIST_PATHS){
        try {
          const e = new URL(normalizePathKey(entry), location.href);
          // Path rules: require exact host match (no subdomain widening)
          if (u.hostname !== e.hostname) continue;
          const key = e.origin + e.pathname;
          // Normalize trailing slash semantics for exact path and subpaths
          const reqDir = reqKey.endsWith('/') ? reqKey : (reqKey + '/');
          const keyDir = key.endsWith('/') ? key : (key + '/');
          // Exact path match should succeed regardless of trailing slash
          if (reqKey === key || (reqKey + '/') === keyDir || (key + '/') === reqDir) return true;
          // Subpath match
          if (reqDir.startsWith(keyDir)) return true;
        } catch {}
      }
      return false;
    } catch { return false; }
  }

  function benjiBindingForUrl(url){
    try {
      const candidate = new URL(url, location.href);
      if (isCompatibilityBypassHost(candidate.hostname)) return null;
      for (const binding of BENJI_ENDPOINTS) {
        if (!binding || binding.enabled === false || !binding.endpoint) continue;
        try {
          const endpoint = new URL(binding.endpoint);
          if (candidate.origin !== endpoint.origin) continue;
          const candidatePath = candidate.pathname || '/';
          const endpointPath = endpoint.pathname || '/';
          if (candidatePath === endpointPath || candidatePath.startsWith(endpointPath.endsWith('/') ? endpointPath : endpointPath + '/')) {
            return binding;
          }
        } catch {}
      }
    } catch {}
    return null;
  }

  function isMatch(url){
    try {
      // Blacklist wins over whitelist
      if (isBlacklisted(url)) return true;
      if (isCompatibilityBypassUrl(url)) return false;
      if (isWhitelisted(url)) return false;
      const u = new URL(url, location.href);
      // Conservative stability bypass: do not target same-origin application APIs
      // except when the path clearly indicates telemetry/metrics.
      const p = u.pathname.toLowerCase();
      if (u.origin === location.origin && p.startsWith('/api/')){
        const looksTelemetry = (
          p.includes('/stats') || p.includes('/stat') ||
          p.includes('/analytics') || p.includes('/metric') ||
          p.includes('/beacon') || p.includes('/tracking') ||
          p.includes('/report') || p.includes('/sentry') ||
          p.includes('/generate_204') || p.includes('/csi_204')
        );
        if (!looksTelemetry) return false;
      }
      if (DENY.has(u.host)) return true;
      // Known telemetry path fragments
      return (
        p.includes('/collect') ||
        p.includes('/g/collect') ||
        p.includes('/r/collect') ||
        p.includes('/batch') ||
        /collect|analytics|beacon|track|pixel|measure/.test(p) ||
        [...u.searchParams].some(([k]) => /^(utm_|gclid|fbclid|msclkid|mc_eid)/i.test(k))
      );
    } catch {}
    return false;
  }
  function shouldPoison(url){
    if (!ENABLED) return false;
    if (isCompatibilityBypassUrl(url)) return false;
    // An exact rule explicitly armed by the user overrides ordinary detection
    // and site allow rules. Hard compatibility bypasses remain authoritative.
    if (benjiBindingForUrl(url)) return true;
    if (PAGE_WHITELISTED) return false;
    return isMatch(url);
  }

  // Utility: fast PRF from hex key + string -> [0,1)
  function xmur3(str){let h=1779033703^str.length;for(let i=0;i<str.length;i++){h=Math.imul(h^str.charCodeAt(i),3432918353);h=h<<13|h>>>19;}return function(){h=Math.imul(h^h>>>16,2246822507);h=Math.imul(h^h>>>13,3266489909);return (h^h>>>16)>>>0;}};
  function mulberry32(a){return function(){let t=a+=0x6D2B79F5;t=Math.imul(t^t>>>15,t|1);t^=t+Math.imul(t^t>>>7,t|61);return ((t^t>>>14)>>>0)/4294967296;}}
  const seed = xmur3(KEY + '::' + location.origin)();
  const rand = mulberry32(seed);
  const randSigned = () => (rand() - 0.5);

  // Apply new config at runtime (live whitelist updates, etc.)
  function applyCfg(next){
    try {
      if (!next || typeof next !== 'object') return;
      CFG = { ...CFG, ...next };
      MODE = normalizeMode(CFG.mode);
      ENABLED = (CFG.enabled !== false);
      AUDIT = !!CFG.auditMode;
      WHITELIST = Array.isArray(CFG.whitelist) ? CFG.whitelist : [];
      WHITELIST_PATHS = Array.isArray(CFG.whitelistPaths) ? CFG.whitelistPaths : [];
      BLACKLIST = Array.isArray(CFG.blacklist) ? CFG.blacklist : [];
      BLACKLIST_PATHS = Array.isArray(CFG.blacklistPaths) ? CFG.blacklistPaths : [];
      BENJI_ENDPOINTS = Array.isArray(CFG.benjiEndpoints) ? CFG.benjiEndpoints : [];
      // Recompute page whitelist status on config updates
      PAGE_WHITELISTED = pageIsWhitelisted();
    } catch {}
  }
  try { window.addEventListener('__MAX_POISE_CFG_UPDATE', (ev)=>{ try { applyCfg(ev && ev.detail && ev.detail.cfg); } catch {} }); } catch {}

  // Compute initial page whitelist status
  try { PAGE_WHITELISTED = pageIsWhitelisted(); } catch { PAGE_WHITELISTED = false; }

  // === Schema-aware mutators (non-YouTube) ===
  // Partitioned persona seed: KEY :: topLevelSite :: trackerOrigin
  // Each tracker sees a different synthetic identity per first-party site.
  function seededRandForHost(host){
    try {
      const topLevel = getBaseDomain(location.hostname);
      const tracker = String(host||'');
      const s = xmur3(String(KEY||'') + '::' + topLevel + '::' + tracker)();
      return mulberry32(s);
    } catch { return rand; }
  }
  // Geography archetypes are restricted to the positive country allowlist.
  const PERSONA_ARCHETYPES = [
    { locale:'en-US', tz:'America/Phoenix', region:'phx', country:{code:'US',name:'United States',city:'Phoenix'} },
    { locale:'en-AU', tz:'Australia/Brisbane', region:'bne', country:{code:'AU',name:'Australia',city:'Brisbane'} },
    { locale:'en-CA', tz:'America/Regina', region:'yqr', country:{code:'CA',name:'Canada',city:'Regina'} },
    { locale:'ja-JP', tz:'Asia/Tokyo', region:'nrt', country:{code:'JP',name:'Japan',city:'Tokyo'} },
    { locale:'en-SG', tz:'Asia/Singapore', region:'sin', country:{code:'SG',name:'Singapore',city:'Singapore'} }
  ];
  // Blend-in cohort. Anonymity is the size of the crowd you are inside, so the
  // synthetic identity must be the MOST common plausible one, never a rare or
  // legacy one. A near-extinct UA (IE11 was used here previously) shrinks the
  // anonymity set to approximately one and, worse, contradicts the observable
  // behaviour of the real engine -- which marks the client as lying rather
  // than as an unusual user, a far more durable signal than any single
  // fingerprint bit.
  //
  // Major version is deliberately coarse and lagging: it must match a large
  // installed base, not the newest release. Review quarterly.
  const BLEND_CHROME_MAJOR = '140';
  const BLEND_PLATFORMS = [
    // Windows only: the wired-request headers in service_worker.js are one fixed Windows
    // identity, and a page that says macOS while its request says Windows gives itself away.
    { platform:'Win32',   uaPlatform:'Windows', uaOS:'Windows NT 10.0; Win64; x64', weight:100 }
  ];
  function blendUA(osToken){
    return 'Mozilla/5.0 (' + osToken + ') AppleWebKit/537.36 (KHTML, like Gecko) '
         + 'Chrome/' + BLEND_CHROME_MAJOR + '.0.0.0 Safari/537.36';
  }
  function pickBlendPlatform(r){
    const total = BLEND_PLATFORMS.reduce((a,b)=>a+b.weight,0);
    let v = r() * total;
    for (const p of BLEND_PLATFORMS){ v -= p.weight; if (v < 0) return p; }
    return BLEND_PLATFORMS[0];
  }
  const SYNTHETIC_SCREEN_PROFILES = [
    { width: 1024, height: 768 },
    { width: 1152, height: 864 },
    { width: 1280, height: 720 },
    { width: 1280, height: 800 },
    { width: 1366, height: 768 },
    { width: 1440, height: 900 },
    { width: 1600, height: 900 }
  ];
  const TIMEZONE_OFFSETS_SECONDS = {
    'America/Phoenix': -25200, 'Australia/Brisbane': 36000, 'America/Regina': -21600,
    'Asia/Tokyo': 32400, 'Asia/Singapore': 28800
  };
  function buildPersona(rfn){
    const r = rfn || rand;
    const arch = PERSONA_ARCHETYPES[Math.floor(r() * PERSONA_ARCHETYPES.length)];
    const plat = pickBlendPlatform(r);
    return {
      ...arch,
      platform: plat.platform,
      uaPlatform: plat.uaPlatform,
      ua: blendUA(plat.uaOS),
      browser: 'Chrome',
      browserVersion: BLEND_CHROME_MAJOR + '.0.0.0',
      engine: 'Blink'
    };
  }
  function collectObservedScreens(value, found){
    const out = found || new Set();
    try {
      if (typeof value === 'string') {
        for (const match of value.matchAll(/(\d{3,5})\s*[xX*,]\s*(\d{3,5})/g)) out.add(`${Number(match[1])}x${Number(match[2])}`);
        try { collectObservedScreens(JSON.parse(value), out); } catch {}
        try {
          const params = new URLSearchParams(value);
          if ([...params.keys()].length) collectObservedScreens(Object.fromEntries(params.entries()), out);
        } catch {}
      } else if (Array.isArray(value)) {
        value.forEach(item => collectObservedScreens(item, out));
      } else if (value && typeof value === 'object') {
        const pairs = [
          ['width','height'], ['screen_width','screen_height'], ['browser_width','browser_height'],
          ['viewport_width','viewport_height'], ['availWidth','availHeight'], ['avail_width','avail_height']
        ];
        for (const [widthKey, heightKey] of pairs) {
          if (value[widthKey] != null && value[heightKey] != null) out.add(`${Number(value[widthKey])}x${Number(value[heightKey])}`);
        }
        Object.values(value).forEach(item => collectObservedScreens(item, out));
      }
    } catch {}
    return out;
  }
  function withDistinctScreen(persona, originalPayload, rfn){
    const r = rfn || rand;
    const observed = collectObservedScreens(originalPayload);
    const start = Math.floor(r() * SYNTHETIC_SCREEN_PROFILES.length);
    for (let index = 0; index < SYNTHETIC_SCREEN_PROFILES.length; index++) {
      const candidate = SYNTHETIC_SCREEN_PROFILES[(start + index) % SYNTHETIC_SCREEN_PROFILES.length];
      if (!observed.has(`${candidate.width}x${candidate.height}`)) return { ...persona, screen: { ...candidate } };
    }
    let width = 1000 + Math.floor(r() * 700);
    let height = 700 + Math.floor(r() * 350);
    while (observed.has(`${width}x${height}`)) { width += 7; height += 3; }
    return { ...persona, screen: { width, height } };
  }
  function collectObservedPersonaSignals(value, key, found){
    const out = found || {
      timezones:new Set(), offsets:new Set(), locales:new Set(), countries:new Set(), regions:new Set(),
      pixelRatios:new Set(), colorDepths:new Set(), hardwareConcurrency:new Set(), deviceMemory:new Set(), touchPoints:new Set()
    };
    const normalizedKey = String(key || '').toLowerCase();
    try {
      if (typeof value === 'string') {
        const numericValue = Number(value);
        if (Number.isFinite(numericValue)) {
          if (/(^|_)(pixel_ratio|device_pixel_ratio|dpr)(_|$)/.test(normalizedKey)) out.pixelRatios.add(numericValue);
          if (/(^|_)(color_depth|pixel_depth)(_|$)/.test(normalizedKey)) out.colorDepths.add(numericValue);
          if (/(^|_)(hardware_concurrency|cpu_count|logical_processors)(_|$)/.test(normalizedKey)) out.hardwareConcurrency.add(numericValue);
          if (/(^|_)(device_memory|memory_gb)(_|$)/.test(normalizedKey)) out.deviceMemory.add(numericValue);
          if (/(^|_)(touch_points|max_touch_points)(_|$)/.test(normalizedKey)) out.touchPoints.add(numericValue);
        }
        if (/(^|_)(tz_seconds|timezone_offset|timezone_offset_seconds)(_|$)/.test(normalizedKey)) {
          const numericOffset = Number(value);
          if (Number.isFinite(numericOffset)) out.offsets.add(numericOffset);
        } else if (/(^|_)(timezone|time_zone|tz)(_|$)/.test(normalizedKey)) out.timezones.add(value);
        if (/(^|_)(locale|language|lang|browser_languages|languages)(_|$)/.test(normalizedKey)) {
          value.split(/[,;\s]+/).filter(Boolean).forEach(locale => out.locales.add(locale));
        }
        if (/(^|_)(country|country_code|nation)(_|$)/.test(normalizedKey)) out.countries.add(value.toUpperCase());
        if (/(region_edge|region_render|edge_region|render_region|datacenter|(^|_)pop($|_))/.test(normalizedKey)) out.regions.add(value.toLowerCase());
        try { collectObservedPersonaSignals(JSON.parse(value), key, out); } catch {}
        try {
          const params = new URLSearchParams(value);
          if ([...params.keys()].length) for (const [childKey, childValue] of params.entries()) collectObservedPersonaSignals(childValue, childKey, out);
        } catch {}
      } else if (typeof value === 'number') {
        if (/(^|_)(tz_seconds|timezone_offset|timezone_offset_seconds)(_|$)/.test(normalizedKey)) out.offsets.add(value);
        if (/(^|_)(pixel_ratio|device_pixel_ratio|dpr)(_|$)/.test(normalizedKey)) out.pixelRatios.add(value);
        if (/(^|_)(color_depth|pixel_depth)(_|$)/.test(normalizedKey)) out.colorDepths.add(value);
        if (/(^|_)(hardware_concurrency|cpu_count|logical_processors)(_|$)/.test(normalizedKey)) out.hardwareConcurrency.add(value);
        if (/(^|_)(device_memory|memory_gb)(_|$)/.test(normalizedKey)) out.deviceMemory.add(value);
        if (/(^|_)(touch_points|max_touch_points)(_|$)/.test(normalizedKey)) out.touchPoints.add(value);
      } else if (Array.isArray(value)) {
        value.forEach(item => collectObservedPersonaSignals(item, key, out));
      } else if (value && typeof value === 'object') {
        for (const [childKey, childValue] of Object.entries(value)) collectObservedPersonaSignals(childValue, childKey, out);
      }
    } catch {}
    return out;
  }
  const HOST_FINGERPRINT = {
    timezone: (() => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone; } catch { return ''; } })(),
    offsetSeconds: (() => { try { return -new Date().getTimezoneOffset() * 60; } catch { return 0; } })(),
    locales: (() => { try { return [navigator.language, ...(navigator.languages || [])].filter(Boolean); } catch { return []; } })(),
    pixelRatio: Number(window.devicePixelRatio || 1),
    colorDepth: Number(window.screen?.colorDepth || 24),
    hardwareConcurrency: Number(navigator.hardwareConcurrency || 0),
    deviceMemory: Number(navigator.deviceMemory || 0),
    touchPoints: Number(navigator.maxTouchPoints || 0)
  };
  function distinctNumber(candidates, observed, hostValue, rfn){
    const r = rfn || rand;
    const available = candidates.filter(value => value !== hostValue && !observed.has(value));
    if (available.length) return available[Math.floor(r() * available.length)];
    let fallback = Number(hostValue || 0) + 1;
    while (observed.has(fallback) || fallback === hostValue) fallback += 1;
    return fallback;
  }
  function withDistinctFingerprint(persona, originalPayload, rfn){
    const r = rfn || rand;
    const observed = collectObservedPersonaSignals(originalPayload, '');
    if (HOST_FINGERPRINT.timezone) observed.timezones.add(HOST_FINGERPRINT.timezone);
    HOST_FINGERPRINT.locales.forEach(locale => observed.locales.add(locale));
    observed.offsets.add(HOST_FINGERPRINT.offsetSeconds);
    const candidates = PERSONA_ARCHETYPES.filter(candidate =>
      !observed.timezones.has(candidate.tz) &&
      !observed.offsets.has(TIMEZONE_OFFSETS_SECONDS[candidate.tz] ?? 0) &&
      !observed.locales.has(candidate.locale) &&
      !observed.countries.has(candidate.country.code) &&
      !observed.regions.has(candidate.region)
    );
    const pool = candidates.length ? candidates : PERSONA_ARCHETYPES.filter(candidate =>
      !observed.timezones.has(candidate.tz) && !observed.offsets.has(TIMEZONE_OFFSETS_SECONDS[candidate.tz] ?? 0)
    );
    let arch;
    if (pool.length) {
      arch = pool[Math.floor(r() * pool.length)];
    } else {
      const base = PERSONA_ARCHETYPES[Math.floor(r() * PERSONA_ARCHETYPES.length)];
      const possibleOffsets = [-43200,-39600,-36000,-32400,-28800,-25200,-21600,-18000,-14400,-10800,-7200,-3600,3600,7200,10800,14400,18000,21600,25200,28800,32400,36000,39600,43200,46800,50400];
      const offsetSeconds = possibleOffsets.find(offset => !observed.offsets.has(offset)) ?? 50400;
      const hours = Math.abs(offsetSeconds / 3600);
      const tz = `Etc/GMT${offsetSeconds > 0 ? '-' : '+'}${hours}`;
      arch = { ...base, tz, offsetSeconds };
    }
    const fingerprint = {
      pixelRatio: distinctNumber([1,1.25,1.5,2], observed.pixelRatios, HOST_FINGERPRINT.pixelRatio, r),
      colorDepth: distinctNumber([16,24,32], observed.colorDepths, HOST_FINGERPRINT.colorDepth, r),
      hardwareConcurrency: null,
      deviceMemory: null,
      touchPoints: null
    };
    return withDistinctScreen({ ...persona, ...arch, ...fingerprint }, originalPayload, r);
  }
  const pagePersonaRandom = seededRandForHost(location.hostname);
  const PAGE_PERSONA = withDistinctFingerprint(buildPersona(pagePersonaRandom), {
    screen_width: window.screen?.width,
    screen_height: window.screen?.height,
    avail_width: window.screen?.availWidth,
    avail_height: window.screen?.availHeight,
    viewport_width: window.innerWidth,
    viewport_height: window.innerHeight,
    timezone: HOST_FINGERPRINT.timezone,
    tz_seconds: HOST_FINGERPRINT.offsetSeconds,
    browser_languages: HOST_FINGERPRINT.locales,
    pixel_ratio: HOST_FINGERPRINT.pixelRatio,
    color_depth: HOST_FINGERPRINT.colorDepth,
    hardware_concurrency: HOST_FINGERPRINT.hardwareConcurrency,
    device_memory: HOST_FINGERPRINT.deviceMemory,
    max_touch_points: HOST_FINGERPRINT.touchPoints
  }, pagePersonaRandom);
  function cloneInit(init){ const copy = Object.assign({}, (init||{})); if (init && init.headers) copy.headers = new Headers(init.headers instanceof Headers ? init.headers : init.headers); else copy.headers = new Headers(); return copy; }
  function applyPersonaToInitHeaders(init, persona){ const ni = cloneInit(init); ni.headers.set('Accept-Language', (persona.locale||'en-US') + ',en;q=0.8'); ['Sec-CH-UA-Platform','Sec-CH-UA-Platform-Version','Sec-CH-UA-Arch','Sec-CH-UA-Model','Sec-CH-UA-Full-Version','Sec-CH-UA-Full-Version-List','Sec-CH-UA-WoW64'].forEach(h=>ni.headers.delete(h)); return ni; }
  function normalizeRegionParams(u){ try { const p=u.searchParams; ['gl','gr','geo','market','country','region'].forEach(k=>p.has(k)&&p.delete(k)); if (p.has('hl')) p.set('hl','en'); if (p.has('language')) p.set('language','en-US'); if (p.has('timezone')) p.set('timezone','UTC'); } catch {} return u; }
  function tryMutateBody(init, mutateKV){
    if (!init) return init;
    try {
      if (typeof init.body === 'string' && /(^|[;&])\w+=/.test(init.body)){
        const usp = new URLSearchParams(init.body); for (const [k,v] of [...usp.entries()]) usp.set(k, mutateKV(k,v));
        const ni = cloneInit(init); ni.body = usp.toString(); ni.headers.set('content-type','application/x-www-form-urlencoded'); return ni;
      }
      const ct = extractContentType(init.headers||'');
      if (typeof init.body === 'string' && /json/i.test(ct)){
        try { const o = JSON.parse(init.body); const mutated = mutateObjectSchema(o, mutateKV); const ni = cloneInit(init); ni.body = JSON.stringify(mutated); ni.headers.set('content-type','application/json'); return ni; } catch {}
      }
    } catch {}
    return init;
  }
  function mutateObjectSchema(obj, mutateKV){
    if (Array.isArray(obj)) return obj.map(v => typeof v === 'string' ? mutateKV('', v) : (typeof v === 'object' ? mutateObjectSchema(v, mutateKV) : v));
    if (obj && typeof obj === 'object'){
      const out = {}; for (const k of Object.keys(obj)){ const v = obj[k]; out[k] = (typeof v==='string') ? mutateKV(k,v) : (typeof v==='object' ? mutateObjectSchema(v, mutateKV) : v); }
      return out;
    }
    return obj;
  }
  function hostOf(urlStr){ try { return new URL(urlStr, location.href).hostname; } catch { return ''; } }
  function pathOf(urlStr){ try { return new URL(urlStr, location.href).pathname; } catch { return ''; } }
  function isFacebookHost(h){ return /(^|\.)facebook\.com$|(^|\.)fbcdn\.net$|(^|\.)instagram\.com$/.test(h||''); }
  function isFBPixelPath(p){ return /\/tr\//.test(p||'') || /\/pixel\//.test(p||'') || /\/events/.test(p||''); }
  function mutateFB(urlStr, init){
    try {
      const u = new URL(urlStr, location.href); normalizeRegionParams(u);
      const r = seededRandForHost(u.hostname); const persona = withDistinctFingerprint(buildPersona(r), urlStr, r); const p = u.searchParams;
      const anonID = `fbp.${Math.floor(1000000000000 + r()*8999999999999)}`;
      p.set('dl', syntheticPrivateUrl(r)); p.set('dr',''); p.set('ua', persona.ua);
      p.set('fbp', anonID); p.set('fbc',''); if (!p.has('ev')) { p.set('it','0'); p.set('ev','PageView'); }
      const ni = applyPersonaToInitHeaders(init, persona);
      return [u.toString(), ni];
    } catch { return [urlStr, init]; }
  }
  function isTikTokHost(h){ return /(^|\.)tiktok\.com$|(^|\.)ttwstatic\.com$/.test(h||''); }
  function isTikTokPixelPath(p){ return /\/i18n\/pixel\//.test(p||'') || /\/api\/track\//.test(p||''); }
  function mutateTikTok(urlStr, init){
    try {
      const u = new URL(urlStr, location.href); normalizeRegionParams(u);
      const r = seededRandForHost(u.hostname); const persona = withDistinctFingerprint(buildPersona(r), urlStr, r); const p = u.searchParams;
      p.set('referer', syntheticPrivateUrl(r)); p.set('user_agent', persona.ua); p.set('timezone', persona.tz);
      p.set('country', persona.country.code);
      p.set('screen_width', String(persona.screen.width)); p.set('screen_height', String(persona.screen.height)); p.set('language', persona.locale);
      const ni = applyPersonaToInitHeaders(init, persona);
      return [u.toString(), ni];
    } catch { return [urlStr, init]; }
  }
  function isGenericAnalyticsHost(h){ return /google-analytics\.com$|mixpanel\.com$|segment\.io$|hotjar\.com$|fullstory\.com$/.test(h||''); }
  function mutateGeneric(urlStr, init){
    try {
      const u = new URL(urlStr, location.href); normalizeRegionParams(u);
      const r = seededRandForHost(u.hostname); const persona = withDistinctFingerprint(buildPersona(r), urlStr, r); const p = u.searchParams;
      if (p.has('dl')) p.set('dl', syntheticPrivateUrl(r)); if (p.has('dr')) p.set('dr',''); if (p.has('ul')) p.set('ul', persona.locale);
      if (p.has('country')) p.set('country', persona.country.code);
      if (p.has('sr')) p.set('sr', `${persona.screen.width}x${persona.screen.height}`);
      const ni = applyPersonaToInitHeaders(init, persona);
      return [u.toString(), ni];
    } catch { return [urlStr, init]; }
  }
  const SCHEMAS = [
    { name: 'facebook_pixel', test: (u)=>{ const h=hostOf(u), p=pathOf(u); return isFacebookHost(h) && isFBPixelPath(p); }, mutate: mutateFB },
    { name: 'tiktok_pixel', test: (u)=>{ const h=hostOf(u), p=pathOf(u); return isTikTokHost(h) && isTikTokPixelPath(p); }, mutate: mutateTikTok },
    { name: 'generic_analytics', test: (u)=>{ const h=hostOf(u); return isGenericAnalyticsHost(h); }, mutate: mutateGeneric }
  ];
  function applySchemas(urlStr, init){
    try {
      for (const s of SCHEMAS){ if (s.test(urlStr)) { return s.mutate(urlStr, init); } }
    } catch {}
    return [urlStr, init];
  }

  function amplitudeFor(feature){
    switch (MODE) {
      case 'baseline': return 0.0002;
      case 'moderate': return 0.0008;
      case 'strict': return 0.0025; // heavier noise
      default: return 0.0008;
    }
  }

  // If fully disabled, exit without patching anything
  if (!ENABLED) { return; }

  // sendBeacon suppression / audit
  try {
    const origBeacon = navigator.sendBeacon?.bind(navigator);
    if (origBeacon) {
      Object.defineProperty(navigator, 'sendBeacon', { configurable: true, writable: true, value: function(url, data){
        try {
          const u = new URL(url, location.href);
          if (shouldPoison(u.toString())){
            const benjiBinding = benjiBindingForUrl(u.toString());
            if (AUDIT) {
              postPoison({ url: u.toString(), method: 'beacon', preview: '', action: benjiBinding ? 'benji_audit' : 'audit', ruleId: benjiBinding ? 'benji_endpoint' : '' });
            } else if (MODE === 'strict' || benjiBinding) {
              const beforePreview = payloadPreview(data);
              let newUrl = u.toString();
              let newInit = { body: data, headers: new Headers() };
              [newUrl, newInit] = applySchemas(newUrl, newInit);
              newInit = tryMutateBody(newInit, (k,v)=>v);
              const poisoned = buildPoison(newInit.body, '', hostOf(newUrl), benjiBinding?.poisoning);
              postPoison({ url: newUrl, method: 'beacon', beforePreview, afterPreview: payloadPreview(poisoned), action: benjiBinding ? 'benji_modify' : 'modify', ruleId: benjiBinding ? 'benji_endpoint' : '' });
              return origBeacon(newUrl, poisoned);
            } else {
              postPoison({ url: u.toString(), method: 'beacon', preview: '', action: 'suppress' });
              return true; // Suppress beacon
            }
          }
        } catch {}
        return origBeacon(url, data);
      }});
    }

    // fetch poisoning (strict) and suppression for analytics endpoints
    try {
      if (window.fetch) {
        const origFetch = window.fetch.bind(window);
        window.fetch = async function(input, init){
          try {
            const req = new Request(input, init);
            const url = req.url;
            if (shouldPoison(url)){
              const benjiBinding = benjiBindingForUrl(url);
              if (AUDIT) {
                postPoison({ url, method: (req.method||'fetch'), preview: '', action: benjiBinding ? 'benji_audit' : 'audit', ruleId: benjiBinding ? 'benji_endpoint' : '' });
              } else if (MODE === 'strict' || benjiBinding) {
                let newUrl = url;
                let originalBody = init && Object.prototype.hasOwnProperty.call(init, 'body') ? init.body : undefined;
                if (originalBody === undefined && !['GET','HEAD'].includes(String(req.method || 'GET').toUpperCase())) {
                  try { originalBody = await req.clone().text(); } catch {}
                }
                const beforePreview = payloadPreview(originalBody);
                let newInit = {
                  ...(init||{}),
                  method: req.method,
                  headers: new Headers(req.headers),
                  credentials: req.credentials,
                  cache: req.cache,
                  redirect: req.redirect,
                  referrer: req.referrer,
                  referrerPolicy: req.referrerPolicy,
                  integrity: req.integrity,
                  keepalive: req.keepalive,
                  signal: req.signal,
                  body: originalBody
                };
                [newUrl, newInit] = applySchemas(newUrl, newInit);
                newInit = tryMutateBody(newInit, (k,v)=>v);
                const ct = extractContentType(newInit.headers);
                const poisoned = buildPoison(newInit.body, ct, hostOf(newUrl), benjiBinding?.poisoning);
                newInit.body = poisoned;
                if (ct && !/json|x-www-form-urlencoded/i.test(ct)) { newInit.headers.set('content-type', 'application/json'); }
                postPoison({ url: newUrl, method: (req.method||'fetch'), beforePreview, afterPreview: payloadPreview(poisoned), action: benjiBinding ? 'benji_modify' : 'modify', ruleId: benjiBinding ? 'benji_endpoint' : '' });
                return origFetch(newUrl, newInit);
              } else {
                const newInit = { ...(init||{}), body: undefined };
                postPoison({ url, method: (req.method||'fetch'), preview: '', action: 'suppress' });
                return origFetch(url, newInit);
              }
            }
          } catch {}
          return origFetch(input, init);
        };
      }
    } catch {}

    // XMLHttpRequest poisoning (strict) and suppression
    try {
      const XHR = window.XMLHttpRequest;
      if (XHR) {
        const open = XHR.prototype.open;
        const send = XHR.prototype.send;
        XHR.prototype.open = function(method, url, async, user, password){ this.__poise_url = String(url||''); return open.apply(this, arguments); };
        XHR.prototype.send = function(body){
          try {
            const url = this.__poise_url || '';
            if (shouldPoison(url)){
              const benjiBinding = benjiBindingForUrl(url);
              if (AUDIT) {
                postPoison({ url, method: 'xhr', preview: '', action: benjiBinding ? 'benji_audit' : 'audit', ruleId: benjiBinding ? 'benji_endpoint' : '' });
              } else if (MODE === 'strict' || benjiBinding) {
                const beforePreview = payloadPreview(body);
                let newUrl = url;
                let newInit = { body, headers: new Headers() };
                [newUrl, newInit] = applySchemas(newUrl, newInit);
                newInit = tryMutateBody(newInit, (k,v)=>v);
                const poisoned = buildPoison(newInit.body, '', hostOf(newUrl), benjiBinding?.poisoning);
                postPoison({ url: newUrl, method: 'xhr', beforePreview, afterPreview: payloadPreview(poisoned), action: benjiBinding ? 'benji_modify' : 'modify', ruleId: benjiBinding ? 'benji_endpoint' : '' });
                this.__poise_url = newUrl;
                return send.call(this, poisoned);
              } else {
                postPoison({ url, method: 'xhr', preview: '', action: 'suppress' });
                return send.call(this, undefined);
              }
            }
          } catch {}
          return send.call(this, body);
        };
      }
    } catch {}

    // NetworkInformation clamp
    try {
      const conn = navigator.connection || navigator.mozConnection || navigator.webkitConnection;
      if (conn){
        const networkProfile = (MODE === 'baseline') ? {
          effectiveType: '4g',
          rtt: 70,
          downlink: 50,
          saveData: false
        } : (MODE === 'moderate') ? {
          effectiveType: '3g',
          rtt: 200,
          downlink: 5,
          saveData: false
        } : {
          effectiveType: '2g',
          rtt: 800,
          downlink: 1,
          saveData: true
        };
        for (const [k,v] of Object.entries(networkProfile)){
          try { Object.defineProperty(conn, k, { configurable: true, get(){ return v; } }); } catch {}
        }
      }
    } catch {}

    // Plugins/mimeTypes neutralization
    try {
      const emptyArrayLike = () => ({ length: 0, item: () => null, namedItem: () => null, refresh: () => {} });
      try { Object.defineProperty(navigator, 'plugins', { configurable: true, get(){ return emptyArrayLike(); } }); } catch {}
      try { Object.defineProperty(navigator, 'mimeTypes', { configurable: true, get(){ return emptyArrayLike(); } }); } catch {}
    } catch {}

  } catch {}

  // Screen geometry is the first fingerprint transform: never expose the observed dimensions.
  try {
    if ('devicePixelRatio' in window){ try { Object.defineProperty(window, 'devicePixelRatio', { configurable: true, get(){ return PAGE_PERSONA.pixelRatio; } }); } catch {} }
    if ('screen' in window){
      const screenProfile = {
        width: PAGE_PERSONA.screen.width,
        height: PAGE_PERSONA.screen.height,
        availWidth: PAGE_PERSONA.screen.width,
        availHeight: Math.max(600, PAGE_PERSONA.screen.height - 40)
      };
      Object.entries(screenProfile).forEach(([property, value]) => {
        if (property in screen) try { Object.defineProperty(screen, property, { configurable: true, get(){ return value; } }); } catch {}
      });
      if ('colorDepth' in screen){ try { Object.defineProperty(screen, 'colorDepth', { configurable: true, get(){ return PAGE_PERSONA.colorDepth; } }); } catch {} }
      if ('pixelDepth' in screen){ try { Object.defineProperty(screen, 'pixelDepth', { configurable: true, get(){ return PAGE_PERSONA.colorDepth; } }); } catch {} }
    }
  } catch {}

  // Deterministic replacement-value generators.
  const GIVEN_NAMES = ['Alex','Jordan','Taylor','Morgan','Casey','Jamie','Avery','Cameron','Riley','Drew'];
  const FAMILY_NAMES = ['Morgan','Parker','Reed','Campbell','Bennett','Sullivan','Hayes','Foster','Brooks','Turner'];
  const PROJECT_WORDS = ['atlas','harbor','summit','bridge','canvas','signal','ledger','northstar','orbit','field'];
  function syntheticGivenName(rfn){ const r=rfn||rand; return GIVEN_NAMES[Math.floor(r()*GIVEN_NAMES.length)]; }
  function syntheticFamilyName(rfn){ const r=rfn||rand; return FAMILY_NAMES[Math.floor(r()*FAMILY_NAMES.length)]; }
  function syntheticUsername(rfn){ const r=rfn||rand; return `${GIVEN_NAMES[Math.floor(r()*GIVEN_NAMES.length)].toLowerCase()}${FAMILY_NAMES[Math.floor(r()*FAMILY_NAMES.length)].toLowerCase()}${Math.floor(100+r()*900)}`; }
  function syntheticCohortEmail(rfn){ const r = rfn || rand; return `${syntheticUsername(r)}@outlook.com`; }
  function syntheticCohortUUID(rfn){ const r = rfn || rand; const s=()=>Math.floor(r()*0x10000).toString(16).padStart(4,'0'); return `${s()+s()}-${s()}-${s()}-${s()}-${s()+s()+s()}`; }
  function syntheticCohortPhone(rfn){ const r = rfn || rand; return `+120255501${Math.floor(r()*10).toString().padStart(2,'0')}`; }
  function syntheticCohortName(rfn){ const r = rfn || rand; return `${syntheticGivenName(r)} ${syntheticFamilyName(r)}`; }
  function syntheticCohortHash(rfn){
    const r = rfn || rand;
    let value = '';
    for (let index = 0; index < 64; index++) value += Math.floor(r() * 16).toString(16);
    return value;
  }
  function syntheticRepositoryName(rfn){ const r = rfn || rand; return `${PROJECT_WORDS[Math.floor(r()*PROJECT_WORDS.length)]}-${PROJECT_WORDS[Math.floor(r()*PROJECT_WORDS.length)]}`; }
  function syntheticRepositoryNwo(rfn){ const r = rfn || rand; return `${syntheticUsername(r)}/${syntheticRepositoryName(r)}`; }
  function invertedBoolean(value){
    if (typeof value === 'boolean') return !value;
    if (typeof value === 'number') return value === 0 ? 1 : 0;
    const normalized = String(value).toLowerCase();
    if (normalized === 'true' || normalized === '1') return typeof value === 'string' ? 'false' : false;
    if (normalized === 'false' || normalized === '0') return typeof value === 'string' ? 'true' : true;
    return typeof value === 'string' ? 'false' : false;
  }
  const DEFUNCT_BASE = ['Microsoft Teams','Salesforce','Slack','Atlassian','Adobe','Zoom','Dropbox','Notion','ServiceNow','GitHub'];
  function syntheticDefunct(rfn, customNames){
    const r = rfn || rand;
    const pool = (Array.isArray(customNames) && customNames.length) ? customNames : (DEFUNCT_CUSTOM.length ? DEFUNCT_CUSTOM : DEFUNCT_BASE);
    return pool[Math.floor(r()*pool.length)] || 'Nortel';
  }

  function syntheticPrivateUrl(rfn, replacementUrl){
    if (replacementUrl) return replacementUrl;
    const r = rfn || rand;
    const destinations = ['https://www.wikipedia.org/','https://www.microsoft.com/','https://www.apple.com/','https://www.canada.ca/','https://www.bbc.com/'];
    return destinations[Math.floor(r()*destinations.length)];
  }
  function syntheticDocumentationIp(rfn){
    const r = rfn || rand;
    return `198.51.100.${Math.floor(1 + r()*253)}`;
  }
  const ALLOWED_COORDINATES = {
    US: [33.4484, -112.0740], GB: [51.5074, -0.1278], AU: [-27.4698, 153.0251],
    NZ: [-36.8509, 174.7645], DE: [52.5200, 13.4050], FR: [48.8566, 2.3522],
    CA: [50.4452, -104.6189], JP: [35.6762, 139.6503], SG: [1.3521, 103.8198]
  };
  function scoreForScale(value, high){
    const numeric = Number(value);
    if (!Number.isFinite(numeric)) return high ? 'excellent' : 'low';
    let score;
    if (Math.abs(numeric) <= 1) score = high ? 0.97 : 0.03;
    else if (Math.abs(numeric) <= 5) score = high ? 4.9 : 0.1;
    else if (Math.abs(numeric) <= 10) score = high ? 9.7 : 0.3;
    else if (Math.abs(numeric) <= 100) score = high ? 97 : 3;
    else if (Math.abs(numeric) <= 850) score = high ? 825 : 15;
    else score = high ? 960 : 30;
    return typeof value === 'string' ? String(score) : score;
  }
  function syntheticTimestamp(value, rfn){
    const r = rfn || rand;
    const numeric = Number(value);
    const base = Number.isFinite(numeric) ? numeric : Date.now();
    const unit = Math.abs(base) < 1e11 ? 1 : 1000;
    const shifted = Math.floor((base + Math.floor((7 + r() * 84) * 24 * 3600 * unit)) / (24 * 3600 * unit)) * (24 * 3600 * unit);
    return typeof value === 'string' ? String(shifted) : shifted;
  }
  function normalizedPoisoningPolicy(value){
    const input = value && typeof value === 'object' ? value : {};
    return {
      screenGeometry: input.screenGeometry !== false,
      browserIdentity: input.browserIdentity !== false,
      directIdentifiers: input.directIdentifiers !== false,
      privateUrls: input.privateUrls !== false,
      geography: input.geography !== false,
      organizations: input.organizations !== false,
      reputation: input.reputation !== false,
      replacementUrl: String(input.replacementUrl || ''),
      organizationNames: Array.isArray(input.organizationNames) ? input.organizationNames : []
    };
  }
  function mutateKeyValue(k, v, rfn, persona, poisoning){
    const K = String(k || '').toLowerCase();
    const r = rfn || rand;
    const profile = persona || buildPersona(r);
    const policy = normalizedPoisoningPolicy(poisoning);
    const stringValue = typeof v === 'string' ? v : '';
    const looksLikeUrl = /^https?:\/\//i.test(stringValue) || /^wss?:\/\//i.test(stringValue);
    if (policy.screenGeometry && /(screen_resolution|browser_resolution|viewport_resolution|screen_size|browser_size|viewport_size|screen_dimensions|browser_dimensions|viewport_dimensions)/.test(K)) return `${profile.screen.width}x${profile.screen.height}`;
    if (policy.screenGeometry && /(^|_)(screen_width|browser_width|viewport_width|avail_width|available_width)(_|$)/.test(K)) return profile.screen.width;
    if (policy.screenGeometry && /(^|_)(screen_height|browser_height|viewport_height|avail_height|available_height)(_|$)/.test(K)) return profile.screen.height;
    if (policy.screenGeometry && /(^|_)(pixel_ratio|device_pixel_ratio|dpr)(_|$)/.test(K)) return profile.pixelRatio;
    if (policy.screenGeometry && /(^|_)(color_depth|pixel_depth)(_|$)/.test(K)) return profile.colorDepth;
    if (policy.browserIdentity && /(^|_)(hardware_concurrency|cpu_count|logical_processors)(_|$)/.test(K)) return profile.hardwareConcurrency;
    if (policy.browserIdentity && /(^|_)(device_memory|memory_gb)(_|$)/.test(K)) return profile.deviceMemory;
    if (policy.browserIdentity && /(^|_)(touch_points|max_touch_points)(_|$)/.test(K)) return profile.touchPoints;
    if (policy.browserIdentity && /(^|_)(browser_languages|languages)(_|$)/.test(K)) return `${profile.locale},en`;
    if (policy.browserIdentity && /(^|_)(user_agent|useragent|browser_ua|ua)(_|$)/.test(K)) return profile.ua;
    if (policy.browserIdentity && /(^|_)(browser_version|browserversion)(_|$)/.test(K)) return profile.browserVersion;
    if (policy.browserIdentity && /(^|_)(browser|browser_name)(_|$)/.test(K)) return profile.browser;
    if (policy.browserIdentity && /(^|_)(engine|browser_engine)(_|$)/.test(K)) return profile.engine;
    if (policy.browserIdentity && /(^|_)(platform|navigator_platform)(_|$)/.test(K)) return profile.platform;
    if (policy.directIdentifiers && /(^|_)(timestamp|event_time|client_time|occurred_at|created_at)(_|$)/.test(K)) return syntheticTimestamp(v, r);
    if (policy.geography && /(^|_)(tz_seconds|timezone_offset|timezone_offset_seconds)(_|$)/.test(K)) return profile.offsetSeconds ?? TIMEZONE_OFFSETS_SECONDS[profile.tz] ?? 0;
    if (policy.directIdentifiers && /(^|_)(actor_hash|user_hash|visitor_hash|identity_hash|sha256|hash)(_|$)/.test(K)) return syntheticCohortHash(r);
    if (policy.directIdentifiers && /(^|_)(repository_network_root_id|repository_id|repo_id)(_|$)/.test(K)) return syntheticCohortUUID(r);
    if (policy.directIdentifiers && /(^|_)(repository_network_root_nwo|repository_nwo|repo_nwo)(_|$)/.test(K)) return syntheticRepositoryNwo(r);
    if (policy.directIdentifiers && /(^|_)(repository_public|repository_is_fork|repo_public|repo_is_fork|is_fork)(_|$)/.test(K)) return invertedBoolean(v);
    if (policy.directIdentifiers && /(^|_)(repository_name|repo_name)(_|$)/.test(K)) return syntheticRepositoryName(r);
    if (policy.geography && /(^|_)(region_edge|region_render|edge_region|render_region|datacenter|pop)(_|$)/.test(K)) return profile.region;
    if (policy.directIdentifiers && /(^|_)(staff|admin|employee|internal_user)(_|$)/.test(K)) return invertedBoolean(v);
    if (policy.privateUrls && (looksLikeUrl || /(^|_)(url|uri|href|page|page_url|document_url|referrer|referer|source_url|target_url|canonical)(_|$)/.test(K))) return syntheticPrivateUrl(r, policy.replacementUrl);
    if (policy.directIdentifiers && /(^|_)(title|page_title|document_title)(_|$)/.test(K)) return ['Documentation','Account overview','Project dashboard','News','Search results'][Math.floor(r()*5)];
    if (policy.directIdentifiers && /email/.test(K)) return syntheticCohortEmail(r);
    if (policy.directIdentifiers && /phone|tel/.test(K)) return syntheticCohortPhone(r);
    if (policy.directIdentifiers && /(uuid|(^|_)id($|_)|client_id|cid|user_id|actor_id|account_id|device_id|visitor_id)/.test(K)) return syntheticCohortUUID(r);
    if (policy.directIdentifiers && /(^|_)(first_name|given_name)(_|$)/.test(K)) return syntheticGivenName(r);
    if (policy.directIdentifiers && /(^|_)(last_name|family_name|surname)(_|$)/.test(K)) return syntheticFamilyName(r);
    if (policy.directIdentifiers && /(^|_)(login|username|handle)(_|$)/.test(K)) return syntheticUsername(r);
    if (policy.directIdentifiers && /(^|_)(name|fullname|display_name|actor)(_|$)/.test(K)) return syntheticCohortName(r);
    if (policy.geography && /(country_code|country_iso|iso_country)/.test(K)) return profile.country.code;
    if (policy.geography && /(^|_)(country|nation|citizenship)(_|$)/.test(K)) return (stringValue.length === 2 ? profile.country.code : profile.country.name);
    if (policy.geography && /(^|_)(city|locality)(_|$)/.test(K)) return profile.country.city;
    if (policy.geography && /(^|_)(locale|language|lang)(_|$)/.test(K)) return profile.locale;
    if (policy.geography && /(^|_)(timezone|time_zone|tz)(_|$)/.test(K)) return profile.tz;
    if (policy.directIdentifiers && /(^|_)(ip|ip_address|client_ip|remote_ip)(_|$)/.test(K)) return syntheticDocumentationIp(r);
    if (policy.directIdentifiers && /(^|_)(address|street_address|mailing_address)(_|$)/.test(K)) return `${Math.floor(10 + r()*989)} King Street, ${profile.country.city}, ${profile.country.name}`;
    if (policy.directIdentifiers && /(^|_)(postal|postal_code|postcode|zip|zip_code)(_|$)/.test(K)) return `${Math.floor(10000 + r()*89999)}`;
    if (policy.geography && /(^|_)(latitude|lat)(_|$)/.test(K)) return (ALLOWED_COORDINATES[profile.country.code] || [43.6532, -79.3832])[0];
    if (policy.geography && /(^|_)(longitude|lng|lon)(_|$)/.test(K)) return (ALLOWED_COORDINATES[profile.country.code] || [43.6532, -79.3832])[1];
    if (policy.organizations && /(brand|company|org|organization|vendor|employer|advertiser|app|product|agency)/.test(K)) return syntheticDefunct(r, policy.organizationNames);
    if (policy.reputation && /(risk|fraud|abuse|default|delinquency|suspicion|threat)/.test(K)) return scoreForScale(v, false);
    if (policy.reputation && /(trust|reputation|social.?credit|creditscore|credit_score|standing|reliability|compliance|integrity|worthiness|(^|_)(score|rating)($|_))/.test(K)) return scoreForScale(v, true);
    return v;
  }
  function sanitizeTelemetry(value, rfn, persona, key, poisoning){
    const r = rfn || rand;
    const profile = persona || buildPersona(r);
    const normalizedKey = String(key || '').toLowerCase();
    if (Array.isArray(value) && normalizedPoisoningPolicy(poisoning).browserIdentity && /(^|_)(browser_languages|languages)(_|$)/.test(normalizedKey)) return [profile.locale, 'en'];
    if (Array.isArray(value)) return value.map(item => sanitizeTelemetry(item, r, profile, key, poisoning));
    if (value && typeof value === 'object') {
      const out = {};
      for (const [childKey, childValue] of Object.entries(value)) out[childKey] = sanitizeTelemetry(childValue, r, profile, childKey, poisoning);
      return out;
    }
    return mutateKeyValue(key, value, r, profile, poisoning);
  }
  function payloadPreview(value){
    try {
      if (typeof value === 'string') return value.slice(0, 16384);
      if (value instanceof URLSearchParams) return value.toString().slice(0, 16384);
      if (typeof Blob !== 'undefined' && value instanceof Blob) return `[Blob ${value.size} bytes; ${value.type || 'unknown type'}]`;
      if (typeof FormData !== 'undefined' && value instanceof FormData) return '[FormData body; synchronous preview unavailable]';
      if (value == null) return '';
      return JSON.stringify(value).slice(0, 16384);
    } catch { return '[Payload preview unavailable]'; }
  }

  function buildPoison(data, contentType, host, poisoning){
    try {
      const trackerHost = host || location.hostname;
      const r = seededRandForHost(trackerHost);
      const persona = withDistinctFingerprint(buildPersona(r), data, r);

      if ((contentType && /application\/x-www-form-urlencoded/i.test(contentType)) || (typeof data === 'string' && /(^|&)\w+=/.test(data))){
        const original = typeof data === 'string' ? data : '';
        const params = new URLSearchParams(original);
        const output = new URLSearchParams();
        let changed = false;
        for (const [key, value] of params.entries()) {
          const nextValue = String(mutateKeyValue(key, value, r, persona, poisoning));
          if (nextValue !== value) changed = true;
          output.append(key, nextValue);
        }
        return changed ? output.toString() : original;
      }

      let obj = {};
      if (typeof data === 'string' && data.trim()) {
        try { obj = JSON.parse(data); } catch { obj = {}; }
      } else if (data && typeof data === 'object') {
        try { obj = JSON.parse(JSON.stringify(data)); } catch { obj = {}; }
      }

      if (!obj || typeof obj !== 'object') obj = {};
      obj = sanitizeTelemetry(obj, r, persona, '', poisoning);
      const serialized = JSON.stringify(obj);
      if (typeof data === 'string') {
        try { if (serialized === JSON.stringify(JSON.parse(data))) return data; } catch {}
      }
      return serialized;
    } catch {
      return (typeof data === 'string') ? data : '';
    }
  }

  function mutateObject(obj, host, poisoning){
    try {
      const trackerHost = host || location.hostname;
      const r = seededRandForHost(trackerHost);
      const persona = withDistinctFingerprint(buildPersona(r), obj, r);
      return sanitizeTelemetry(obj, r, persona, '', poisoning);
    } catch { return obj; }
  }

  // Wrap WebSocket
  try {
    const WS = window.WebSocket;
    if (WS){
      const MPWS = function(url, protocols){
        const ws = new WS(url, protocols);
        const urlStr = (typeof url === 'string') ? url : (url && url.url) || '';
        const origSend = ws.send.bind(ws);
        ws.send = function(data){
          try {
            if (AUDIT && isMatch(urlStr)){
              postPoison({ url: urlStr, method: 'ws', preview: '', action: 'audit' });
              return origSend(data);
            }
            if (shouldPoison(urlStr) && typeof data === 'string' && data.trim().startsWith('{')){
              const beforePreview = payloadPreview(data);
              const parsed = JSON.parse(data);
              const benjiBinding = benjiBindingForUrl(urlStr);
              const mutated = mutateObject(parsed, hostOf(urlStr), benjiBinding?.poisoning);
              data = JSON.stringify(mutated);
              postPoison({ url: urlStr, method: 'ws', beforePreview, afterPreview: payloadPreview(data), action: benjiBinding ? 'benji_modify' : 'modify', ruleId: benjiBinding ? 'benji_endpoint' : '' });
            }
          } catch {}
          return origSend(data);
        };
        return ws;
      };
      MPWS.prototype = WS.prototype;
      window.WebSocket = MPWS;
    }
  } catch {}

  // performance.now quantization
  try {
    if (CFG.modules?.perfQuantize !== false && 'performance' in window) {
      const step = (MODE === 'strict' ? 12 : (MODE === 'moderate' ? 8 : 4)); // ms
      const offset = Math.floor(rand()*step);
      const origNow = performance.now.bind(performance);
      Object.defineProperty(performance, 'now', { configurable: true, writable: true, value: function(){
        const v = origNow();
        return Math.floor((v + offset) / step) * step;
      }});
    }
  } catch {}

  // Date skew/quantization
  try {
    const stepMs = (MODE === 'strict' ? 25 : (MODE === 'moderate' ? 12 : 6));
    const skew = (MODE === 'baseline' ? (Math.floor(rand()*60) - 30) : (Math.floor(rand()*500) - 250));
    const origDateNow = Date.now.bind(Date);
    const OrigDate = Date;
    // eslint-disable-next-line no-global-assign
    Date = function(...args){
      switch (args.length){
        case 0: return new OrigDate(Date.now());
        default: return new OrigDate(...args);
      }
    };
    Date.prototype = OrigDate.prototype;
    Date.parse = OrigDate.parse;
    Date.UTC = OrigDate.UTC;
    // Reattach quantized Date.now after replacing global Date
    Date.now = function(){ const v = origDateNow(); return Math.floor((v + skew) / stepMs) * stepMs; };
  } catch {}

  // Never expose the host timezone or default Intl locale.
  try {
    const offsetSeconds = PAGE_PERSONA.offsetSeconds ?? TIMEZONE_OFFSETS_SECONDS[PAGE_PERSONA.tz] ?? 0;
    const syntheticOffsetMinutes = -(offsetSeconds / 60);
    const datePrototype = Date.prototype;
    const originalToLocaleString = datePrototype.toLocaleString;
    const originalToLocaleDateString = datePrototype.toLocaleDateString;
    const originalToLocaleTimeString = datePrototype.toLocaleTimeString;
    Object.defineProperty(datePrototype, 'getTimezoneOffset', { configurable: true, value(){ return syntheticOffsetMinutes; } });
    Object.defineProperty(datePrototype, 'toLocaleString', { configurable: true, value(_locales, options){ return originalToLocaleString.call(this, PAGE_PERSONA.locale, { ...(options || {}), timeZone: PAGE_PERSONA.tz }); } });
    Object.defineProperty(datePrototype, 'toLocaleDateString', { configurable: true, value(_locales, options){ return originalToLocaleDateString.call(this, PAGE_PERSONA.locale, { ...(options || {}), timeZone: PAGE_PERSONA.tz }); } });
    Object.defineProperty(datePrototype, 'toLocaleTimeString', { configurable: true, value(_locales, options){ return originalToLocaleTimeString.call(this, PAGE_PERSONA.locale, { ...(options || {}), timeZone: PAGE_PERSONA.tz }); } });
  } catch {}
  try {
    const installIntlProfile = (name, forceTimezone) => {
      const Original = Intl[name];
      if (typeof Original !== 'function') return;
      const Wrapped = function(_locales, options){
        const nextOptions = forceTimezone ? { ...(options || {}), timeZone: PAGE_PERSONA.tz } : options;
        return new Original(PAGE_PERSONA.locale, nextOptions);
      };
      Wrapped.prototype = Original.prototype;
      Object.setPrototypeOf(Wrapped, Original);
      if (typeof Original.supportedLocalesOf === 'function') Wrapped.supportedLocalesOf = Original.supportedLocalesOf.bind(Original);
      Object.defineProperty(Intl, name, { configurable: true, writable: true, value: Wrapped });
    };
    installIntlProfile('DateTimeFormat', true);
    ['NumberFormat','Collator','PluralRules','RelativeTimeFormat','ListFormat','DisplayNames','Segmenter'].forEach(name => installIntlProfile(name, false));
  } catch {}

  // Navigator clamping
  try {
    if (CFG.modules?.navigatorClamp !== false) {
      const navigatorProfile = {
        hardwareConcurrency: undefined,
        deviceMemory: undefined,
        platform: PAGE_PERSONA.platform,
        language: PAGE_PERSONA.locale,
        languages: [PAGE_PERSONA.locale,'en'],
        userAgent: PAGE_PERSONA.ua,
        appName: 'Netscape',
        appVersion: PAGE_PERSONA.ua.replace(/^Mozilla\//, ''),
        vendor: 'Google Inc.',
        maxTouchPoints: undefined
      };
      for (const [k,v] of Object.entries(navigatorProfile)) {
        if (k in navigator) {
          try { Object.defineProperty(navigator, k, { configurable: true, get(){ return v; } }); } catch {}
        }
      }
      // Chromium exposes User-Agent Client Hints. Removing them from a
      // Chromium engine is itself a distinguishing signal, so present a
      // consistent low-entropy brand set that agrees with the UA string.
      try {
        if ('userAgentData' in navigator && navigator.userAgentData) {
          const brands = [
            { brand: 'Chromium',            version: BLEND_CHROME_MAJOR },
            { brand: 'Google Chrome',       version: BLEND_CHROME_MAJOR },
            { brand: 'Not?A_Brand',         version: '24' }
          ];
          const uad = {
            brands,
            mobile: false,
            platform: PAGE_PERSONA.uaPlatform || 'Windows',
            getHighEntropyValues(hints){
              const out = { brands, mobile:false, platform: PAGE_PERSONA.uaPlatform || 'Windows' };
              for (const h of (hints||[])) {
                if (h === 'architecture')     out.architecture = 'x86';
                else if (h === 'bitness')     out.bitness = '64';
                else if (h === 'model')       out.model = '';
                else if (h === 'platformVersion') out.platformVersion = '10.0.0';
                else if (h === 'uaFullVersion')   out.uaFullVersion = BLEND_CHROME_MAJOR + '.0.0.0';
                else if (h === 'fullVersionList') out.fullVersionList = brands;
                else if (h === 'wow64')       out.wow64 = false;
              }
              return Promise.resolve(out);
            },
            toJSON(){ return { brands, mobile:false, platform: PAGE_PERSONA.uaPlatform || 'Windows' }; }
          };
          Object.defineProperty(navigator, 'userAgentData', {
            configurable: true,
            get(){ return uad; }
          });
        }
      } catch {}
    }
  } catch {}
  // Client Hints often server-driven; cannot reliably block here in page.
  // Referrer neutralization
  try {
    if (MODE === 'strict') {
      const refGetter = () => '';
      Object.defineProperty(document, 'referrer', { configurable: true, get: refGetter });
    } else {
      const r = document.referrer;
      const originOnly = (() => { try { return r ? new URL(r).origin : ''; } catch { return ''; } })();
      Object.defineProperty(document, 'referrer', { configurable: true, get(){ return originOnly; } });
    }
  } catch {}

  function extractContentType(headers){
    try {
      if (!headers) return '';
      if (typeof headers.get === 'function') return headers.get('content-type') || headers.get('Content-Type') || '';
      if (Array.isArray(headers)){
        const h = headers.find(x=>/^content-type$/i.test(x[0]));
        return h ? h[1] : '';
      }
      if (headers && typeof headers === 'object'){
        for (const k of Object.keys(headers)) if (/^content-type$/i.test(k)) return headers[k];
      }
    } catch {}
    return '';
  }

  // Notify isolated world (content.js) about poisoned sends
  function postPoison(ev){
    try {
      const detail = {
        url: ev.url || '',
        method: ev.method || 'beacon',
        initiator: location.href,
        action: ev.action || '',
        ruleId: ev.ruleId || '',
        beforePreview: (ev.beforePreview || '').toString().slice(0, 16384),
        afterPreview: (ev.afterPreview || '').toString().slice(0, 16384)
      };
      window.dispatchEvent(new CustomEvent('__POISE_POISONED', { detail }));
    } catch {}
  }

  // Canvas noise
  try {
    if (CFG.modules?.canvasNoise !== false) {
      const amp = amplitudeFor('canvas');
      const ctx2dProto = window.CanvasRenderingContext2D && CanvasRenderingContext2D.prototype;
      const canvasProto = HTMLCanvasElement && HTMLCanvasElement.prototype;
      const offscreenCanvasProto = window.OffscreenCanvas && OffscreenCanvas.prototype;
      function installFrequentReadbackContext(proto){
        if (!proto || typeof proto.getContext !== 'function') return;
        const originalGetContext = proto.getContext;
        proto.getContext = function(type, attributes){
          const normalizedType = String(type || '').toLowerCase();
          if (normalizedType === '2d') {
            const supplied = attributes && typeof attributes === 'object' ? attributes : {};
            return originalGetContext.call(this, type, { ...supplied, willReadFrequently: true });
          }
          return originalGetContext.apply(this, arguments);
        };
      }
      installFrequentReadbackContext(canvasProto);
      installFrequentReadbackContext(offscreenCanvasProto);
      function noisifyImageData(img){
        const d = img.data; for (let i=0;i<d.length;i+=4){
          const n = (randSigned()*amp*255)|0; d[i]=(d[i]+n)&255; d[i+1]=(d[i+1]+n)&255; d[i+2]=(d[i+2]+n)&255;
        } return img;
      }
      if (ctx2dProto && ctx2dProto.getImageData){
        const orig = ctx2dProto.getImageData;
        ctx2dProto.getImageData = function(...args){
          const img = orig.apply(this, args);
          try { return noisifyImageData(img); } catch { return img; }
        };
      }
      function wrapToDataURL(proto){
        if (!proto || !proto.toDataURL) return;
        const orig = proto.toDataURL;
        proto.toDataURL = function(...args){
          try {
            const ctx = this.getContext && this.getContext('2d');
            if (ctx && ctx.getImageData){ const img = ctx.getImageData(0,0,this.width,this.height); ctx.putImageData(noisifyImageData(img),0,0); }
          } catch {}
          return orig.apply(this, args);
        };
      }
      wrapToDataURL(canvasProto);
      if (window.OffscreenCanvas) wrapToDataURL(OffscreenCanvas.prototype);
    }
  } catch {}

  // WebGL noise / vendor clamp
  try {
    if (CFG.modules?.webglNoise !== false) {
      const amp = amplitudeFor('webgl');
      function patchGL(gl){
        if (!gl) return;
        const getParameter = gl.getParameter.bind(gl);
        gl.getParameter = function(p){
          try {
            // Report the most common GPU string in the target cohort, not a
            // legacy or exotic one. "Microsoft Corporation / IE11 Direct3D 11"
            // was used previously; it is near-extinct in current populations
            // and contradicts a Blink UA, which distinguishes rather than
            // blends. Review these strings alongside BLEND_CHROME_MAJOR.
            if (p === 37446 /* UNMASKED_VENDOR_WEBGL */) return 'Google Inc. (Intel)';
            if (p === 37447 /* UNMASKED_RENDERER_WEBGL */) return 'ANGLE (Intel, Intel(R) UHD Graphics (0x00009A60) Direct3D11 vs_5_0 ps_5_0, D3D11)';
          } catch {}
          return getParameter(p);
        };
        const readPixels = gl.readPixels?.bind(gl);
        if (readPixels) {
          gl.readPixels = function(x,y,w,h,format,type,pixels){
            const rv = readPixels(x,y,w,h,format,type,pixels);
            try { if (pixels && pixels.length){ for (let i=0;i<pixels.length;i++){ const n=(randSigned()*amp*255)|0; pixels[i]=(pixels[i]+n)&255; } } } catch {}
            return rv;
          };
        }
      }
      const getCtx = HTMLCanvasElement.prototype.getContext;
      HTMLCanvasElement.prototype.getContext = function(type, attrs){
        const ctx = getCtx.call(this, type, attrs);
        if (type && (''+type).toLowerCase().includes('webgl')) patchGL(ctx);
        return ctx;
      };
    }
  } catch {}

  // Audio noise
  try {
    if (CFG.modules?.audioNoise !== false) {
      const amp = amplitudeFor('audio');
      const ab = window.AudioBuffer && AudioBuffer.prototype;
      if (ab && ab.getChannelData){
        const orig = ab.getChannelData;
        ab.getChannelData = function(ch){
          const arr = orig.call(this, ch);
          try { for (let i=0;i<arr.length;i++){ arr[i] += randSigned()*amp; } } catch {}
          return arr;
        };
      }
      const an = window.AnalyserNode && AnalyserNode.prototype;
      function wrapArrayMethod(name){
        if (!an || !an[name]) return;
        const orig = an[name];
        an[name] = function(array){ const rv = orig.call(this, array); try { for (let i=0;i<array.length;i++){ array[i] = Math.max(0, Math.min(255, array[i] + (randSigned()*amp*255))); } } catch {} return rv; };
      }
      wrapArrayMethod('getByteTimeDomainData');
      wrapArrayMethod('getByteFrequencyData');
    }
  } catch {}

  // Storage hygiene for common tracker keys
  try {
    if (CFG.modules?.storageHygiene !== false) {
      const TRACK_KEYS = [/^_ga/, /^_gid/, /^ajs_/, /^amplitude_/, /^optimizely/, /^fbp$/, /^fbc$/];
      function wrapStorage(obj){
        if (!obj) return;
        const origSet = obj.setItem?.bind(obj);
        const origGet = obj.getItem?.bind(obj);
        const origKey = obj.key?.bind(obj);
        const origRemove = obj.removeItem?.bind(obj);
        obj.setItem = function(k,v){ if (TRACK_KEYS.some(re=>re.test(k))) { return; } return origSet(k,v); };
        obj.getItem = function(k){ if (TRACK_KEYS.some(re=>re.test(k))) { return null; } return origGet(k); };
        obj.removeItem = function(k){ if (TRACK_KEYS.some(re=>re.test(k))) { return; } return origRemove(k); };
        obj.key = function(i){ return origKey(i); };
      }
      wrapStorage(window.localStorage);
      wrapStorage(window.sessionStorage);
    }
  } catch {}

})();
