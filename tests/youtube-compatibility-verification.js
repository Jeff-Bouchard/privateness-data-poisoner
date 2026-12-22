const assert = require('node:assert/strict');
const os = require('node:os');
const path = require('node:path');
const fs = require('node:fs');
const { chromium } = require('playwright');

const extensionPath = path.resolve(__dirname, '..');
const chromePath = process.env.PRIVATENESS_BROWSER_PATH || 'C:\\Program Files\\BraveSoftware\\Brave-Browser\\Application\\brave.exe';
const profilePath = fs.mkdtempSync(path.join(os.tmpdir(), 'privateness-youtube-compatibility-'));

(async () => {
  const rules = JSON.parse(fs.readFileSync(path.join(extensionPath, 'rules_analytics.json'), 'utf8'));
  for (const rule of rules) {
    assert.ok(rule.condition.excludedInitiatorDomains.includes('youtube.com'));
    assert.ok(rule.condition.excludedInitiatorDomains.includes('youtube-nocookie.com'));
  }
  assert.ok(rules[0].condition.excludedRequestDomains.includes('googlevideo.com'));
  assert.ok(rules[0].condition.excludedRequestDomains.includes('youtubei.googleapis.com'));

  const context = await chromium.launchPersistentContext(profilePath, {
    executablePath: chromePath,
    headless: true,
    args: [
      `--disable-extensions-except=${extensionPath}`,
      `--load-extension=${extensionPath}`,
      '--autoplay-policy=no-user-gesture-required'
    ]
  });
  try {
    let workers = context.serviceWorkers();
    if (!workers.length) workers = [await context.waitForEvent('serviceworker', { timeout: 15000 })];
    const enabledRulesets = await workers[0].evaluate(() => chrome.declarativeNetRequest.getEnabledRulesets());
    assert.ok(enabledRulesets.includes('rules_analytics'));

    const page = await context.newPage();
    await page.goto('https://www.youtube.com/robots.txt?utm_source=privateness-compatibility-test&ref=do-not-rewrite', {
      waitUntil: 'domcontentloaded', timeout: 45000
    });
    const rawResource = await page.evaluate(() => ({
      url: location.href,
      userAgent: navigator.userAgent,
      bridgePresent: Boolean(document.getElementById('__MAX_POISE_DATA')),
      fetchSource: Function.prototype.toString.call(window.fetch)
    }));
    const finalUrl = new URL(rawResource.url);
    assert.equal(finalUrl.hostname, 'www.youtube.com');
    assert.equal(finalUrl.searchParams.get('utm_source'), 'privateness-compatibility-test');
    assert.equal(finalUrl.searchParams.get('ref'), 'do-not-rewrite');
    assert.doesNotMatch(rawResource.userAgent, /Trident|Internet Explorer/i);
    assert.equal(rawResource.bridgePresent, false);
    assert.match(rawResource.fetchSource, /native code/);

    await page.goto('https://www.youtube.com/', { waitUntil: 'domcontentloaded', timeout: 45000 });
    await page.waitForTimeout(2000);
    const application = await page.evaluate(() => ({
      url: location.href,
      userAgent: navigator.userAgent,
      bridgePresent: Boolean(document.getElementById('__MAX_POISE_DATA')),
      youtubeApplicationPresent: Boolean(document.querySelector('ytd-app, #content')),
      fetchSource: Function.prototype.toString.call(window.fetch)
    }));
    assert.doesNotMatch(application.userAgent, /Trident|Internet Explorer/i);
    assert.equal(application.bridgePresent, false);
    assert.equal(application.youtubeApplicationPresent, true);
    assert.match(application.fetchSource, /native code/);

    await page.goto('https://www.youtube.com/watch?v=aqz-KE-bpKQ', {
      waitUntil: 'domcontentloaded', timeout: 45000
    });
    await page.waitForSelector('video', { timeout: 30000 });
    await page.waitForFunction(() => {
      const video = document.querySelector('video');
      return video && video.readyState >= HTMLMediaElement.HAVE_METADATA;
    }, null, { timeout: 30000 });
    const playback = await page.evaluate(async () => {
      const video = document.querySelector('video');
      try { await video.play(); } catch {}
      const startTime = video.currentTime;
      await new Promise(resolve => setTimeout(resolve, 2500));
      return {
        readyState: video.readyState,
        networkState: video.networkState,
        mediaError: video.error ? { code: video.error.code, message: video.error.message } : null,
        startTime,
        endTime: video.currentTime,
        bridgePresent: Boolean(document.getElementById('__MAX_POISE_DATA')),
        userAgent: navigator.userAgent
      };
    });
    assert.equal(playback.mediaError, null);
    assert.ok(playback.readyState >= 1);
    assert.ok(playback.endTime > playback.startTime);
    assert.equal(playback.bridgePresent, false);
    assert.doesNotMatch(playback.userAgent, /Trident|Internet Explorer/i);
    console.log(JSON.stringify({ enabledRulesets, rawResource, application, playback, queryPreserved: true, pageWorldUntouched: true, playbackVerified: true }, null, 2));
  } finally {
    await context.close();
    fs.rmSync(profilePath, { recursive: true, force: true });
  }
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
