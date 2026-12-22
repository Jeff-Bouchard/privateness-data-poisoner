const assert = require('node:assert/strict');
const os = require('node:os');
const path = require('node:path');
const fs = require('node:fs');
const { chromium } = require('playwright');

const extensionPath = path.resolve(__dirname, '..');
const chromePath = process.env.PRIVATENESS_BROWSER_PATH || 'C:\\Program Files\\BraveSoftware\\Brave-Browser\\Application\\brave.exe';
const profilePath = fs.mkdtempSync(path.join(os.tmpdir(), 'privateness-worm-verification-'));

(async () => {
  const context = await chromium.launchPersistentContext(profilePath, {
    executablePath: chromePath,
    headless: true,
    viewport: { width: 1440, height: 1000 },
    args: [`--disable-extensions-except=${extensionPath}`, `--load-extension=${extensionPath}`]
  });
  try {
    let workers = context.serviceWorkers();
    if (!workers.length) workers = [await context.waitForEvent('serviceworker')];
    const extensionId = new URL(workers[0].url()).host;
    const options = await context.newPage();
    await options.goto(`chrome-extension://${extensionId}/options.html`);
    const verification = await options.evaluate(async () => {
      const current = await chrome.runtime.sendMessage({ type: 'GET_CONFIG' });
      const saved = await chrome.runtime.sendMessage({
        type: 'SET_CONFIG',
        config: {
          emercoinNvs: {
            localRpcUrl: 'http://127.0.0.1:6662/',
            localRpcUser: '',
            publicFallbackUrl: 'https://emerapi.info/graphql',
            publicFallbackEnabled: true,
            wormRecordPrefix: 'worm:user:ness:'
          }
        }
      });
      const resolved = await chrome.runtime.sendMessage({ type: 'RESOLVE_WORM_NVS_RECORD', name: 'worm:user:ness:master01' });
      const listed = await chrome.runtime.sendMessage({ type: 'LIST_WORM_NVS_RECORDS', prefix: 'worm:user:ness:' });
      return {
        config: saved.config,
        resolved,
        listed: { ...listed, records: listed.records?.map(record => ({ name: record.name, expired: record.expired })) }
      };
    });
    assert.equal(verification.resolved.ok, true);
    assert.equal(verification.resolved.source, 'emerapi.info');
    assert.match(verification.resolved.record.value, /^<worm>/);
    assert.equal(verification.resolved.record.name, 'worm:user:ness:master01');
    assert.equal(verification.listed.ok, true);
    assert.equal(verification.listed.source, 'emerapi.info');
    assert.ok(verification.listed.records.some(record => record.name === 'worm:user:ness:master01'));
    assert.equal(Object.hasOwn(verification.config.emercoinNvs, 'localRpcPassword'), false);
    assert.equal(Object.hasOwn(verification.config, '__emercoin_rpc_password'), false);

    await options.locator('#advancedTools > summary').click();
    assert.equal(await options.locator('#wormNvsName').count(), 1);
    assert.equal(await options.locator('#wormRecordName').count(), 0);
    assert.equal(await options.locator('#wormRecordPrefix').count(), 0);
    await options.locator('#benjiEndpointLabel').fill('GitHub collector');
    await options.locator('#benjiEndpointUrl').fill('https://collector.github.com/github/collect');
    await options.locator('#counterplayTuning > summary').click();
    await options.locator('#benjiPoisonGeography').uncheck();
    await options.locator('#benjiPoisonReplacementUrl').fill('https://www.wikipedia.org/');
    await options.locator('#benjiPoisonOrganizationNames').fill('Nortel,BlackBerry');
    const template = await options.locator('#wormTemplate').inputValue();
    assert.match(template, /<worm version="1">/);
    assert.match(template, /<node type="benji-endpoint" name="GitHub collector" url="https:\/\/collector\.github\.com\/github\/collect"/);
    assert.match(template, /<poisoning .*geography="false"/);
    assert.match(template, /replacement-url="https:\/\/www\.wikipedia\.org\/"/);
    await options.locator('#benjiEndpointAdd').click();
    await options.locator('#benjiEndpointStatus').waitFor({ state: 'visible' });
    const wired = await options.evaluate(async () => {
      const config = (await chrome.runtime.sendMessage({ type: 'GET_CONFIG' })).config;
      const binding = config.benjiEndpoints.find(value => value.endpoint === 'https://collector.github.com/github/collect');
      return {
        binding,
        renderedUrl: document.querySelector('.benji-endpoint-url')?.textContent || '',
        template: document.getElementById('wormTemplate')?.value || '',
        parsed: parseWormEndpoints(document.getElementById('wormTemplate')?.value || '')
      };
    });
    assert.equal(wired.renderedUrl, 'https://collector.github.com/github/collect');
    assert.equal(await options.locator('.benji-endpoint-button').textContent(), 'Benji armed');
    assert.match(await options.locator('.benji-endpoint-state').textContent(), /Benji armed/);
    assert.match(await options.locator('.benji-endpoint-state').textContent(), /next matching request gets/i);
    assert.equal(wired.binding.poisoning.geography, false);
    assert.equal(wired.binding.poisoning.replacementUrl, 'https://www.wikipedia.org/');
    assert.deepEqual(wired.binding.poisoning.organizationNames, ['Nortel', 'BlackBerry']);
    assert.match(wired.binding.wormObject, /<poisoning /);
    assert.equal(wired.parsed[0].poisoning.geography, false);
    assert.equal(wired.parsed[0].poisoning.replacementUrl, 'https://www.wikipedia.org/');
    await options.locator('#benjiTermsHelp > summary').click();
    await options.locator('#wormWorkshop > summary').click();
    assert.match(await options.locator('#wormValidationStatus').textContent(), /Valid WORM Benji XML v1/);
    const screenshotPath = path.resolve(__dirname, '..', '..', '..', 'outputs', 'privateness-0.18.0-technical-workshop.png');
    await options.locator('#advancedTools').screenshot({ path: screenshotPath });
    await options.setViewportSize({ width: 390, height: 900 });
    const mobileOverflow = await options.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    assert.ok(mobileOverflow <= 1, `Mobile layout overflows by ${mobileOverflow}px`);
    const mobileScreenshotPath = path.resolve(__dirname, '..', '..', '..', 'outputs', 'privateness-0.18.0-technical-workshop-mobile.png');
    await options.locator('#advancedTools').screenshot({ path: mobileScreenshotPath });

    console.log(JSON.stringify({
      localAttempt: verification.resolved.localError,
      resolutionSource: verification.resolved.source,
      resolvedRecord: verification.resolved.record.name,
      listedRecords: verification.listed.records.length,
      templateVerified: true,
      customPoisoningRoundTripVerified: true,
      fullUrlRendered: wired.renderedUrl,
      passwordExcludedFromConfig: true,
      screenshotPath,
      mobileScreenshotPath
    }, null, 2));
  } finally {
    await context.close();
    fs.rmSync(profilePath, { recursive: true, force: true });
  }
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
