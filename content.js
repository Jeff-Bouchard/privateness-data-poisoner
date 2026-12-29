// Isolated world, every frame. Settings, matching, rewriting and the log stay on this side.
// page.js, in the page's world, is told only what to do with the one request it asks about.
(() => {
  // ---- What this page shows. Chosen before any page code runs, so it cannot depend on settings.
  // It follows the top site: every frame on a page agrees, and everyone using PrivateNESS there
  // shares it, so it does not single out one person.
  const topHost = (() => {
    // A blank window that a page opened belongs to that page.
    try { const a = location.ancestorOrigins; return new URL(a.length ? a[a.length - 1] : location.hostname || self.origin === 'null' ? location.href : self.origin).hostname; }
    catch { return location.hostname; }
  })();
  // Utility: fast PRF from hex key + string -> [0,1)
  function xmur3(str){let h=1779033703^str.length;for(let i=0;i<str.length;i++){h=Math.imul(h^str.charCodeAt(i),3432918353);h=h<<13|h>>>19;}return function(){h=Math.imul(h^h>>>16,2246822507);h=Math.imul(h^h>>>13,3266489909);return (h^h>>>16)>>>0;}};
  function mulberry32(a){return function(){let t=a+=0x6D2B79F5;t=Math.imul(t^t>>>15,t|1);t^=t+Math.imul(t^t>>>7,t|61);return ((t^t>>>14)>>>0)/4294967296;}}
  const rand = mulberry32(xmur3(location.hostname)());
  // Synthetic replacement values are keyed by this installation, the site and the collector.
  function seededRandForHost(host) {
    return mulberry32(xmur3(policy.seed + '::' + getBaseDomain(location.hostname) + '::' + String(host || ''))());
  }
  // The browser's own name and version, shown on Windows. The service worker writes the same into
  // the headers of wired requests. Language is the same for everyone: en-US.
  const IDENTITY = (() => {
    const major = (/Chrome\/(\d+)/.exec(navigator.userAgent) || [])[1] || '';
    return {
      major, languages: 'brave' in navigator ? ['en-US'] : ['en-US', 'en'],
      userAgent: `Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${major}.0.0.0 Safari/537.36`
    };
  })();
  const COHORT_LOCALE = 'en-US';
  // Geography archetypes are restricted to the positive country allowlist.
  const PERSONA_ARCHETYPES = [
    { locale:COHORT_LOCALE, tz:'America/Phoenix', region:'phx', country:{code:'US',name:'United States',city:'Phoenix'} },
    { locale:COHORT_LOCALE, tz:'Australia/Brisbane', region:'bne', country:{code:'AU',name:'Australia',city:'Brisbane'} },
    { locale:COHORT_LOCALE, tz:'America/Regina', region:'yqr', country:{code:'CA',name:'Canada',city:'Regina'} },
    { locale:COHORT_LOCALE, tz:'Asia/Tokyo', region:'nrt', country:{code:'JP',name:'Japan',city:'Tokyo'} },
    { locale:COHORT_LOCALE, tz:'Asia/Singapore', region:'sin', country:{code:'SG',name:'Singapore',city:'Singapore'} }
  ];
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
    return {
      ...arch,
      platform: 'Win32',
      uaPlatform: 'Windows',
      ua: IDENTITY.userAgent,
      browser: 'Chrome',
      browserVersion: IDENTITY.major + '.0.0.0',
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
      // One ordinary Windows PC, the same for everyone. Brave always reports these, so a missing
      // or odd value would stand out.
      colorDepth: 24,
      hardwareConcurrency: 8,
      deviceMemory: 8,
      touchPoints: 0
    };
    return withDistinctScreen({ ...persona, ...arch, ...fingerprint }, originalPayload, r);
  }
  const SCREENS = [[1366,768],[1440,900],[1536,864],[1600,900],[1920,1080],[1920,1200],[2560,1440],[3440,1440],[3840,2160]];
  const PAGE = (() => {
    const pick = mulberry32(xmur3('page::' + getBaseDomain(topHost))());
    const zones = PERSONA_ARCHETYPES.filter(a => a.tz !== HOST_FINGERPRINT.timezone && TIMEZONE_OFFSETS_SECONDS[a.tz] !== HOST_FINGERPRINT.offsetSeconds);
    const zone = zones[Math.floor(pick() * zones.length)];
    // Never the real size, and never smaller than the window, which a page can measure anyway.
    const fits = SCREENS.filter(([w, h]) => w >= outerWidth && h >= outerHeight && !(w === screen.width && h === screen.height));
    const [width, height] = fits[Math.floor(pick() * fits.length)] || [5120, 2880];
    return {
      tz: zone.tz, offsetSeconds: TIMEZONE_OFFSETS_SECONDS[zone.tz], locale: COHORT_LOCALE, languages: IDENTITY.languages,
      ua: IDENTITY.userAgent, brave: 'brave' in navigator, screen: { width, height },
      pixelRatio: distinctNumber([1, 1.25, 1.5, 2], new Set(), HOST_FINGERPRINT.pixelRatio, pick)
    };
  })();

  // ---- Pair with page.js before the document has any content. A later greeting is not ours.
  let channel = '';
  // page.js prepares the first, empty window of each frame, and the browser goes on using that window
  // for the frame's page. By then the page around it may have changed it, so nobody is greeted there:
  // it stays with whoever prepared it. The note is kept in this extension's world, where no page can see or set it.
  const LENT = Symbol.for('privateness.lent');
  const about = (name, view, detail = 0) => window.dispatchEvent(new UIEvent(channel + name, { view, detail }));
  const host = Object.hasOwn(window, LENT) ? window[LENT] : null;
  let led = false; // the page that came into this window brings its own rules
  // This page makes room for another one in the same window. Someone who stays prepares that window: the page
  // around it if possible, otherwise a pop-up, the page that opened this one, or a frame beside it.
  const STAY = Symbol.for('privateness.stay'), stay = window[STAY] = new Set();
  try { if (opener && window === top) opener[STAY]?.add(window); } catch {}
  window.addEventListener('pagehide', () => {
    const ask = view => { try { if (view !== window && view[LENT]) { view[LENT].leaving(window); return true; } } catch {} return false; };
    const all = view => { if (ask(view)) return true; try { for (let i = 0; i < view.length; i++) if (all(view[i])) return true; } catch {} return false; };
    for (let up = window; up !== up.parent;) if (ask(up = up.parent)) return;
    for (const view of stay) if (ask(view)) return;
    if (window !== top && all(top)) return;
    try { if (top.opener) all(top.opener.top); } catch {}
  }, true);
  const emit = (name, value) => window.dispatchEvent(new CustomEvent(name, { detail: JSON.stringify(value) }));
  const early = new MutationObserver(() => {});
  early.observe(document, { childList: true, subtree: true });
  const pair = event => {
    window.removeEventListener('pn-pair', pair);
    const untouched = early.takeRecords().length === 0 && !document.querySelector('script');
    early.disconnect();
    if (!untouched) return;
    try { channel = JSON.parse(event.detail); } catch { return; }
    window.addEventListener(channel + 'q', question => {
      // When something goes wrong here, the data does not leave as it was.
      let reply = null, asked = null;
      try { asked = JSON.parse(question.detail); reply = respond(asked); } catch { reply = asked?.q === 'check' ? 'suppress' : { failed: true }; }
      emit(channel + 'a', reply);
    });
    const leaving = view => about('b', view);
    window.addEventListener(channel + 'f', ({ view }) => {
      view[LENT] = { arrived: () => about('n', view), follow: next => about('t', view, next.enabled ? 0 : 1), leaving };
    });
    window[LENT] = { arrived: () => about('n', window), follow: next => { led = true; policy = next; tell(); }, leaving };
    emit(channel + 'a', PAGE);
    tell();
  };
  if (host) host.arrived(); else window.addEventListener('pn-pair', pair);
  setTimeout(() => { window.removeEventListener('pn-pair', pair); early.disconnect(); }, 0);

  // ---- Policy, from the service worker
  let policy = null;
  let cleanLinks = false;
  let refreshing = false;
  let pending = false;
  function tell() {
    if (host && policy) host.follow(policy);
    if (channel && policy) emit(channel + 's', { on: policy.enabled, mode: policy.mode, modules: policy.modules });
  }
  function scriptsRun() {
    if (!/^https?:$/.test(location.protocol) || !/html/.test(document.contentType)) return false;
    // Where scripts are switched off, the browser reads what is inside <noscript> as elements.
    const probe = document.createElement('div');
    probe.innerHTML = '<noscript><i></i></noscript>';
    return !probe.querySelector('i');
  }
  async function refresh() {
    pending = true;
    if (refreshing) return;
    refreshing = true;
    try {
      while (pending) {
        pending = false;
        const reply = await chrome.runtime.sendMessage({ type: 'GET_PAGE_POLICY' });
        if (led) return;
        if (!reply?.ok) { cleanLinks = false; continue; }
        const begins = !policy;
        policy = reply.policy;
        // page.js runs before the first answer can be here. If it is missing now, the browser has lost it.
        if (begins && policy.enabled && !channel && !host && window === top && scriptsRun()) void chrome.runtime.sendMessage({ type: 'PAGE_SCRIPT_MISSING' }).catch(() => {});
        cleanLinks = policy.enabled && !policy.auditMode;
        tell();
        if (cleanLinks && window === window.top) {
          const cur = sanitizeUrl(location.href);
          if (cur.changed) history.replaceState(history.state, '', cur.url);
        }
      }
    } catch { cleanLinks = false; }
    finally { refreshing = false; }
    // Requests are waiting for the rules, so ask until they come.
    if (!policy && chrome.runtime?.id) setTimeout(refresh, 250);
  }
  chrome.runtime.onMessage.addListener(message => {
    if (message?.type === 'POLICY_CHANGED') void refresh();
  });
  window.addEventListener('pageshow', event => { if (event.persisted) void refresh(); });

  // ---- Which requests are ours to change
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
  function sameBase(hostA, hostB){
    return getBaseDomain(hostA) === getBaseDomain(hostB);
  }
  function isBlacklisted(url){
    try {
      const u = new URL(url, location.href);
      // Origin-level: match by base domain
      for (const entry of policy.blacklist){
        try { const e = new URL(entry, location.href); if (sameBase(u.hostname, e.hostname)) return true; } catch {}
      }
      const reqKey = normalizePathKey(u.toString());
      for (const entry of policy.blacklistPaths){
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

  function isWhitelisted(url){
    try {
      const u = new URL(url, location.href);
      // Origin-level: match by base domain
      for (const entry of policy.whitelist){
        try { const e = new URL(entry, location.href); if (sameBase(u.hostname, e.hostname)) return true; } catch {}
      }
      const reqKey = normalizePathKey(u.toString());
      for (const entry of policy.whitelistPaths){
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
      for (const binding of policy.benjiEndpoints) {
        if (!binding || binding.enabled === false || !binding.endpoint) continue;
        try {
          const endpoint = new URL(binding.endpoint);
          if (candidate.origin !== endpoint.origin) continue;
          const candidatePath = candidate.pathname || '/';
          const endpointPath = endpoint.pathname || '/';
          if (candidatePath === endpointPath) {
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
      if (policy.denyHosts.includes(u.host)) return true;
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
  function decide({ url, kind, hasBody }) {
    if (!policy) return hasBody ? 'wait' : 'pass';
    if (!policy.enabled || isCompatibilityBypassUrl(url)) return 'pass';
    // An exact rule the user armed goes before ordinary detection.
    const binding = benjiBindingForUrl(url);
    if (!binding && !isMatch(url)) return 'pass';
    if (policy.auditMode) {
      record({ url, method: kind, action: binding ? 'benji_audit' : 'audit' });
      return 'audit';
    }
    if (binding || policy.mode === 'strict' || kind === 'ws') return 'poison';
    record({ url, method: kind, action: 'suppress' });
    return 'suppress';
  }
  function respond(question) {
    if (question.q === 'check') return decide(question);
    if (question.q !== 'rewrite' || !policy?.enabled) return null;
    const binding = benjiBindingForUrl(question.url);
    if (!binding && !isMatch(question.url)) return null;
    const url = question.kind === 'xhr' || question.kind === 'ws' ? question.url : applySchemas(question.url);
    let before = question.text ?? '', after = before, pairs;
    if (question.pairs) {
      pairs = rewritePairs(question.pairs, hostOf(url), binding?.poisoning);
      before = JSON.stringify(question.pairs.filter(pair => pair[1] !== null));
      after = JSON.stringify(pairs.filter(pair => pair[1] !== null));
    } else if (before) after = rewriteText(before, question.type, hostOf(url), binding?.poisoning);
    const changed = before !== after;
    const altered = changed || url !== question.url;
    record({
      url, method: question.kind === 'fetch' ? question.method : question.kind,
      action: altered ? (binding ? 'benji_modify' : 'modify') : 'unchanged',
      beforePreview: changed ? before.slice(0, 16384) : '', afterPreview: changed ? after.slice(0, 16384) : ''
    });
    return { changed, url, text: pairs ? undefined : after, pairs };
  }
  function record(event) {
    if (!policy.loggingEnabled) return;
    try { chrome.runtime.sendMessage({ type: 'POISONED_EVENT', event }).catch(() => {}); }
    catch { /* The extension was reloaded. */ }
  }

  // ---- Replacement values
  function normalizeRegionParams(u){ try { const p=u.searchParams; ['gl','gr','geo','market','country','region'].forEach(k=>p.has(k)&&p.delete(k)); if (p.has('hl')) p.set('hl','en'); if (p.has('language')) p.set('language','en-US'); if (p.has('timezone')) p.set('timezone','UTC'); } catch {} return u; }
  function hostOf(urlStr){ try { return new URL(urlStr, location.href).hostname; } catch { return ''; } }
  function pathOf(urlStr){ try { return new URL(urlStr, location.href).pathname; } catch { return ''; } }
  function isFacebookHost(h){ return /(^|\.)facebook\.com$|(^|\.)fbcdn\.net$|(^|\.)instagram\.com$/.test(h||''); }
  function isFBPixelPath(p){ return /\/tr\//.test(p||'') || /\/pixel\//.test(p||'') || /\/events/.test(p||''); }
  function mutateFB(urlStr){
    try {
      const u = new URL(urlStr, location.href); normalizeRegionParams(u);
      const r = seededRandForHost(u.hostname); const persona = withDistinctFingerprint(buildPersona(r), urlStr, r); const p = u.searchParams;
      const anonID = `fbp.${Math.floor(1000000000000 + r()*8999999999999)}`;
      p.set('dl', syntheticPrivateUrl(r)); p.set('dr',''); p.set('ua', persona.ua);
      p.set('fbp', anonID); p.set('fbc',''); if (!p.has('ev')) { p.set('it','0'); p.set('ev','PageView'); }
      return u.toString();
    } catch { return urlStr; }
  }
  function isTikTokHost(h){ return /(^|\.)tiktok\.com$|(^|\.)ttwstatic\.com$/.test(h||''); }
  function isTikTokPixelPath(p){ return /\/i18n\/pixel\//.test(p||'') || /\/api\/track\//.test(p||''); }
  function mutateTikTok(urlStr){
    try {
      const u = new URL(urlStr, location.href); normalizeRegionParams(u);
      const r = seededRandForHost(u.hostname); const persona = withDistinctFingerprint(buildPersona(r), urlStr, r); const p = u.searchParams;
      p.set('referer', syntheticPrivateUrl(r)); p.set('user_agent', persona.ua); p.set('timezone', persona.tz);
      p.set('country', persona.country.code);
      p.set('screen_width', String(persona.screen.width)); p.set('screen_height', String(persona.screen.height)); p.set('language', persona.locale);
      return u.toString();
    } catch { return urlStr; }
  }
  function isGenericAnalyticsHost(h){ return /google-analytics\.com$|mixpanel\.com$|segment\.io$|hotjar\.com$|fullstory\.com$/.test(h||''); }
  function mutateGeneric(urlStr){
    try {
      const u = new URL(urlStr, location.href); normalizeRegionParams(u);
      const r = seededRandForHost(u.hostname); const persona = withDistinctFingerprint(buildPersona(r), urlStr, r); const p = u.searchParams;
      if (p.has('dl')) p.set('dl', syntheticPrivateUrl(r)); if (p.has('dr')) p.set('dr',''); if (p.has('ul')) p.set('ul', persona.locale);
      if (p.has('country')) p.set('country', persona.country.code);
      if (p.has('sr')) p.set('sr', `${persona.screen.width}x${persona.screen.height}`);
      return u.toString();
    } catch { return urlStr; }
  }
  const SCHEMAS = [
    { name: 'facebook_pixel', test: (u)=>{ const h=hostOf(u), p=pathOf(u); return isFacebookHost(h) && isFBPixelPath(p); }, mutate: mutateFB },
    { name: 'tiktok_pixel', test: (u)=>{ const h=hostOf(u), p=pathOf(u); return isTikTokHost(h) && isTikTokPixelPath(p); }, mutate: mutateTikTok },
    { name: 'generic_analytics', test: (u)=>{ const h=hostOf(u); return isGenericAnalyticsHost(h); }, mutate: mutateGeneric }
  ];
  function applySchemas(urlStr){
    try {
      for (const s of SCHEMAS) if (s.test(urlStr)) return s.mutate(urlStr);
    } catch {}
    return urlStr;
  }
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
    const pool = (Array.isArray(customNames) && customNames.length) ? customNames : (policy.defunctNames.length ? policy.defunctNames : DEFUNCT_BASE);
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
    if (policy.browserIdentity && /(^|_)(browser_languages|languages)(_|$)/.test(K)) return IDENTITY.languages.join(',');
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
    if (Array.isArray(value) && normalizedPoisoningPolicy(poisoning).browserIdentity && /(^|_)(browser_languages|languages)(_|$)/.test(normalizedKey)) return [...IDENTITY.languages];
    if (Array.isArray(value)) return value.map(item => sanitizeTelemetry(item, r, profile, key, poisoning));
    if (value && typeof value === 'object') {
      const out = {};
      for (const [childKey, childValue] of Object.entries(value)) out[childKey] = sanitizeTelemetry(childValue, r, profile, childKey, poisoning);
      return out;
    }
    return mutateKeyValue(key, value, r, profile, poisoning);
  }
  function rewritePairs(pairs, host, poisoning) {
    const r = seededRandForHost(host);
    const persona = withDistinctFingerprint(buildPersona(r), Object.fromEntries(pairs.filter(pair => pair[1] !== null)), r);
    return pairs.map(([key, value]) => [key, value === null ? null : String(mutateKeyValue(key, value, r, persona, poisoning))]);
  }
  // Change only what can be read as a form, JSON, or one JSON object per line. Anything else is
  // sent exactly as the page wrote it.
  function rewriteText(text, type, host, poisoning) {
    try {
      if (/application\/x-www-form-urlencoded/i.test(type) || (!/json/i.test(type) && /^[\w.\[\]%-]+=/.test(text))) {
        const pairs = [...new URLSearchParams(text)];
        const next = rewritePairs(pairs, host, poisoning);
        return next.some((pair, i) => pair[1] !== pairs[i][1]) ? new URLSearchParams(next).toString() : text;
      }
      const change = part => {
        const value = JSON.parse(part);
        if (!value || typeof value !== 'object') return part;
        const r = seededRandForHost(host);
        const next = JSON.stringify(sanitizeTelemetry(value, r, withDistinctFingerprint(buildPersona(r), value, r), '', poisoning));
        return next === JSON.stringify(value) ? part : next;
      };
      try { return change(text); }
      catch {
        const lines = text.split('\n');
        if (lines.length < 2) return text;
        return lines.map(line => (line.trim() ? change(line) : line)).join('\n');
      }
    } catch { return text; }
  }

  // ---- Links
  // Utility: remove known tracking params from a URL
  const PARAMS = new Set([
    'utm_source','utm_medium','utm_campaign','utm_term','utm_content','utm_name','utm_id','utm_reader','utm_brand',
    'fbclid','gclid','dclid','msclkid','wbraid','gbraid','yclid','ttclid','twclid',
    'vero_conv','vero_id','mc_eid','mc_cid','icid','scid','s_cid','_hsenc','_hsmi',
    'spm','aff_id','affid','affiliate','sb_referer',
    'pk_campaign','pk_kwd','oly_anon_id','oly_enc_id','li_fat_id'
  ]);

  function sanitizeUrl(u) {
    try {
      const url = new URL(u, location.href);
      if (!['http:', 'https:'].includes(url.protocol)) return { url:u, changed:false };
      let changed = false;
      for (const k of Array.from(url.searchParams.keys())) {
        if (PARAMS.has(k) || k.startsWith('utm_')) {
          url.searchParams.delete(k);
          changed = true;
        }
      }
      return { url: url.toString(), changed };
    } catch {
      return { url: u, changed: false };
    }
  }

  function cleanLink(link) {
    if (!cleanLinks || !link?.hasAttribute('href')) return;
    const { url, changed } = sanitizeUrl(link.getAttribute('href'));
    if (changed) link.setAttribute('href', url);
  }
  function onClick(event) { cleanLink(event.target?.closest?.('a[href]')); }
  document.addEventListener('mousedown', onClick, true);
  document.addEventListener('click', onClick, true);
  const added = new Set();
  let frame = 0;
  new MutationObserver(records => {
    if (!cleanLinks) return;
    for (const record of records) {
      for (const node of record.addedNodes) if (node.nodeType === 1) added.add(node);
    }
    if (!frame && added.size) frame = requestAnimationFrame(() => {
      frame = 0;
      for (const node of added) {
        if (!node.isConnected || !cleanLinks) continue;
        if (node.tagName === 'A') cleanLink(node);
        node.querySelectorAll('a[href]').forEach(cleanLink);
      }
      added.clear();
    });
  }).observe(document, { subtree:true, childList:true });
  // After a restart of the browser page.js ran before us and is waiting to be called.
  if (!channel && !host) window.dispatchEvent(new CustomEvent('pn-here'));
  void refresh();
})();
