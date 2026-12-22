const assert = require('node:assert/strict');
const os = require('node:os');
const path = require('node:path');
const fs = require('node:fs');
const { chromium } = require('playwright');

const extensionPath = path.resolve(__dirname, '..');
const chromePath = process.env.PRIVATENESS_BROWSER_PATH || 'C:\\Program Files\\BraveSoftware\\Brave-Browser\\Application\\brave.exe';
const profilePath = fs.mkdtempSync(path.join(os.tmpdir(), 'privateness-worm-xml-'));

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
    await page.goto(`chrome-extension://${extensionId}/options.html`);

    const results = await page.evaluate(async () => {
      const valid = createWormObject('Ordinary URL', 'https://ordinary.example/account/sync', {
        screenGeometry: true,
        browserIdentity: true,
        directIdentifiers: true,
        privateUrls: true,
        geography: false,
        organizations: true,
        reputation: true,
        replacementUrl: 'https://www.wikipedia.org/',
        organizationNames: ['Nortel']
      });
      const cases = {
        malformed: '<worm><hub></worm>',
        doctype: '<!DOCTYPE worm [<!ENTITY x "bad">]><worm version="1"><hub type="privateness-benji" name="x"><node type="benji-endpoint" name="x" url="https://ordinary.example/"><poisoning screen-geometry="true" browser-identity="true" direct-identifiers="true" private-urls="true" geography="true" organizations="true" reputation="true"/></node></hub></worm>',
        processingInstruction: '<?unsafe value?><worm version="1"><hub type="privateness-benji" name="x"><node type="benji-endpoint" name="x" url="https://ordinary.example/"><poisoning screen-geometry="true" browser-identity="true" direct-identifiers="true" private-urls="true" geography="true" organizations="true" reputation="true"/></node></hub></worm>',
        wrongRoot: '<not-worm/>',
        unknownAttribute: valid.replace('<hub type=', '<hub surprise="yes" type='),
        missingPoisoning: valid.replace(/\s*<poisoning [^>]+\/>/, ''),
        invalidBoolean: valid.replace('screen-geometry="true"', 'screen-geometry="sometimes"'),
        credentialUrl: valid.replace('https://ordinary.example/account/sync', 'https://person:secret@ordinary.example/account/sync'),
        unexpectedElement: valid.replace('</node>', '<script/></node>'),
        textContent: valid.replace('<poisoning ', 'not-structure<poisoning '),
        duplicateEndpoint: valid.replace('</hub>', valid.match(/<node[\s\S]*<\/node>/)[0] + '\n  </hub>')
      };
      const rejected = {};
      for (const [name, xml] of Object.entries(cases)) {
        try { validateWormObject(xml); rejected[name] = false; }
        catch { rejected[name] = true; }
      }

      const maliciousConfig = await chrome.runtime.sendMessage({
        type: 'SET_CONFIG',
        config: {
          benjiEndpoints: [{
            id: 'canonical-test',
            label: 'Canonical test',
            endpoint: 'https://ordinary.example/account/sync',
            enabled: true,
            poisoning: {},
            wormObject: '<worm><malformed supplied="true"/></worm>'
          }]
        }
      });
      const stored = maliciousConfig.config.benjiEndpoints[0].wormObject;
      const storedValidation = validateWormObject(stored);
      return {
        validEndpoints: validateWormObject(valid).endpoints.length,
        version: validateWormObject(valid).version,
        rejected,
        suppliedMalformedXmlDiscarded: !stored.includes('malformed supplied'),
        storedEndpoints: storedValidation.endpoints.length
      };
    });

    assert.equal(results.validEndpoints, 1);
    assert.equal(results.version, '1');
    assert.deepEqual(results.rejected, {
      malformed: true,
      doctype: true,
      processingInstruction: true,
      wrongRoot: true,
      unknownAttribute: true,
      missingPoisoning: true,
      invalidBoolean: true,
      credentialUrl: true,
      unexpectedElement: true,
      textContent: true,
      duplicateEndpoint: true
    });
    assert.equal(results.suppliedMalformedXmlDiscarded, true);
    assert.equal(results.storedEndpoints, 1);

    await page.locator('#advancedTools > summary').click();
    await page.locator('#wormWorkshop > summary').click();
    assert.match(await page.locator('#wormValidationStatus').textContent(), /Valid WORM Benji XML v1/);
    await page.evaluate(() => { document.getElementById('wormTemplate').value = '<worm><bad/></worm>'; });
    await page.locator('#wormDownloadTemplate').click();
    assert.match(await page.locator('#wormStatus').textContent(), /must contain exactly one <hub>/);
    await page.locator('#wormCopyTemplate').click();
    assert.match(await page.locator('#wormStatus').textContent(), /must contain exactly one <hub>/);
    await page.evaluate(() => renderResolvedWormRecord({ name: 'worm:invalid', value: '<worm><bad/></worm>' }, 'test source'));
    assert.equal(await page.locator('#wormResults button').count(), 0);
    assert.match(await page.locator('#wormStatus').textContent(), /must contain exactly one <hub>/);

    console.log(JSON.stringify({
      schemaVersion: results.version,
      malformedCasesRejected: Object.keys(results.rejected).length,
      serviceWorkerCanonicalizationVerified: results.suppliedMalformedXmlDiscarded,
      invalidCopyDownloadAndResolveRejected: true
    }, null, 2));
  } finally {
    await context.close();
    fs.rmSync(profilePath, { recursive: true, force: true });
  }
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
