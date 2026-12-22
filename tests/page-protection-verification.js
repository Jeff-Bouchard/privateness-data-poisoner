// What a web page can see, break or learn. Everything is judged by the real browser: the clock is
// compared with the same browser, without the extension, genuinely set to the zone being shown.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { chromium } = require('playwright');

const extension = path.resolve(__dirname, '..');
const executablePath = process.env.PRIVATENESS_BROWSER_PATH || 'C:\\Program Files\\BraveSoftware\\Brave-Browser\\Application\\brave.exe';
const launch = (timezone, withExtension) => {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'pn-page-'));
  return chromium.launchPersistentContext(profile, {
    executablePath, headless:true, env:{ ...process.env, TZ:timezone },
    args:['--enable-unsafe-swiftshader', ...(withExtension ? [`--disable-extensions-except=${extension}`, `--load-extension=${extension}`] : [])]
  }).then(context => Object.assign(context, { profile }));
};

const LOOK = `(w => ({ cpu:w.navigator.hardwareConcurrency, memory:w.navigator.deviceMemory, platform:w.navigator.platform,
  zone:new w.Intl.DateTimeFormat().resolvedOptions().timeZone, offset:new w.Date().getTimezoneOffset(), text:new w.Date(1766300000000).toString() }))`;
const PAGE = `<!doctype html><meta charset="utf-8"><script>
const look = ${LOOK};
window.R = { first:look(window), startUrls:{} };
fetch('/early', { method:'POST', headers:{ 'content-type':'application/json' }, body:'{"company":"Real"}' });
const x = new XMLHttpRequest(); x.open('POST', '/early'); x.setRequestHeader('content-type', 'application/json'); x.send('{"company":"Real"}');
navigator.sendBeacon('/early', new Blob(['{"company":"Real"}'], { type:'application/json' }));
const frame = make => { const f = document.createElement('iframe'); make(f); document.documentElement.append(f); return look(f.contentWindow); };
R.blankFrame = frame(() => {}); R.sourceFrame = frame(f => { f.srcdoc = '<p>x'; }); R.addressFrame = frame(f => { f.src = '/child'; });
// From here on this page watches the common helpers, as a curious site could.
window.seen = [];
const note = v => { try { const t = typeof v === 'string' ? v : JSON.stringify(v); if (/secret-/.test(t)) seen.push(t.slice(0, 200)); } catch {} };
const { apply } = Reflect;
for (const [proto, names] of [[Array.prototype, ['some','includes','filter','map','concat','join','find']], [String.prototype, ['toLowerCase','split','startsWith','endsWith','trim','replace','slice']],
  [EventTarget.prototype, ['dispatchEvent','addEventListener']], [Map.prototype, ['get','set']], [Set.prototype, ['has']]]) {
  for (const name of names) { const old = proto[name]; proto[name] = function (...a) { note(this); a.forEach(v => note(v && v.detail !== undefined ? v.detail : v)); return apply(old, this, a); }; }
}
const P = JSON.parse; JSON.parse = function (...a) { note(a[0]); return P(...a); };
</script><body>page`;

(async () => {
  const received = [];
  const server = http.createServer((request, response) => {
    if (request.method === 'POST') {
      const parts = [];
      request.on('data', part => parts.push(part));
      request.on('end', () => { const body = Buffer.concat(parts); received.push({ url:request.url, type:request.headers['content-type'] || '', body }); response.end(body); });
      return;
    }
    if (request.url === '/worker.js') { response.setHeader('content-type', 'text/javascript'); response.end(`postMessage(${LOOK}(self))`); return; }
    response.setHeader('content-type', 'text/html');
    if (request.url === '/strict') response.setHeader('content-security-policy', "default-src 'none'; script-src 'none'");
    response.end(request.url === '/' ? PAGE : '<!doctype html><title>local</title>');
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const site = `http://localhost:${server.address().port}`;
  const real = 'America/Toronto';
  const context = await launch(real, true);
  try {
    const worker = context.serviceWorkers()[0] || await context.waitForEvent('serviceworker');
    const id = new URL(worker.url()).host;
    const ui = await context.newPage();
    await ui.goto(`chrome-extension://${id}/options.html`);
    const send = message => ui.evaluate(value => chrome.runtime.sendMessage(value), message);
    const rule = path => ({ id:path.slice(1), label:'rule', endpoint:site + path, enabled:true, poisoning:{ organizationNames:['Sample Company'] } });
    const armed = await send({ type:'SET_CONFIG', config:{
      whitelist:['https://secret-clinic.example'], blacklist:['https://secret-block.example'],
      benjiEndpoints:[rule('/early'), rule('/chosen'), { id:'s', label:'secret-label', endpoint:'https://secret-collector.example/private', enabled:true }]
    } });
    assert.ok(armed.ok && armed.benjiDnr.ok);

    // 1. Protected from the very first line of the page, in every kind of frame.
    const page = await context.newPage();
    await page.goto(site + '/');
    const R = await page.evaluate(() => window.R);
    const shown = R.first;
    assert.notEqual(shown.zone, real);
    assert.equal(shown.platform, 'Win32');
    assert.equal(shown.cpu, 8);
    assert.ok(!/GMT-0[45]00/.test(shown.text), shown.text);
    for (const key of ['blankFrame', 'sourceFrame', 'addressFrame']) assert.deepEqual(R[key], shown, key);
    await page.waitForTimeout(500);
    assert.deepEqual(await page.evaluate(`${LOOK}(window)`), shown);
    assert.deepEqual(await page.evaluate(look => new Promise(done => {
      const url = URL.createObjectURL(new Blob([`postMessage(${look}(self))`]));
      const w = new Worker(url); URL.revokeObjectURL(url); w.onmessage = e => done(e.data);
    }), LOOK), shown, 'a worker built by the page');

    // 2. The first requests of a page wait for the user's rules instead of slipping past them.
    const deadline = Date.now() + 8000;
    while (received.filter(r => r.url === '/early').length < 3 && Date.now() < deadline) await page.waitForTimeout(100);
    assert.deepEqual(received.filter(r => r.url === '/early').map(r => r.body.toString()), Array(3).fill('{"company":"Sample Company"}'));

    // 3. Bodies: change what is understood, leave everything else byte for byte.
    const sent = await page.evaluate(async () => {
      const post = async (body, headers) => { const r = await fetch('/chosen', { method:'POST', body, headers }); return [...new Uint8Array(await r.arrayBuffer())]; };
      const text = bytes => new TextDecoder().decode(new Uint8Array(bytes));
      const form = new FormData(); form.append('company', 'Real'); form.append('file', new Blob([new Uint8Array([0, 255, 1, 254])]), 'x.bin');
      const binary = new Uint8Array([31, 139, 8, 0, 255, 0, 200]);
      const viaXhr = body => new Promise(done => { const r = new XMLHttpRequest(); r.open('POST', '/chosen'); r.responseType = 'arraybuffer'; r.onload = () => done([...new Uint8Array(r.response)]); r.send(body); });
      const slow = new XMLHttpRequest(); slow.open('POST', '/chosen', false); slow.setRequestHeader('content-type', 'application/json'); slow.send('{"company":"Real"}');
      const request = new Request('/chosen', { method:'POST', body:'{"company":"Real"}', headers:{ 'content-type':'application/json' } });
      return {
        json:text(await post('{"company":"Real"}')), params:text(await post(new URLSearchParams({ company:'Real', n:'1' }))),
        form:text(await post(form)), plain:text(await post('just words')), lines:text(await post('{"company":"Real"}\n{"n":1}\n')),
        binary:await post(binary), jsonBytes:text(await post(new TextEncoder().encode('{"company":"Real"}'))),
        xhr:text(await viaXhr('{"company":"Real"}')), xhrBlob:text(await viaXhr(new Blob(['{"company":"Real"}']))), xhrBinary:await viaXhr(binary), slow:slow.responseText,
        request:await (await fetch(request)).text(), untouched:await (await fetch('/other', { method:'POST', body:'{"company":"Real"}' })).text()
      };
    });
    for (const key of ['json', 'jsonBytes', 'xhr', 'xhrBlob', 'slow', 'request']) assert.equal(sent[key], '{"company":"Sample Company"}', key);
    assert.equal(sent.params, 'company=Sample+Company&n=1');
    assert.match(sent.form, /name="company"\r\n\r\nSample Company\r\n[\s\S]*filename="x\.bin"/);
    assert.equal(sent.plain, 'just words');
    assert.equal(sent.lines, '{"company":"Sample Company"}\n{"n":1}\n');
    assert.deepEqual(sent.binary, [31, 139, 8, 0, 255, 0, 200]);
    assert.deepEqual(sent.xhrBinary, sent.binary);
    assert.equal(sent.untouched, '{"company":"Real"}');

    // 4. The page learns nothing about the user's settings or the extension.
    const learned = await page.evaluate(async () => {
      try { await fetch('/collect', { method:'POST', body:'{"a":1}' }); } catch {}
      let stack = '';
      try { Object.getOwnPropertyDescriptor(Navigator.prototype, 'platform').get.call({}); } catch (error) { stack = error.stack; }
      let inside = '';
      try { await fetch({ toString() { inside = new Error().stack; return '/other'; } }); } catch {}
      const native = value => /\{ \[native code\] \}$/.test(Function.prototype.toString.call(value));
      return {
        seen:window.seen, stack:stack + inside, own:[...Object.getOwnPropertyNames(navigator), ...Object.getOwnPropertyNames(screen), ...Object.getOwnPropertyNames(localStorage)],
        names:Object.getOwnPropertyNames(window).filter(n => /poise|^_*pn|privateness|surface/i.test(n)),
        native:[fetch, Date, Date.now, Worker, Intl.DateTimeFormat, Function.prototype.toString, WebSocket, navigator.sendBeacon, Object.getOwnPropertyDescriptor(Navigator.prototype, 'platform').get].map(native),
        construct:(() => { try { new fetch('/other'); return 'made'; } catch (error) { return error.constructor.name; } })()
      };
    });
    assert.deepEqual(learned.seen, []);
    assert.doesNotMatch(learned.stack, /extension:|page\.js|content\.js/);
    assert.deepEqual(learned.own, []);
    assert.deepEqual(learned.names, []);
    assert.ok(learned.native.every(Boolean), JSON.stringify(learned.native));
    assert.equal(learned.construct, 'TypeError');
    assert.equal(await page.evaluate(id => fetch(`chrome-extension://${id}/manifest.json`).then(() => 'found', () => 'nothing'), id), 'nothing');

    // 5. Sites keep working: explicit zones and languages, dates, sockets.
    const works = await page.evaluate(() => {
      class Later extends Date { days(n) { return new Later(this.getTime() + n * 864e5); } }
      const canvas = document.createElement('canvas'); canvas.width = canvas.height = 40;
      const c = canvas.getContext('2d'); c.fillStyle = '#f63'; c.fillRect(0, 0, 40, 40); c.fillText('abc', 3, 20);
      const before = canvas.toDataURL(); for (let i = 0; i < 30; i++) canvas.toDataURL();
      const web = document.createElement('canvas').getContext('webgl'), info = web && web.getExtension('WEBGL_debug_renderer_info');
      return {
        utc:new Intl.DateTimeFormat('en-GB', { timeZone:'UTC', dateStyle:'short', timeStyle:'short' }).format(1766300000000),
        utcDate:new Date(1766300000000).toLocaleTimeString('en-GB', { timeZone:'UTC' }), french:new Intl.NumberFormat('fr-CA').format(1234.5),
        options:new Intl.DateTimeFormat('de', Object.create({ month:'long' })).format(0), same:new Date().constructor === Date && new Date() instanceof Date,
        later:new Later(0).days(2).toISOString(), later2:new Later(0).days(1) instanceof Later, open:[WebSocket.CONNECTING, WebSocket.OPEN, WebSocket.CLOSED],
        canvas:canvas.toDataURL() === before, hint:c.getContextAttributes().willReadFrequently, statics:[Date.length, Date.name, typeof Date(), Date.UTC(2020, 0)],
        card:info && [web.getParameter(info.UNMASKED_VENDOR_WEBGL), web.getParameter(info.UNMASKED_RENDERER_WEBGL).slice(0, 12)]
      };
    });
    assert.deepEqual(works, {
      utc:'21/12/2025, 06:53', utcDate:'06:53:20', french:'1\u00a0234,5', options:'Januar', same:true, later:'1970-01-03T00:00:00.000Z', later2:true,
      open:[0, 1, 3], canvas:true, hint:false, statics:[7, 'Date', 'string', 1577836800000], card:['Google Inc. (Intel)', 'ANGLE (Intel']
    });

    // 6. The clock, compared with the same browser really living in the zone shown.
    const battery = () => {
      const out = [], put = (...v) => out.push(v.map(String).join('|'));
      let s = 12345; const rnd = () => (s = (s * 1103515245 + 12345) % 2147483648) / 2147483648;
      for (let i = 0; i < 3000; i++) {
        const t = Math.floor((rnd() * 200 - 100) * 365.25 * 864e5) + 1.0e12 * (i % 2);
        const d = new Date(t);
        put(t, d, d.getFullYear(), d.getMonth(), d.getDate(), d.getDay(), d.getHours(), d.getMinutes(), d.getSeconds(), d.getMilliseconds(), d.getTimezoneOffset(), d.getYear());
        put(d.toDateString(), d.toTimeString(), d.toLocaleString(), d.toLocaleDateString('fr'), d.toLocaleTimeString([], { hour:'2-digit' }), d.toISOString(), JSON.stringify(d), `${d}`, d + 1, +d);
        const p = [1950 + i % 120, i % 14, i % 33, i % 25, i % 61, i % 59, i % 1000];
        put(+new Date(...p), +new Date(p[0], p[1]), +new Date(i % 99, 1, 2));
        const e = new Date(t); put(e.setHours(i % 30, 5), e.setMonth(i % 15), e.setDate(-i % 40), e.setFullYear(2000 + i % 40), e.setMinutes(99), e.setSeconds(-1), e.setMilliseconds(5), +e);
      }
      for (const text of ['2025-06-01', '2025-06-01T10:00', '2025-06-01T10:00:00', '2025-06-01T10:00:00.5Z', '2025-06-01T10:00:00-05:00', '2025', '2025-06', 'June 1, 2025', 'Jun 1 2025 10:00', '6/1/2025', '12-25-2025',
        '6/1/2025 3:04 PM', 'Sun, 01 Jun 2025 10:00:00 GMT', 'Sun, 01 Jun 2025 10:00:00 +0200', 'Jun 1 2025 10:00 PST', 'June 1, 2025 10:00 UTC', 'Sun Jun 01 2025 10:00:00 GMT-0400 (Eastern Daylight Time)', 'nonsense', '', '2025-13-45']) {
        put(text, +new Date(text), Date.parse(text), new Date(text));
      }
      const bad = new Date(NaN); put(bad, bad.getHours(), bad.getTimezoneOffset(), bad.setHours(1), bad.setFullYear(2020), +bad);
      put(new Date(new Date(5)).getTime(), +new Date(undefined), +new Date(null), +new Date(true), +new Date([2020, 1]), new Date(8.64e15), new Date(-8.64e15));
      const o = new Intl.DateTimeFormat().resolvedOptions(); put(o.timeZone, o.locale, new Intl.DateTimeFormat(undefined, { dateStyle:'full', timeStyle:'full' }).format(1766300000000));
      if (globalThis.Temporal) put(Temporal.Now.timeZoneId(), Temporal.Now.zonedDateTimeISO().timeZoneId, Temporal.Now.zonedDateTimeISO('UTC').timeZoneId);
      return out;
    };
    const clean = await context.newPage();
    const zones = new Map();
    for (let i = 0; i < 40 && zones.size < 5; i++) {
      const home = `http://site${i}.localhost:${server.address().port}/plain`;
      await clean.goto(home);
      const zone = (await clean.evaluate(`${LOOK}(window)`)).zone;
      if (!zones.has(zone)) zones.set(zone, home);
    }
    assert.equal(zones.size, 5, [...zones.keys()].join());
    let compared = 0;
    for (const [zone, home] of zones) {
      const plain = await launch(zone, false);
      try {
        const other = await plain.newPage();
        await other.goto(home); await clean.goto(home);
        const expected = await other.evaluate(battery), actual = await clean.evaluate(battery);
        const wrong = expected.map((v, i) => [v, actual[i]]).filter(([a, b]) => a !== b);
        assert.deepEqual(wrong.slice(0, 3), [], `${zone}: ${wrong.length} of ${expected.length} differ`);
        compared += expected.length;
      } finally { await plain.close(); fs.rmSync(plain.profile, { recursive:true, force:true }); }
    }

    // 7. Strict sites are covered, excepted sites never see it, pausing works at once.
    const strict = await context.newPage();
    await strict.goto(site + '/strict');
    assert.equal((await strict.evaluate(`${LOOK}(window)`)).zone, shown.zone);
    await send({ type:'ADD_TO_WHITELIST_PATHS', path:site + '/plain' });
    await clean.goto(site + '/plain');
    assert.equal((await clean.evaluate(`${LOOK}(window)`)).zone, real);
    await clean.goto(site + '/elsewhere');
    assert.equal((await clean.evaluate(`${LOOK}(window)`)).zone, shown.zone);
    await send({ type:'ADD_TO_WHITELIST', origin:site });
    await clean.goto(site + '/elsewhere');
    assert.equal((await clean.evaluate(`${LOOK}(window)`)).zone, real);
    await send({ type:'REMOVE_FROM_WHITELIST', origin:site });
    await clean.goto(site + '/elsewhere');
    assert.equal((await clean.evaluate(`${LOOK}(window)`)).zone, shown.zone);
    // Removing an exception leaves nothing behind, not even for the www address it was added from.
    await send({ type:'ADD_TO_WHITELIST', origin:'https://www.example.org' });
    await send({ type:'REMOVE_FROM_WHITELIST', origin:'https://example.org' });
    const left = (await send({ type:'GET_CONFIG' })).config;
    assert.ok(![...left.whitelist, ...left.whitelistExactHosts].some(entry => entry.includes('example.org')));
    // The time zone has its own switch, and applies without a reload.
    await send({ type:'SET_CONFIG', config:{ modules:{ timezone:false } } });
    await clean.waitForFunction(real => new Intl.DateTimeFormat().resolvedOptions().timeZone === real, real);
    assert.equal((await clean.evaluate(`${LOOK}(window)`)).platform, 'Win32');
    await send({ type:'SET_CONFIG', config:{ modules:{ timezone:true } } });
    await clean.waitForFunction(zone => new Intl.DateTimeFormat().resolvedOptions().timeZone === zone, shown.zone);
    await send({ type:'SET_CONFIG', config:{ enabled:false } });
    await clean.waitForFunction(real => new Intl.DateTimeFormat().resolvedOptions().timeZone === real, real);
    await send({ type:'SET_CONFIG', config:{ enabled:true } });
    await clean.waitForFunction(zone => new Intl.DateTimeFormat().resolvedOptions().timeZone === zone, shown.zone);

    console.log(JSON.stringify({ shownZone:shown.zone, clockZones:zones.size, clockComparisons:compared, firstLineProtected:true, framesProtected:true, startRequestsRewritten:3,
      settingsUnreadable:true, extensionAddressHidden:true, sitesKeepWorking:true }, null, 2));
  } finally {
    await context.close();
    fs.rmSync(context.profile, { recursive:true, force:true });
    server.closeAllConnections(); server.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
