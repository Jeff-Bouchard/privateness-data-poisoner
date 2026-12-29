// Right after installing, the browser can lose the script that protects pages, although it still lists it.
// This test takes the script away behind the extension's back. The extension must notice on the next page, put it
// back and load that page once more. A page it cannot protect gets a mark on the icon, and is not loaded again and again.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { chromium } = require('playwright');

const extension = path.resolve(process.env.PRIVATENESS_EXTENSION || path.join(__dirname, '..'));
const executablePath = process.env.PRIVATENESS_BROWSER_PATH || 'C:\\Program Files\\BraveSoftware\\Brave-Browser\\Application\\brave.exe';
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));

(async () => {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'pn-lost-')), loads = {}, wrong = [];
  const server = http.createServer((request, response) => {
    loads[request.url] = (loads[request.url] || 0) + 1;
    if (request.url === '/quiet') response.setHeader('content-security-policy', 'sandbox'); // no script runs there
    response.setHeader('content-type', { '/text':'text/plain', '/picture':'image/svg+xml', '/xml':'application/xml' }[request.url] || 'text/html');
    response.end({ '/text':'text', '/picture':'<svg xmlns="http://www.w3.org/2000/svg"/>', '/xml':'<a/>' }[request.url] || '<!doctype html><title>page</title><script>window.first = navigator.platform</script><p>x');
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const site = `http://127.0.0.1:${server.address().port}`;
  const context = await chromium.launchPersistentContext(profile, { executablePath, headless:true, args:[`--disable-extensions-except=${extension}`, `--load-extension=${extension}`] });
  const check = (good, what) => { console.log(`${good ? 'ok   ' : 'BAD  '}${what}`); if (!good) wrong.push(what); };
  try {
    const worker = context.serviceWorkers()[0] || await context.waitForEvent('serviceworker');
    const settings = await context.newPage();
    await settings.goto(`chrome-extension://${new URL(worker.url()).host}/options.html`);
    const listed = () => settings.evaluate(() => chrome.scripting.getRegisteredContentScripts().then(list => list.length));
    for (let i = 0; i < 50 && !await listed(); i++) await wait(100);
    const set = config => settings.evaluate(config => chrome.runtime.sendMessage({ type:'SET_CONFIG', config }), config);
    const lose = () => settings.evaluate(() => chrome.scripting.unregisterContentScripts({ ids:['page'] }));
    const mark = page => settings.evaluate(async url => {
      const tab = (await chrome.tabs.query({})).find(tab => tab.url === url);
      return [await chrome.action.getBadgeText({ tabId:tab.id }), await chrome.action.getTitle({ tabId:tab.id })];
    }, page.url());
    const open = async (where, ms = 1800) => { const page = await context.newPage(); await page.goto(site + where); await wait(ms); return page; };
    const first = page => page.evaluate(() => window.first);

    // Defaults written after installing could overwrite what the user has just saved.
    check(await settings.evaluate(async () => !('config' in await chrome.storage.local.get('config'))), 'nothing is stored before the user changes something');
    const usual = await open('/usual');
    check(await first(usual) === 'Win32' && loads['/usual'] === 1 && (await mark(usual))[0] === '', 'as usual: protected, loaded once, no mark');

    await lose();
    const page = await open('/lost');
    check(await listed() === 1, 'the script is taken away: it is registered again');
    check(await first(page) === 'Win32' && loads['/lost'] === 2, `  that page is loaded once more (${loads['/lost']}) and is protected: ${await first(page)}`);
    check((await mark(page))[0] === '', '  and then has no mark');
    check(await first(await open('/after')) === 'Win32' && loads['/after'] === 1, '  the next page is protected from the start');

    // It cannot be put back: registering does nothing here.
    await worker.evaluate(() => { globalThis.kept = chrome.scripting.registerContentScripts; chrome.scripting.registerContentScripts = async () => {}; });
    await lose();
    const never = await open('/never', 3000), [text, title] = await mark(never);
    check(await first(never) !== 'Win32' && loads['/never'] === 2, `it cannot be put back: loaded once more, not again and again (${loads['/never']})`);
    check(text === '!' && /without protection/.test(title), `  and the icon says so: ${text} ${title}`);
    await never.goto(site + '/never2'); await wait(1200);
    check((await mark(never))[0] === '!' && loads['/never2'] === 1, '  the next page in that tab says it at once');

    for (const where of ['/quiet', '/text', '/picture', '/xml']) await open(where, 700);
    check(['/quiet', '/text', '/picture', '/xml'].every(where => loads[where] === 1), 'pages in which no script runs are left alone');
    await set({ whitelist:[site] });
    const plain = await open('/excepted');
    check(loads['/excepted'] === 1 && (await mark(plain))[0] === '', 'a page the user has excepted is left alone');
    await set({ whitelist:[], enabled:false });
    const off = await open('/off');
    check(loads['/off'] === 1 && (await mark(off))[0] === '', 'protection is switched off: nothing is loaded again');
    await worker.evaluate(() => { chrome.scripting.registerContentScripts = globalThis.kept; });
    await set({ enabled:true });
    await wait(500);
    check(loads['/off'] === 1, '  switched on again: open pages are not reloaded behind the user\'s back');
    check(await first(await open('/on')) === 'Win32' && loads['/on'] === 1, '  and a new page is protected');
  } finally { await context.close(); server.close(); fs.rmSync(profile, { recursive:true, force:true }); }
  assert.deepEqual(wrong, []);
  process.exit(0);
})().catch(error => { console.error(error.message.split('\n').slice(0, 3).join(' ')); process.exit(1); });
