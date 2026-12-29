// A frame or pop-up goes on to its next page. Its window object stays, everything in it is new, and the server may be slow.
// Whoever holds that window looks at it all the time, in every way a page has to get a turn. It may never see the real values.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { chromium } = require('playwright');

const extension = path.resolve(process.env.PRIVATENESS_EXTENSION || path.join(__dirname, '..'));
const executablePath = process.env.PRIVATENESS_BROWSER_PATH || 'C:\\Program Files\\BraveSoftware\\Brave-Browser\\Application\\brave.exe';
const TOOLS = `
const see = w => { try { return [w.navigator.hardwareConcurrency, w.navigator.platform, w.Intl.DateTimeFormat().resolvedOptions().timeZone].join(); } catch { return ''; } };
const turns = {
  message: next => { const c = new MessageChannel(); c.port1.onmessage = next; c.port2.postMessage(0); },
  timeout: next => setTimeout(next), frame: next => requestAnimationFrame(next), window: next => { onmessage = next; postMessage(0, '*'); },
  task: next => scheduler.postTask(next, { priority:'user-blocking' }).catch(() => {}), yield: next => scheduler.yield().then(next),
  yieldInTask: next => scheduler.postTask(() => scheduler.yield().then(next), { priority:'user-blocking' }), fetch: next => fetch('/tick').then(next), blob: next => new Blob(['x']).text().then(next) };
const watchIt = (w, how, until) => new Promise(done => { const seen = {}; const turn = () => { const v = see(w); if (v) seen[v] = (seen[v] || 0) + 1; if (performance.now() < until) turns[how](turn); else done(seen); }; turn(); });
const frame = (src, set = {}) => new Promise(done => { const f = Object.assign(document.createElement('iframe'), set); f.onload = () => { f.onload = null; done(f); }; f.src = src; document.body.append(f); });
const wait = ms => new Promise(done => setTimeout(done, ms));
`;

(async () => {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'pn-next-')), wrong = [];
  const server = http.createServer((request, response) => {
    response.setHeader('content-type', 'text/html');
    if (request.url.includes('slow')) { response.flushHeaders(); setTimeout(() => response.end('<!doctype html><title>slow</title><p>here'), 700); }
    else if (request.url === '/swallow') response.end(`<!doctype html><script>for (const e of ['pagehide', 'unload', 'visibilitychange']) addEventListener(e, x => x.stopImmediatePropagation(), true);</script>`);
    else if (request.url === '/beside') response.end(`<!doctype html><body><script>${TOOLS}onload = async () => { if (location.hash) return; await wait(500); const w = parent.frames[1]; w.location = '/slow-beside'; parent.postMessage(await watchIt(w, 'message', performance.now() + 1500), '*'); };</script>`);
    else if (request.url === '/outside') response.end(`<!doctype html><body><script>onmessage = e => window.heard = e.data;</script><iframe src="http://localhost:${server.address().port}/beside"></iframe><iframe src="http://localhost:${server.address().port}/beside#other"></iframe>`);
    else if (request.url === '/popup') response.end(`<!doctype html><body><script>${TOOLS}onload = async () => { await wait(300); const w = opener; w.location = '/slow-opener'; window.heard = await watchIt(w, 'message', performance.now() + 1500); };</script>`);
    else response.end(`<!doctype html><title>page</title><body><p>x<script>${TOOLS}</script>`);
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const site = `http://localhost:${server.address().port}`, other = `http://127.0.0.1:${server.address().port}`;
  const context = await chromium.launchPersistentContext(profile, { executablePath, headless:true, args:[`--disable-extensions-except=${extension}`, `--load-extension=${extension}`] });
  try {
    const worker = context.serviceWorkers()[0] || await context.waitForEvent('serviceworker');
    const settings = await context.newPage();
    await settings.goto(`chrome-extension://${new URL(worker.url()).host}/options.html`);
    await settings.evaluate(entry => chrome.runtime.sendMessage({ type:'SET_CONFIG', config:{ whitelistPaths:[entry] } }), site + '/plain/');
    for (let i = 0; i < 50 && !(await worker.evaluate(() => chrome.scripting.getRegisteredContentScripts())).length; i++) await new Promise(resolve => setTimeout(resolve, 100));
    const real = await worker.evaluate(() => [navigator.hardwareConcurrency, navigator.platform, Intl.DateTimeFormat().resolvedOptions().timeZone].join());
    const page = await context.newPage();
    await page.goto(site + '/');
    const own = await page.evaluate(() => see(window));
    assert.notEqual(own, real, 'this computer already looks like the persona');
    const check = (name, seen) => { const list = Object.entries(seen ?? {}), good = list.length === 1 && list[0][0] === own; console.log(`${good ? 'ok   ' : 'BAD  '}${name}: ${list.map(([v, n]) => `${v} x ${n}`).join(' | ') || 'nothing seen'}`); if (!good) wrong.push(name); };

    for (const how of ['message', 'timeout', 'frame', 'window', 'task', 'yield', 'yieldInTask', 'fetch', 'blob']) check(`a frame, looked at by ${how}`, await page.evaluate(async how => {
      const seen = {}; // three times each: the order of the browser's tasks is not always the same
      for (let i = 0; i < 3; i++) { const f = await frame('/a'); f.src = '/slow' + i; for (const [v, n] of Object.entries(await watchIt(f.contentWindow, how, performance.now() + 900))) seen[v] = (seen[v] || 0) + n; f.remove(); }
      return seen; }, how));
    for (const [name, first, next] of [['reload', '/slow-r', 'reload'], ['srcdoc', '/a', 'srcdoc'], ['blank', '/a', 'about:blank'], ['blob', '/a', 'blob'], ['the farewell is swallowed', '/swallow', '/slow-s'], ['blank, then swallowed', 'about:blank', '/slow-t'], ['third page', '/a', 'third']])
      check(`a frame, ${name}`, await page.evaluate(async ([first, next]) => {
        const f = await frame(first), w = f.contentWindow, seen = watchIt(w, 'message', performance.now() + 1800);
        if (first === 'about:blank') w.addEventListener('pagehide', e => e.stopImmediatePropagation(), true);
        if (next === 'reload') w.location.reload(); else if (next === 'srcdoc') f.srcdoc = '<p>s'; else if (next === 'blob') f.src = URL.createObjectURL(new Blob(['<p>b'], { type:'text/html' }));
        else if (next === 'third') { f.src = '/slow-1'; await wait(900); w.location = '/slow-2'; } else f.src = next;
        const out = await seen; f.remove(); return out; }, [first, next]));
    check('a frame in a frame', await page.evaluate(async () => { const f = await frame('/a'), g = f.contentWindow; g.eval('frame("/inner").then(f => window.inner = f)'); await wait(500); const w = g.inner.contentWindow; w.location = '/slow-g'; return watchIt(w, 'message', performance.now() + 1200); }));
    check('a pop-up', await page.evaluate(async () => { const w = open('/a'); await wait(600); w.location = '/slow-p'; const out = await watchIt(w, 'message', performance.now() + 1200); w.close(); return out; }));

    const opener = await context.newPage();
    await opener.goto(site + '/');
    const [popup] = await Promise.all([context.waitForEvent('page'), opener.evaluate(() => { open('/popup'); })]);
    await popup.waitForFunction(() => window.heard, undefined, { timeout:8000 });
    check('the page that opened a pop-up, seen from there', await popup.evaluate(() => window.heard));
    const outside = await context.newPage();
    await outside.goto(other + '/outside');
    await outside.waitForFunction(() => window.heard, undefined, { timeout:8000 });
    const beside = await outside.evaluate(() => window.heard), shown = Object.keys(beside);
    console.log(`${shown.includes(real) ? 'BAD  ' : 'ok   '}a frame beside another one, on somebody else's page: ${shown.join(' | ')}`);
    if (shown.includes(real)) wrong.push('beside');

    // A page the user has excepted stays as it is, and the one after it is protected again.
    const plain = await page.evaluate(async () => { const f = await frame('/a'), w = f.contentWindow, out = []; for (const to of ['/plain/x', '/b', '/plain/slow', '/c']) { w.location = to; await wait(1200); out.push(see(w)); } return out; });
    const good = plain[0] === real && plain[1] === own && plain[2] === real && plain[3] === own;
    console.log(`${good ? 'ok   ' : 'BAD  '}excepted, protected, excepted and slow, protected: ${plain.join(' | ')}`);
    if (!good) wrong.push('excepted');
    const away = await page.evaluate(async other => { const f = await frame(other + '/a'); f.src = '/slow-back'; return watchIt(f.contentWindow, 'message', performance.now() + 1500); }, other);
    console.log(`     known limit, a frame that comes back from another site: ${Object.keys(away).join(' | ')}`);
  } finally { await context.close(); server.close(); fs.rmSync(profile, { recursive:true, force:true }); }
  assert.deepEqual(wrong, []);
  process.exit(0);
})().catch(error => { console.error(error.message.split('\n').slice(0, 3).join(' ')); process.exit(1); });
