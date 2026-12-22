const assert = require('node:assert/strict');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const fs = require('node:fs');
const { chromium } = require('playwright');

const extensionPath = path.resolve(__dirname, '..');
const chromePath = process.env.PRIVATENESS_BROWSER_PATH || 'C:\\Program Files\\BraveSoftware\\Brave-Browser\\Application\\brave.exe';
const profilePath = fs.mkdtempSync(path.join(os.tmpdir(), 'privateness-canvas-readback-verification-'));
const server = http.createServer((request, response) => {
  response.writeHead(200, { 'content-type': 'text/html' });
  response.end('<!doctype html><meta charset="utf-8"><title>Canvas readback verification</title>');
});

(async () => {
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const context = await chromium.launchPersistentContext(profilePath, {
    executablePath: chromePath,
    headless: true,
    args: [`--disable-extensions-except=${extensionPath}`, `--load-extension=${extensionPath}`]
  });
  try {
    const page = await context.newPage();
    const consoleMessages = [];
    page.on('console', message => consoleMessages.push(message.text()));
    await page.goto(`http://127.0.0.1:${server.address().port}/`);
    const result = await page.evaluate(async () => {
      for (let attempt = 0; attempt < 100 && !navigator.userAgent.includes('Trident/7.0'); attempt++) {
        await new Promise(resolve => setTimeout(resolve, 50));
      }
      const canvas = document.createElement('canvas');
      canvas.width = 320;
      canvas.height = 180;
      const context2d = canvas.getContext('2d', { alpha: false, desynchronized: true });
      context2d.fillStyle = '#2468ac';
      context2d.fillRect(0, 0, canvas.width, canvas.height);
      for (let index = 0; index < 20; index++) context2d.getImageData(0, 0, canvas.width, canvas.height);
      return {
        attributes: typeof context2d.getContextAttributes === 'function' ? context2d.getContextAttributes() : {},
        dataUrlPrefix: canvas.toDataURL('image/png').slice(0, 22)
      };
    });
    await page.waitForTimeout(250);
    const readbackWarnings = consoleMessages.filter(message => /willReadFrequently|Multiple readback operations/i.test(message));
    assert.equal(result.attributes.alpha, false);
    assert.equal(result.attributes.desynchronized, true);
    assert.equal(result.attributes.willReadFrequently, true);
    assert.equal(result.dataUrlPrefix, 'data:image/png;base64,');
    assert.deepEqual(readbackWarnings, []);
    console.log(JSON.stringify({ canvasAttributes: result.attributes, readbackWarnings, canvasExportVerified: true }, null, 2));
  } finally {
    await context.close();
    await new Promise(resolve => server.close(resolve));
    fs.rmSync(profilePath, { recursive: true, force: true });
  }
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
