const assert = require('node:assert/strict');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const fs = require('node:fs');
const { chromium } = require('playwright');

const extensionPath = path.resolve(__dirname, '..');
const chromePath = process.env.PRIVATENESS_BROWSER_PATH || 'C:\\Program Files\\BraveSoftware\\Brave-Browser\\Application\\brave.exe';
const profilePath = fs.mkdtempSync(path.join(os.tmpdir(), 'privateness-custom-benji-verification-'));
let resolveRequest;
const receivedRequest = new Promise(resolve => { resolveRequest = resolve; });

const server = http.createServer((request, response) => {
  if (request.url === '/') {
    response.writeHead(200, { 'content-type': 'text/html' });
    response.end('<!doctype html><meta charset="utf-8"><title>Custom Benji verification</title>');
    return;
  }
  if (request.url !== '/ordinary-sync') {
    response.writeHead(404);
    response.end();
    return;
  }
  const chunks = [];
  request.on('data', chunk => chunks.push(chunk));
  request.on('end', () => {
    resolveRequest({ body: Buffer.concat(chunks).toString('utf8'), headers: request.headers });
    response.writeHead(204);
    response.end();
  });
});

(async () => {
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const origin = `http://127.0.0.1:${server.address().port}`;
  const endpoint = `${origin}/ordinary-sync`;
  const context = await chromium.launchPersistentContext(profilePath, {
    executablePath: chromePath,
    headless: true,
    args: [`--disable-extensions-except=${extensionPath}`, `--load-extension=${extensionPath}`]
  });
  try {
    let workers = context.serviceWorkers();
    if (!workers.length) workers = [await context.waitForEvent('serviceworker')];
    const extensionId = new URL(workers[0].url()).host;
    const options = await context.newPage();
    await options.goto(`chrome-extension://${extensionId}/options.html`);
    await options.locator('#emercoinPasswordState').filter({ hasText:'password stored' }).waitFor({ state:'attached' });
    const configured = await options.evaluate(async endpointValue => {
      document.getElementById('benjiEndpointLabel').value = 'Custom policy verification';
      document.getElementById('benjiEndpointUrl').value = endpointValue;
      document.getElementById('benjiPoisonScreenGeometry').checked = false;
      document.getElementById('benjiPoisonBrowserIdentity').checked = false;
      document.getElementById('benjiPoisonDirectIdentifiers').checked = false;
      document.getElementById('benjiPoisonPrivateUrls').checked = true;
      document.getElementById('benjiPoisonGeography').checked = false;
      document.getElementById('benjiPoisonOrganizations').checked = true;
      document.getElementById('benjiPoisonReputation').checked = false;
      document.getElementById('benjiPoisonReplacementUrl').value = 'https://www.wikipedia.org/';
      document.getElementById('benjiPoisonOrganizationNames').value = 'Nortel';
      const binding = await wireBenjiEndpoint(endpointValue, 'Custom policy verification', readBenjiPoisoningControls());
      return binding;
    }, endpoint);
    assert.match(configured.wormObject, /<poisoning /);

    // The event checked below is recorded only while the user has logging on.
    await options.evaluate(() => chrome.runtime.sendMessage({ type: 'SET_CONFIG', config: { loggingEnabled: true } }));
    const page = await context.newPage();
    await page.goto(origin);
    await page.evaluate(async target => {
      for (let attempt = 0; attempt < 100 && navigator.userAgent.includes('HeadlessChrome'); attempt++) {
        await new Promise(resolve => setTimeout(resolve, 50));
      }
      await fetch(target, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          client_id: 'original-client',
          screen_resolution: '1920x1080',
          user_agent: 'Original browser identity',
          page: 'https://private.example/account',
          country_code: 'CA',
          company: 'Original company',
          trust_score: 10
        })
      });
    }, endpoint);
    const request = await Promise.race([
      receivedRequest,
      new Promise((_, reject) => setTimeout(() => reject(new Error('Timed out waiting for custom Benji request')), 15000))
    ]);
    const body = JSON.parse(request.body);
    assert.equal(body.client_id, 'original-client');
    assert.equal(body.screen_resolution, '1920x1080');
    assert.equal(body.user_agent, 'Original browser identity');
    assert.equal(body.page, 'https://www.wikipedia.org/');
    assert.equal(body.country_code, 'CA');
    assert.equal(body.company, 'Nortel');
    assert.equal(body.trust_score, 10);
    // Browser identity is off for this binding, so the browser's own header is left alone.
    assert.match(request.headers['user-agent'], /HeadlessChrome\//);
    await options.waitForFunction(async () => {
      const recent = await chrome.runtime.sendMessage({ type: 'GET_RECENT' });
      return (recent.logs || []).some(event => event.action === 'benji_modify' && event.comparisonId);
    });
    await options.evaluate(() => updateLogs());
    await options.locator('.benji-binding.delivered').waitFor();
    assert.equal(await options.locator('#benjiProvedCount').textContent(), '1');
    assert.match(await options.locator('.benji-delivered-title').textContent(), /Request changed/);
    assert.equal(await options.locator('.benji-proof-button').filter({ hasText: 'Compare before and after' }).count(), 1);
    assert.equal(await options.locator('#benjiToastTitle').textContent(), 'Request changed');
    await options.locator('.benji-proof-button').filter({ hasText: 'Compare before and after' }).click();
    await options.waitForFunction(() => document.getElementById('previewModal')?.getAttribute('aria-hidden') === 'false');
    assert.equal(await options.locator('#previewModal').getAttribute('aria-hidden'), 'false');
    assert.equal(await options.locator('#previewBefore').textContent(), JSON.stringify({
      client_id: 'original-client', screen_resolution: '1920x1080', user_agent: 'Original browser identity',
      page: 'https://private.example/account', country_code: 'CA', company: 'Original company', trust_score: 10
    }, null, 2));
    assert.equal(await options.locator('#previewAfter').textContent(), JSON.stringify(body, null, 2));
    await options.locator('#previewClose').click();
    await options.setViewportSize({ width: 1440, height: 1000 });
    await options.evaluate(() => window.scrollTo(0, document.querySelector('#fightBack').offsetTop - 8));
    const deliveredScreenshot = path.join(profilePath, 'screenshots', 'privateness-0.18.0-counterplay-delivered.png');
    await options.screenshot({ path: deliveredScreenshot });
    // Requests that arrive together must each leave their own proof in the log.
    await page.evaluate(target => Promise.all(Array.from({ length: 20 }, () => fetch(target, {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ company: 'Original company' })
    }))), endpoint);
    const deliveredCount = () => options.evaluate(async () => (await chrome.runtime.sendMessage({ type: 'GET_RECENT' })).logs.filter(event => event.action === 'benji_modify').length);
    for (let attempt = 0; attempt < 50 && await deliveredCount() < 21; attempt++) await options.waitForTimeout(100);
    assert.equal(await deliveredCount(), 21);
    console.log(JSON.stringify({ arbitraryUnblockedUrlWired: true, customPolicyApplied: true, counterplayDeliveredUxVerified: true, deliveredScreenshot, transmittedBody: body, requestUserAgentWasNotForcedToInternetExplorer: true }, null, 2));
  } finally {
    await context.close();
    await new Promise(resolve => server.close(resolve));
    fs.rmSync(profilePath, { recursive: true, force: true });
  }
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
