const assert = require('node:assert/strict');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const fs = require('node:fs');
const { chromium } = require('playwright');

const extensionPath = path.resolve(__dirname, '..');
const chromePath = process.env.PRIVATENESS_BROWSER_PATH || 'C:\\Program Files\\BraveSoftware\\Brave-Browser\\Application\\brave.exe';
const profilePath = fs.mkdtempSync(path.join(os.tmpdir(), 'privateness-browser-verification-'));
const hostTimezone = Intl.DateTimeFormat().resolvedOptions().timeZone;
const hostOffsetSeconds = -new Date().getTimezoneOffset() * 60;
function offsetForTimezone(timezone, timestamp) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-US', {
    timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23'
  }).formatToParts(new Date(timestamp)).filter(part => part.type !== 'literal').map(part => [part.type, part.value]));
  const representedAsUtc = Date.UTC(Number(parts.year), Number(parts.month) - 1, Number(parts.day), Number(parts.hour), Number(parts.minute), Number(parts.second));
  return Math.round((representedAsUtc - timestamp) / 1000);
}
const fixturePayload = {
  client_id: '1234567890.1234567890',
  page_views: [{
    page: 'https://example.org/private/project',
    title: 'Private project',
    context: {
      actor_id: '23242431',
      actor_login: 'private-owner',
      actor_hash: 'deadbeef',
      user_id: '23242431',
      user_login: 'private-owner',
      repository_id: '1042096520',
      repository_nwo: 'private-owner/private-project',
      repository_public: 'false',
      repository_is_fork: 'false',
      repository_network_root_id: '1042096520',
      repository_network_root_nwo: 'private-owner/private-project',
      referrer: 'https://example.org/private/project',
      request_id: '12345678-1234-1234-1234-123456789012',
      visitor_id: '12345678-1234-1234-1234-123456789012',
      region_edge: 'iad',
      region_render: 'iad',
      staff: 'false',
      react_app: 'private-application'
    }
  }],
  request_context: {
    referrer: 'https://example.org/private/project',
    user_agent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/151.0.0.0 Safari/537.36',
    screen_resolution: '1920x1056',
    browser_resolution: '2133x1027',
    browser_languages: 'en-US,en',
    pixel_ratio: 1,
    color_depth: 24,
    hardware_concurrency: 4,
    device_memory: 4,
    max_touch_points: 0,
    timestamp: 1786430666350,
    timezone: 'America/Toronto',
    tz_seconds: -14400,
    country_code: 'CA'
  }
};

let resolveReceived;
const received = new Promise(resolve => { resolveReceived = resolve; });
const receivedRequests = [];
const server = http.createServer((request, response) => {
  if (request.url === '/') {
    response.writeHead(200, { 'content-type': 'text/html' });
    response.end(`<!doctype html><meta charset="utf-8"><title>Privateness browser verification</title>
      <script>
      (async () => {
        for (let attempt = 0; attempt < 100 && navigator.userAgent.includes('HeadlessChrome'); attempt++) {
          await new Promise(resolve => setTimeout(resolve, 50));
        }
        const payload = ${JSON.stringify(fixturePayload)};
        await fetch('/fingerprint-verification', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(payload)
        });
      })();
      </script>`);
    return;
  }
  if (request.url === '/fingerprint-verification') {
    const chunks = [];
    request.on('data', chunk => chunks.push(chunk));
    request.on('end', () => {
      const captured = { headers: request.headers, body: Buffer.concat(chunks).toString('utf8') };
      receivedRequests.push(captured);
      resolveReceived(captured);
      response.writeHead(204).end();
    });
    return;
  }
  response.writeHead(404).end();
});

(async () => {
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const origin = `http://127.0.0.1:${server.address().port}`;
  const context = await chromium.launchPersistentContext(profilePath, {
    executablePath: chromePath,
    headless: true,
    args: ['--enable-unsafe-swiftshader', `--disable-extensions-except=${extensionPath}`, `--load-extension=${extensionPath}`]
  });
  try {
    let workers = context.serviceWorkers();
    if (!workers.length) workers = [await context.waitForEvent('serviceworker')];
    const extensionId = new URL(workers[0].url()).host;
    const options = await context.newPage();
    await options.goto(`chrome-extension://${extensionId}/options.html`);
    await options.evaluate(async endpoint => {
      const current = await chrome.runtime.sendMessage({ type: 'GET_CONFIG' });
      const config = current.config;
      config.loggingEnabled = true; // the before/after records checked below exist only with logging on
      config.benjiEndpoints = [{ id: 'browser-verification', label: 'Browser verification endpoint', endpoint, enabled: true }];
      const result = await chrome.runtime.sendMessage({ type: 'SET_CONFIG', config });
      if (!result?.ok || !result?.benjiDnr?.ok) throw new Error(JSON.stringify(result));
    }, `${origin}/fingerprint-verification`);

    const page = await context.newPage();
    await page.goto(origin);
    const request = await Promise.race([
      received,
      new Promise((_, reject) => setTimeout(() => reject(new Error('Timed out waiting for transformed request')), 15000))
    ]);
    const body = JSON.parse(request.body);
    const transformed = body.request_context;
    const isBrave = await page.evaluate(() => 'brave' in navigator);
    const languages = isBrave ? ['en-US'] : ['en-US', 'en'];
    const observed = new Set(['1920x1056', '2133x1027']);

    // The version must be the running browser's own, because its other requests already carry it.
    const major = context.browser() ? context.browser().version().split('.')[0] : await options.evaluate(() => /Chrome\/(\d+)/.exec(navigator.userAgent)[1]);
    assert.equal(transformed.user_agent, `Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${major}.0.0.0 Safari/537.36`);
    assert.equal(transformed.screen_resolution, transformed.browser_resolution);
    assert.equal(observed.has(transformed.screen_resolution), false);
    assert.notEqual(transformed.timestamp, 1786430666350);
    assert.notEqual(transformed.tz_seconds, -14400);
    assert.notEqual(transformed.tz_seconds, hostOffsetSeconds);
    assert.notEqual(transformed.timezone, 'America/Toronto');
    assert.notEqual(transformed.timezone, hostTimezone);
    assert.equal(transformed.tz_seconds, offsetForTimezone(transformed.timezone, transformed.timestamp));
    assert.equal(transformed.browser_languages, languages.join(','));
    assert.notEqual(transformed.pixel_ratio, 1);
    assert.equal(transformed.color_depth, 24);
    assert.equal(transformed.hardware_concurrency, 8);
    assert.equal(transformed.device_memory, 8);
    assert.equal(transformed.max_touch_points, 0);
    assert.deepEqual(Object.keys(body).sort(), Object.keys(fixturePayload).sort());
    assert.equal(Object.hasOwn(body, 'meta'), false);
    assert.doesNotMatch(request.body, /poise|cohort|attribution_resistance|suppressed_by/i);
    assert.equal(request.headers['user-agent'], transformed.user_agent);
    assert.match(request.headers['accept-language'], /^en-US,en;q=0\.\d$/);
    assert.equal(request.headers['sec-gpc'], isBrave ? '1' : undefined);
    assert.equal(request.headers['sec-ch-ua-platform'], '"Windows"');
    assert.equal(request.headers['sec-fetch-site'], 'same-origin');
    assert.equal(request.headers['sec-fetch-mode'], 'cors');

    const repository = body.page_views[0].context;
    assert.match(repository.actor_hash, /^[0-9a-f]{64}$/);
    assert.match(repository.repository_id, /^[0-9a-f-]{36}$/);
    assert.equal(repository.repository_id.startsWith('http'), false);
    assert.match(repository.repository_nwo, /^[a-z]+\d{3}\/[a-z]+-[a-z]+$/);
    assert.equal(repository.repository_public, 'true');
    assert.equal(repository.repository_is_fork, 'true');
    assert.equal(repository.repository_network_root_id.startsWith('http'), false);
    assert.match(repository.repository_network_root_nwo, /^[a-z]+\d{3}\/[a-z]+-[a-z]+$/);
    assert.notEqual(repository.region_edge, 'iad');
    assert.equal(repository.region_edge, repository.region_render);
    assert.equal(repository.staff, 'true');

    const browserSurface = await page.evaluate(async () => ({
      userAgent: navigator.userAgent,
      userAgentData: navigator.userAgentData.toJSON(),
      highEntropy: await navigator.userAgentData.getHighEntropyValues(['fullVersionList', 'uaFullVersion', 'platformVersion']),
      languages: [...navigator.languages],
      plugins: navigator.plugins.length,
      webgl: (() => {
        const gl = document.createElement('canvas').getContext('webgl');
        if (!gl) return null;
        const locked = gl.getParameter(37446);
        const info = gl.getExtension('WEBGL_debug_renderer_info');
        return { locked, vendor: gl.getParameter(info.UNMASKED_VENDOR_WEBGL), renderer: gl.getParameter(info.UNMASKED_RENDERER_WEBGL) };
      })(),
      connection: navigator.connection && { rtt: navigator.connection.rtt, downlink: navigator.connection.downlink, effectiveType: navigator.connection.effectiveType },
      width: screen.width,
      height: screen.height,
      pixelRatio: devicePixelRatio,
      colorDepth: screen.colorDepth,
      hardwareConcurrency: navigator.hardwareConcurrency,
      deviceMemory: navigator.deviceMemory,
      touchPoints: navigator.maxTouchPoints,
      timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      offsetSeconds: -new Date().getTimezoneOffset() * 60,
      locale: Intl.NumberFormat().resolvedOptions().locale
    }));
    assert.equal(browserSurface.userAgent, transformed.user_agent);
    assert.equal(browserSurface.userAgentData.platform, 'Windows');
    // Page and wired request must present the same brands, version and language.
    assert.equal(request.headers['sec-ch-ua'], browserSurface.userAgentData.brands.map(b => `"${b.brand}";v="${b.version}"`).join(', '));
    assert.ok(browserSurface.userAgentData.brands.some(b => b.brand === (isBrave ? 'Brave' : 'Chromium') && b.version === major));
    const chromeFull = browserSurface.highEntropy.fullVersionList.find(b => b.brand === 'Chromium').version;
    assert.match(chromeFull, new RegExp(`^${major}\\.\\d+\\.\\d+\\.\\d+$`));
    assert.equal(browserSurface.highEntropy.uaFullVersion, chromeFull);
    assert.deepEqual(browserSurface.languages, languages);
    assert.equal(browserSurface.locale, 'en-US');
    assert.ok(browserSurface.plugins >= 5);
    if (isBrave) assert.equal(browserSurface.connection, undefined);
    else assert.deepEqual(browserSurface.connection, { rtt: 50, downlink: 10, effectiveType: '4g' });
    assert.ok(browserSurface.webgl, 'WebGL must be available for this check');
    assert.equal(browserSurface.webgl.locked, null);
    assert.equal(browserSurface.webgl.vendor, 'Google Inc. (Intel)');
    assert.match(browserSurface.webgl.renderer, /^ANGLE \(Intel, Intel\(R\) UHD Graphics/);
    assert.notEqual(browserSurface.timezone, hostTimezone);
    assert.notEqual(browserSurface.offsetSeconds, hostOffsetSeconds);
    assert.notEqual(browserSurface.pixelRatio, 1);
    assert.equal(browserSurface.colorDepth, 24);
    assert.equal(browserSurface.hardwareConcurrency, 8);
    assert.equal(browserSurface.deviceMemory, 8);
    assert.equal(browserSurface.touchPoints, 0);

    const formBefore = 'blob=U29tZU9wYXF1ZVZhbHVl&screen_resolution=1920x1056&timezone=America%2FToronto';
    await page.evaluate(async body => {
      await fetch('/fingerprint-verification', {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body
      });
    }, formBefore);
    const formRequest = receivedRequests[1];
    assert.ok(formRequest);
    const beforeKeys = [...new URLSearchParams(formBefore).keys()].sort();
    const afterParams = new URLSearchParams(formRequest.body);
    assert.deepEqual([...afterParams.keys()].sort(), beforeKeys);
    assert.equal(afterParams.get('blob'), 'U29tZU9wYXF1ZVZhbHVl');
    assert.notEqual(afterParams.get('screen_resolution'), '1920x1056');
    assert.notEqual(afterParams.get('timezone'), 'America/Toronto');
    assert.doesNotMatch(formRequest.body, /poise|cohort|attribution_resistance|suppressed_by/i);

    const comparisons = await options.evaluate(async () => {
      for (let attempt = 0; attempt < 300; attempt++) {
        const recent = await chrome.runtime.sendMessage({ type: 'GET_RECENT' });
        const events = [...(recent.logs || [])].reverse().filter(item => item.comparisonId).slice(0, 2);
        if (events.length === 2) return Promise.all(events.map(event => chrome.runtime.sendMessage({ type: 'GET_COMPARISON', comparisonId: event.comparisonId })));
        await new Promise(resolve => setTimeout(resolve, 50));
      }
      throw new Error('Comparison records were not created');
    });
    comparisons.forEach(comparison => assert.equal(comparison.ok, true));
    const jsonComparison = comparisons.find(comparison => comparison.comparison.before.trim().startsWith('{'));
    const formComparison = comparisons.find(comparison => comparison.comparison.before.startsWith('blob='));
    assert.deepEqual(JSON.parse(jsonComparison.comparison.before), fixturePayload);
    assert.deepEqual(JSON.parse(jsonComparison.comparison.after), body);
    assert.equal(formComparison.comparison.before, formBefore);
    assert.equal(formComparison.comparison.after, formRequest.body);
    const endpointStorage = await options.evaluate(async () => {
      const recent = await chrome.runtime.sendMessage({ type: 'GET_RECENT' });
      const event = [...(recent.logs || [])].reverse().find(item => item.request?.endpointId);
      const session = await chrome.storage.session.get('ephemeral_endpoints');
      const persistentLogs = await chrome.storage.local.get(['recent_events', 'threat_logs']);
      return { endpointId: event.request.endpointId, session: session.ephemeral_endpoints || {}, persistentLogs };
    });
    assert.ok(Object.values(endpointStorage.session).includes(`${origin}/fingerprint-verification`));
    assert.doesNotMatch(JSON.stringify(endpointStorage.persistentLogs), new RegExp(origin.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));

    const cdp = await context.newCDPSession(options);
    const targets = await cdp.send('Target.getTargets');
    const workerTarget = targets.targetInfos.find(target => target.type === 'service_worker' && target.url.startsWith(`chrome-extension://${extensionId}/`));
    assert.ok(workerTarget);
    await cdp.send('Target.closeTarget', { targetId: workerTarget.targetId });
    await options.waitForTimeout(500);
    const resolvedAfterWorkerRestart = await options.evaluate(async endpointId => {
      for (let attempt = 0; attempt < 20; attempt++) {
        try {
          const response = await chrome.runtime.sendMessage({ type: 'RESOLVE_EPHEMERAL_ENDPOINT', endpointId });
          if (response?.ok) return response;
        } catch {}
        await new Promise(resolve => setTimeout(resolve, 100));
      }
      return { ok: false };
    }, endpointStorage.endpointId);
    assert.equal(resolvedAfterWorkerRestart.ok, true);
    assert.equal(resolvedAfterWorkerRestart.endpoint, `${origin}/fingerprint-verification`);
    const staleEventFiltered = await options.evaluate(async () => {
      const stored = await chrome.storage.local.get('recent_events');
      const stale = {
        ts: Date.now(), type: 'dnr', action: 'block', ruleId: 'stale-test',
        request: { endpointId: 'endpoint:expired-test', sourceId: 'source:expired-test', method: 'GET' }
      };
      await chrome.storage.local.set({ recent_events: [...(stored.recent_events || []), stale] });
      const response = await chrome.runtime.sendMessage({ type: 'GET_RECENT' });
      return {
        stalePresent: response.logs.some(event => event.request?.endpointId === 'endpoint:expired-test'),
        currentUrl: response.logs.find(event => event.request?.endpointId)?.request?.endpoint || ''
      };
    });
    assert.equal(staleEventFiltered.stalePresent, false);
    assert.equal(staleEventFiltered.currentUrl, `${origin}/fingerprint-verification`);
    console.log(JSON.stringify({ transformed, repository, requestUserAgent: request.headers['user-agent'], browserSurface, beforeAfterVerified: true, formSchemaPreserved: true, sessionUrlResolutionVerified: true, serviceWorkerRestartVerified: true, staleEventFiltered: true, persistentLogsExcludeRawUrl: true }, null, 2));
  } finally {
    await context.close();
    await new Promise(resolve => server.close(resolve));
    fs.rmSync(profilePath, { recursive: true, force: true });
  }
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
