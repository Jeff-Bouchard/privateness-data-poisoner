const assert = require('node:assert/strict');
const os = require('node:os');
const path = require('node:path');
const fs = require('node:fs');
const { chromium } = require('playwright');

const extensionPath = path.resolve(__dirname, '..');
const outputPath = path.resolve(extensionPath, '..', '..', 'outputs');
const chromePath = process.env.PRIVATENESS_BROWSER_PATH || 'C:\\Program Files\\BraveSoftware\\Brave-Browser\\Application\\brave.exe';
const profilePath = fs.mkdtempSync(path.join(os.tmpdir(), 'privateness-cleanup-packet-'));

(async () => {
  const context = await chromium.launchPersistentContext(profilePath, {
    executablePath: chromePath,
    headless: true,
    acceptDownloads: true,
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

    await page.locator('#deletionDesk > summary').click();
    await page.locator('#collectorDirectorySearch').fill('LiveRamp');
    const row = page.locator('.collector-record[data-collector-id="liveramp"]');
    await row.getByRole('button', { name: 'Prepare cleanup packet' }).click();
    await page.locator('#cleanupPacketAction').selectOption('suppression');
    await page.locator('#cleanupPacketReferenceType').selectOption('device_id');
    await page.locator('#cleanupPacketReferences').fill('derived-independent-001\nderived-independent-002\nderived-independent-001');
    await page.locator('#cleanupPacketRequestText').fill('These records are inaccurate or unwanted. Please stop using them.');

    const downloadEvent = page.waitForEvent('download');
    await page.locator('#cleanupPacketDownload').click();
    const download = await downloadEvent;
    const savedPath = await download.path();
    const packet = JSON.parse(fs.readFileSync(savedPath, 'utf8'));
    assert.equal(packet.format, 'privateness-cleanup-packet-v1');
    assert.equal(packet.tool, 'cleanup_prepare');
    assert.equal(packet.arguments.collector_id, 'liveramp');
    assert.equal(packet.arguments.action, 'suppression');
    assert.equal(packet.arguments.confirmation, 'I AUTHORIZE THIS CLEANUP REQUEST');
    assert.deepEqual(packet.arguments.records, [
      { reference_type: 'device_id', reference: 'derived-independent-001' },
      { reference_type: 'device_id', reference: 'derived-independent-002' }
    ]);
    const encoded = JSON.stringify(packet).toLowerCase();
    for (const forbidden of ['synthetic', 'persona_type', 'is_real', 'linked_to_user', 'browser_identity']) {
      assert.equal(encoded.includes(forbidden), false, `packet leaked forbidden field ${forbidden}`);
    }
    assert.match(await page.locator('#cleanupPacketStatus').textContent(), /nothing was submitted yet/i);

    await page.screenshot({ path: path.join(outputPath, 'privateness-0.21.0-cleanup-packet.png'), fullPage: true });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.locator('#cleanupPacketBuilder').scrollIntoViewIfNeeded();
    assert.equal(await page.locator('body').evaluate(element => element.scrollWidth <= element.clientWidth), true);
    await page.screenshot({ path: path.join(outputPath, 'privateness-0.21.0-cleanup-packet-mobile.png'), fullPage: false });

    console.log(JSON.stringify({
      collector: 'liveramp',
      independentReferences: packet.arguments.records.length,
      noIdentityClassification: true,
      explicitAuthorization: true,
      desktopScreenshot: path.join(outputPath, 'privateness-0.21.0-cleanup-packet.png'),
      mobileScreenshot: path.join(outputPath, 'privateness-0.21.0-cleanup-packet-mobile.png')
    }, null, 2));
  } finally {
    await context.close();
    fs.rmSync(profilePath, { recursive: true, force: true });
  }
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
