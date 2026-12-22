const assert = require('node:assert/strict');
const os = require('node:os');
const path = require('node:path');
const fs = require('node:fs');
const { chromium } = require('playwright');

const extensionPath = path.resolve(__dirname, '..');
const outputPath = path.resolve(extensionPath, '..', '..', 'outputs');
const chromePath = process.env.PRIVATENESS_BROWSER_PATH || 'C:\\Program Files\\BraveSoftware\\Brave-Browser\\Application\\brave.exe';
const profilePath = fs.mkdtempSync(path.join(os.tmpdir(), 'privateness-simple-ui-'));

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
    await page.waitForSelector('#protectionStatusText');

    const initialConfig = await page.evaluate(() => chrome.runtime.sendMessage({ type: 'GET_CONFIG' }));
    assert.equal(initialConfig.config.emercoinNvs.wormRecordPrefix, 'worm:');
    assert.equal(await page.locator('#wormNvsName').inputValue(), 'worm:');
    const exampleTemplate = await page.locator('#wormTemplate').inputValue();
    assert.match(exampleTemplate, /EXAMPLE ONLY/);
    assert.match(exampleTemplate, /https:\/\/telemetry\.example\/events/);

    assert.equal(await page.locator('h1').textContent(), 'PrivateNESS');
    assert.equal(await page.locator('#protectionStatusText').textContent(), 'Protection is active');
    assert.equal(await page.locator('#advancedTools').getAttribute('open'), null);
    assert.equal(await page.locator('#fightBack').getAttribute('open'), '');
    assert.equal(await page.locator('fieldset.advanced-relocate').first().isVisible(), false);
    assert.equal(await page.locator('details.disclosure').first().getAttribute('open'), null);
    assert.equal(await page.locator('#modeButtons button[aria-pressed="true"]').textContent(), 'Active Data Poisoning');
    assert.deepEqual(await page.locator('#modeButtons button').allTextContents(), ['Essential', 'Balanced', 'Active Data Poisoning']);
    assert.equal(await page.locator('body').evaluate(element => element.scrollWidth <= element.clientWidth), true);

    await page.locator('#modeButtons button[data-mode="moderate"]').click();
    await page.waitForFunction(async () => (await chrome.runtime.sendMessage({ type: 'GET_CONFIG' })).config.mode === 'moderate');
    assert.equal(await page.locator('#modeNote').textContent(), 'A practical balance of privacy and compatibility.');
    assert.equal(await page.locator('#benjiEndpointAdd').textContent(), 'Wire Benji');
    assert.match(await page.locator('.benji-purpose').textContent(), /you choose what they get/i);
    assert.match(await page.locator('.benji-url-scope').textContent(), /does not need to be blocked/i);
    assert.equal(await page.locator('#counterplayTuning').getAttribute('open'), null);
    assert.equal(await page.locator('.counterplay-option[aria-pressed="true"]').textContent(), 'Full counterplayTransform every supported identity, location, organization, reputation, and URL signal.');
    await page.locator('.counterplay-option[data-counterplay="identity"]').click();
    assert.equal(await page.locator('#benjiPoisonPrivateUrls').isChecked(), false);
    assert.equal(await page.locator('#benjiPoisonBrowserIdentity').isChecked(), true);
    assert.match(await page.locator('#counterplayImpact').textContent(), /transformed device, browser, direct identity, and location/i);
    await page.locator('.counterplay-option[data-counterplay="full"]').click();
    await page.locator('#benjiEnterAnyUrl').click();
    assert.equal(await page.locator('#benjiEndpointUrl').evaluate(element => document.activeElement === element), true);
    assert.equal(await page.locator('#benjiArmedCount').textContent(), '0');
    assert.equal(await page.locator('#benjiProvedCount').textContent(), '0');
    await page.locator('#benjiTermsHelp > summary').click();
    assert.equal(await page.locator('#benjiTermsHelp .term-help-body').isVisible(), true);
    assert.match(await page.locator('#benjiTermsHelp').textContent(), /does not create traffic/i);
    assert.match(await page.locator('#benjiTermsHelp').textContent(), /what it is good for/i);
    await page.locator('#benjiEndpointLabel').fill('Example protection');
    await page.locator('#benjiEndpointUrl').fill('https://ordinary.example/account/preferences');
    await page.locator('#benjiEndpointAdd').click();
    await page.locator('#benjiArmedCount').filter({ hasText:'1' }).waitFor({ state:'attached' });
    assert.equal(await page.locator('#benjiToast').getAttribute('class'), 'benji-toast show');
    assert.match(await page.locator('#benjiToastMessage').textContent(), /is on the wire.*Full counterplay/i);
    assert.equal(await page.locator('#benjiProvedCount').textContent(), '0');
    assert.match(await page.locator('.benji-endpoint-state').textContent(), /next matching request gets Full counterplay/i);
    assert.equal(await page.locator('#wormWorkshop').getAttribute('open'), null);
    assert.equal(await page.locator('#wormWorkshop').evaluate(element => element.parentElement.id), 'technicalWorkshopContent');
    await page.locator('.benji-binding-actions button').filter({ hasText: 'Edit wiring' }).click();
    assert.equal(await page.locator('.benji-edit-panel').isVisible(), true);
    assert.equal(await page.locator('.benji-edit-panel input[type="url"]').inputValue(), 'https://ordinary.example/account/preferences');
    await page.locator('.benji-edit-panel input[type="url"]').fill('https://collector.example/changed');
    await page.locator('.benji-edit-panel button').filter({ hasText: 'Save new wiring' }).click();
    await page.locator('.benji-endpoint-url').filter({ hasText:'https://collector.example/changed' }).waitFor({ state:'attached' });
    const retargeted = await page.evaluate(async () => {
      const config = (await chrome.runtime.sendMessage({ type: 'GET_CONFIG' })).config;
      return config.benjiEndpoints;
    });
    assert.equal(retargeted.some(binding => binding.endpoint === 'https://ordinary.example/account/preferences'), false);
    assert.equal(retargeted.some(binding => binding.endpoint === 'https://collector.example/changed'), true);
    assert.match(retargeted[0].wormObject, /url="https:\/\/collector\.example\/changed"/);
    assert.equal(await page.locator('.benji-edit-panel').isVisible(), false);
    assert.equal(await page.locator('#benjiToastTitle').textContent(), 'Wiring switched');
    assert.match(await page.locator('#benjiToastMessage').textContent(), /is off the wire/i);
    assert.match(await page.locator('#wormValidationStatus').textContent(), /Valid WORM Benji XML v1/);

    await page.locator('#advancedTools > summary').click();
    assert.match(await page.locator('.wildcard-counterplay').textContent(), /Tell them yourself/);
    assert.match(await page.locator('.wildcard-counterplay').textContent(), /One entry is used exactly/);
    assert.match(await page.locator('.wildcard-counterplay').textContent(), /One collector only/);
    await page.locator('#defunctInput').fill('Invoice this, surveillance department');
    await page.locator('#defunctAdd').click();
    assert.match(await page.locator('#defunctList').textContent(), /Invoice this, surveillance department/);
    await page.locator('.wildcard-counterplay').screenshot({ path:path.join(outputPath, 'DEMO-privateness-0.20.0-wildcard-counterplay-desktop.png') });
    await page.setViewportSize({ width:390, height:844 });
    assert.ok(await page.locator('.wildcard-counterplay').evaluate(element => element.scrollWidth <= element.clientWidth));
    await page.locator('.wildcard-counterplay').screenshot({ path:path.join(outputPath, 'DEMO-privateness-0.20.0-wildcard-counterplay-mobile.png') });
    await page.setViewportSize({ width:1440, height:1000 });
    await page.locator('#defunctAimBenji').click();
    assert.equal(await page.locator('#fightBack').getAttribute('open'), '');
    assert.equal(await page.locator('#counterplayTuning').getAttribute('open'), '');
    assert.equal(await page.locator('#benjiPoisonOrganizationNames').evaluate(element => document.activeElement === element), true);
    await page.evaluate(() => { document.getElementById('advancedTools').open = false; });

    await page.locator('#benjiTermsHelp > summary').click();
    await page.evaluate(() => window.scrollTo(0, document.querySelector('#fightBack').offsetTop - 8));
    await page.screenshot({ path: path.join(outputPath, 'privateness-0.18.0-fight-back-desktop.png') });
    await page.locator('.benji-binding-actions button').filter({ hasText: 'Edit wiring' }).click();
    await page.locator('.benji-binding').scrollIntoViewIfNeeded();
    await page.screenshot({ path: path.join(outputPath, 'privateness-0.18.0-fight-back-edit-desktop.png') });
    await page.locator('.benji-edit-panel button').filter({ hasText: 'Cancel' }).click();

    await page.setViewportSize({ width: 390, height: 844 });
    assert.equal(await page.locator('body').evaluate(element => element.scrollWidth <= element.clientWidth), true);
    await page.evaluate(() => window.scrollTo(0, document.querySelector('#fightBack').offsetTop - 8));
    await page.screenshot({ path: path.join(outputPath, 'privateness-0.18.0-fight-back-mobile.png') });

    console.log(JSON.stringify({
      title: await page.locator('h1').textContent(),
      nvsPrefix: initialConfig.config.emercoinNvs.wormRecordPrefix,
      activeLevel: await page.locator('#modeButtons button[aria-pressed="true"]').textContent(),
      activityCollapsed: (await page.locator('details.disclosure').first().getAttribute('open')) === null,
      advancedCollapsed: (await page.locator('#advancedTools').getAttribute('open')) === null,
      desktopScreenshot: path.join(outputPath, 'privateness-0.18.0-fight-back-desktop.png'),
      editDesktopScreenshot: path.join(outputPath, 'privateness-0.18.0-fight-back-edit-desktop.png'),
      mobileScreenshot: path.join(outputPath, 'privateness-0.18.0-fight-back-mobile.png')
    }, null, 2));
  } finally {
    await context.close();
    fs.rmSync(profilePath, { recursive: true, force: true });
  }
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
