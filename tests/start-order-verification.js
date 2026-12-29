// The browser does not promise whether content.js or page.js runs first in a new page: right after
// installing it is content.js, after a restart of the browser it is page.js. Protection must hold in both.
// Playwright cannot restart an extension that was loaded by hand, so this test uses a copy whose
// manifest leaves content.js out, and registers it after page.js: the browser then runs page.js first.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { chromium } = require('playwright');

const source = path.resolve(__dirname, '..');
const executablePath = process.env.PRIVATENESS_BROWSER_PATH || 'C:\\Program Files\\BraveSoftware\\Brave-Browser\\Application\\brave.exe';
const LOOK = '(w => [w.navigator.hardwareConcurrency, w.navigator.platform, new w.Intl.DateTimeFormat().resolvedOptions().timeZone].join())';
const PAGE = `<!doctype html><script>
const look = ${LOOK}, frame = make => { const f = document.createElement('iframe'); make(f); document.documentElement.append(f); return look(f.contentWindow); };
window.R = { first:look(window), blank:frame(() => {}), source:frame(f => { f.srcdoc = '<p>x'; }), address:frame(f => { f.src = '/child'; }) };
</script><body>page`;

(async () => {
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'pn-order-'));
  const server = http.createServer((request, response) => { response.setHeader('content-type', 'text/html'); response.end(request.url === '/' ? PAGE : '<title>local</title>'); });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const seen = {};
  try {
    for (const order of ['content.js first', 'page.js first']) {
      const extension = path.join(work, order.slice(0, 4)), late = order === 'page.js first';
      for (const file of fs.readFileSync(path.join(source, 'qa/runtime-files.txt'), 'utf8').trim().split(/\r?\n/)) {
        fs.mkdirSync(path.dirname(path.join(extension, file)), { recursive:true });
        fs.copyFileSync(path.join(source, file), path.join(extension, file));
      }
      const manifest = JSON.parse(fs.readFileSync(path.join(extension, 'manifest.json'), 'utf8'));
      const [content] = manifest.content_scripts;
      if (late) { delete manifest.content_scripts; fs.writeFileSync(path.join(extension, 'manifest.json'), JSON.stringify(manifest)); }
      const context = await chromium.launchPersistentContext(path.join(work, 'profile ' + order), {
        executablePath, headless:true, env:{ ...process.env, TZ:'America/Toronto' },
        args:[`--disable-extensions-except=${extension}`, `--load-extension=${extension}`]
      });
      try {
        const worker = context.serviceWorkers()[0] || await context.waitForEvent('serviceworker');
        const registered = () => worker.evaluate(() => chrome.scripting.getRegisteredContentScripts().then(list => list.map(script => script.id)));
        for (let i = 0; i < 50 && !(await registered()).includes('page'); i++) await new Promise(resolve => setTimeout(resolve, 100));
        if (late) await worker.evaluate(js => chrome.scripting.registerContentScripts([{ id:'content', js, matches:['<all_urls>'], runAt:'document_start', allFrames:true, matchOriginAsFallback:true }]), content.js);
        const page = await context.newPage();
        await page.goto(`http://localhost:${server.address().port}/`);
        const result = seen[order] = await page.evaluate(() => window.R);
        for (const [where, value] of Object.entries(result)) {
          assert.match(value, /^8,Win32,/, `${order}: ${where}`);
          assert.ok(!value.endsWith('America/Toronto'), `${order}: ${where}`);
        }
        await page.waitForTimeout(300);
        assert.equal(await page.evaluate(`${LOOK}(window)`), result.first, `${order}: later`);
      } finally { await context.close(); }
    }
    console.log(JSON.stringify(seen, null, 2));
  } finally { server.close(); fs.rmSync(work, { recursive:true, force:true }); }
})().catch(error => { console.error(error); process.exitCode = 1; });
