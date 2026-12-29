// On a slow or busy computer the user's rules reach a new page late, or a request for them fails at first.
// Until they are here, nothing that could carry data may leave the page as it is, however long it takes.
// The copy under test differs in one place: the service worker answers late, and fails twice before that.
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { chromium } = require('playwright');

const source = path.resolve(process.env.PRIVATENESS_EXTENSION || path.join(__dirname, '..'));
const executablePath = process.env.PRIVATENESS_BROWSER_PATH || 'C:\\Program Files\\BraveSoftware\\Brave-Browser\\Application\\brave.exe';
const PAGE = `<!doctype html><script>
const body = '{"company":"Real"}', type = 'application/json', headers = { 'content-type':type }; window.T = performance.now();
const go = w => {
  w.fetch('/early?fetch', { method:'POST', headers, body }).catch(() => {});
  const x = new w.XMLHttpRequest(); x.open('POST', '/early?xhr'); x.setRequestHeader('content-type', type); x.send(body);
  const b = new w.XMLHttpRequest(); b.open('POST', '/early?blob'); b.setRequestHeader('content-type', type); b.send(new Blob([body], { type }));
  w.navigator.sendBeacon('/early?beacon', new Blob([body], { type }));
  const s = new w.XMLHttpRequest(); s.open('POST', '/early?sync', false); s.setRequestHeader('content-type', type);
  try { s.send(body); (window.sync ??= []).push('sent'); } catch (e) { (window.sync ??= []).push(e.name); }
  const ws = new w.WebSocket('ws://' + location.host + '/collect'); ws.onopen = () => { ws.send('{"email":"ann@real.example","n":1}'); ws.send(new Uint8Array([7])); ws.send('{"email":"ann@real.example","n":2}'); };
};
go(window);
const f = document.createElement('iframe'); f.src = '/child'; document.documentElement.append(f); go(window[0]);
</script><body>page`;

(async () => {
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'pn-late-')), got = [], socket = [];
  const extension = path.join(work, 'extension');
  for (const file of fs.readFileSync(path.join(source, 'qa/runtime-files.txt'), 'utf8').trim().split(/\r?\n/)) {
    fs.mkdirSync(path.dirname(path.join(extension, file)), { recursive:true });
    fs.copyFileSync(path.join(source, file), path.join(extension, file));
  }
  const LATE = 4000, answer = 'sendResponse(await pagePolicy(sender));', file = path.join(extension, 'service_worker.js'), text = fs.readFileSync(file, 'utf8');
  assert.equal(text.split(answer).length, 2);
  fs.writeFileSync(file, text.replace(answer, `if (/^http/.test(sender.url)) { const n = globalThis.asked = (globalThis.asked || 0) + 1; if (n <= 2) throw new Error('not now'); await new Promise(resolve => setTimeout(resolve, ${LATE})); } ${answer}`));
  const server = http.createServer((request, response) => {
    if (request.method === 'POST') { let body = ''; request.on('data', part => body += part); request.on('end', () => { got.push([request.url.split('?')[1], body, Date.now()]); response.end('{}'); }); return; }
    response.setHeader('content-type', 'text/html'); response.end(request.url === '/' ? PAGE : '<title>child</title>');
  });
  server.on('upgrade', (request, connection) => {
    connection.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ' + crypto.createHash('sha1').update(request.headers['sec-websocket-key'] + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64') + '\r\n\r\n');
    const mine = []; socket.push(mine);
    let rest = Buffer.alloc(0);
    connection.on('error', () => {});
    connection.on('data', data => { rest = Buffer.concat([rest, data]);
      while (rest.length >= 6) { const size = rest[1] & 127; if (rest.length < 6 + size) return; const key = rest.subarray(2, 6), out = Buffer.from(rest.subarray(6, 6 + size).map((v, i) => v ^ key[i % 4])); mine.push((rest[0] & 15) === 1 ? out.toString() : [...out].join()); rest = rest.subarray(6 + size); } });
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const site = `http://localhost:${server.address().port}`, wrong = [];
  const check = (good, what) => { console.log(`${good ? 'ok   ' : 'BAD  '}${what}`); if (!good) wrong.push(what); };
  const context = await chromium.launchPersistentContext(path.join(work, 'profile'), { executablePath, headless:true, args:[`--disable-extensions-except=${extension}`, `--load-extension=${extension}`] });
  try {
    const worker = context.serviceWorkers()[0] || await context.waitForEvent('serviceworker');
    const settings = await context.newPage();
    await settings.goto(`chrome-extension://${new URL(worker.url()).host}/options.html`);
    const rule = (endpoint, id) => ({ id, label:id, endpoint, enabled:true, poisoning:{ organizationNames:['Sample Company'] } });
    await settings.evaluate(benjiEndpoints => chrome.runtime.sendMessage({ type:'SET_CONFIG', config:{ benjiEndpoints } }), [rule(site + '/early', 'web')]);
    for (let i = 0; i < 50 && !(await worker.evaluate(() => chrome.scripting.getRegisteredContentScripts())).length; i++) await new Promise(resolve => setTimeout(resolve, 100));
    const page = await context.newPage(), start = Date.now();
    await page.goto(`${site}/`);
    await page.waitForTimeout(LATE + 3000);
    const sync = await page.evaluate(() => window.sync);
    check(got.every(([, body]) => !body.includes('Real')) && socket.flat().every(text => !text.includes('ann@real')), 'no real value left the page');
    check(got.every(([, , at]) => at - start > LATE), `nothing left before the rules came (${got.length ? Math.min(...got.map(g => g[2] - start)) : '-'} ms)`);
    for (const kind of ['fetch', 'xhr', 'blob', 'beacon']) { const bodies = got.filter(([k]) => k === kind).map(g => g[1]); check(bodies.length === 2 && bodies.every(b => b === '{"company":"Sample Company"}'), `${kind}, page and frame, with the presented value: ${bodies}`); }
    check(!got.some(([kind]) => kind === 'sync') && sync.length === 2 && sync.every(s => s === 'NetworkError'), `a request that cannot wait fails: ${sync}`);
    check(socket.length === 2 && socket.every(list => list.length === 3 && list[1] === '7' && /"n":1/.test(list[0]) && /"n":2/.test(list[2])), `web socket, in order: ${JSON.stringify(socket)}`);
  } finally { await context.close(); server.close(); fs.rmSync(work, { recursive:true, force:true }); }
  assert.deepEqual(wrong, []);
  process.exit(0);
})().catch(error => { console.error(error.message.split('\n')[0]); process.exit(1); });
