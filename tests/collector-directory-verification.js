const assert = require('node:assert/strict');
const os = require('node:os');
const path = require('node:path');
const fs = require('node:fs');
const { chromium } = require('playwright');

const extensionPath = path.resolve(__dirname, '..');
const outputPath = path.resolve(extensionPath, '..', '..', 'outputs');
const chromePath = process.env.PRIVATENESS_BROWSER_PATH || 'C:\\Program Files\\BraveSoftware\\Brave-Browser\\Application\\brave.exe';
const profilePath = fs.mkdtempSync(path.join(os.tmpdir(), 'privateness-collector-directory-'));

(async () => {
  const context = await chromium.launchPersistentContext(profilePath, {
    executablePath: chromePath,
    headless: true,
    args: [`--disable-extensions-except=${extensionPath}`, `--load-extension=${extensionPath}`]
  });
  try {
    let workers = context.serviceWorkers();
    if (!workers.length) workers = [await context.waitForEvent('serviceworker')];
    const extensionId = new URL(workers[0].url()).host;
    const page = await context.newPage();
    await page.setViewportSize({ width: 1440, height: 1000 });
    await page.goto(`chrome-extension://${extensionId}/options.html`);
    await page.waitForFunction(() => document.querySelector('#collectorDirectoryStatus')?.textContent.includes('14 of 14'));

    await page.locator('#benjiEndpointUrl').fill('https://api.segment.io/v1/track?private=user');
    await page.waitForFunction(() => document.querySelector('#collectorIdentity')?.textContent.includes('Twilio identified'));
    assert.equal(await page.locator('#benjiEndpointLabel').inputValue(), 'Twilio');
    assert.match(await page.locator('#collectorIdentity').textContent(), /Segment customer data platform/);
    assert.match(await page.locator('#collectorIdentity').textContent(), /contact the website or app operator/i);
    assert.equal(await page.locator('#collectorIdentity a').first().getAttribute('href'), 'https://segment.com/');

    await page.locator('#benjiEndpointUrl').fill('https://unlisted-collector.example/full/path');
    assert.match(await page.locator('#collectorIdentity').textContent(), /owner not identified yet/i);
    assert.match(await page.locator('#collectorIdentity').textContent(), /unlisted-collector\.example/);
    assert.equal(await page.locator('#benjiEndpointLabel').inputValue(), '');

    await page.locator('#benjiEndpointLabel').fill('My own verified name');
    await page.locator('#benjiEndpointUrl').fill('https://api.mixpanel.com/track');
    assert.equal(await page.locator('#benjiEndpointLabel').inputValue(), 'My own verified name');
    assert.match(await page.locator('#collectorIdentity').textContent(), /Mixpanel identified/);

    await page.locator('#deletionDesk > summary').click();
    await page.locator('#collectorDirectorySearch').fill('LiveRamp');
    assert.equal(await page.locator('.collector-record').count(), 1);
    const liveRamp = page.locator('.collector-record[data-collector-id="liveramp"]');
    assert.match(await liveRamp.textContent(), /idsync\.rlcdn\.com/);
    assert.match(await liveRamp.textContent(), /direct consumer request/i);
    assert.equal(await liveRamp.locator('a.button-link').getAttribute('href'), 'https://liveramp.com/privacy/my-privacy-choices');
    await liveRamp.locator('select').selectOption('request_sent');
    await page.waitForFunction(async () => (await chrome.storage.local.get('collector_deletion_cases')).collector_deletion_cases?.liveramp?.status === 'request_sent');
    assert.match(await page.locator('#deletionDeskSummary').textContent(), /1 deletion case in progress/);

    await page.screenshot({ path: path.join(outputPath, 'privateness-0.19.0-collector-directory.png'), fullPage: true });
    await page.setViewportSize({ width: 390, height: 844 });
    assert.equal(await page.locator('body').evaluate(element => element.scrollWidth <= element.clientWidth), true);
    await liveRamp.scrollIntoViewIfNeeded();
    await page.screenshot({ path: path.join(outputPath, 'privateness-0.19.0-collector-directory-mobile.png'), fullPage: false });
    await page.locator('#collectorClearCases').click();
    await page.waitForFunction(async () => !(await chrome.storage.local.get('collector_deletion_cases')).collector_deletion_cases);
    assert.match(await page.locator('#collectorDirectoryStatus').textContent(), /case history cleared/i);

    console.log(JSON.stringify({
      catalogRecords: 14,
      knownCollectorAutofillVerified: true,
      unknownCollectorNotGuessed: true,
      manualNamePreserved: true,
      fullDomainsShown: true,
      localDeletionCasePersisted: true,
      localDeletionCaseCleared: true,
      desktopScreenshot: path.join(outputPath, 'privateness-0.19.0-collector-directory.png'),
      mobileScreenshot: path.join(outputPath, 'privateness-0.19.0-collector-directory-mobile.png')
    }, null, 2));
  } finally {
    await context.close();
    fs.rmSync(profilePath, { recursive: true, force: true });
  }
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
