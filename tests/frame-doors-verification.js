// A frame or pop-up with an address first shows an empty window, before this extension's scripts run in it.
// A page can reach that window by element, number or name, right after it exists. It must find the
// presented values there, must not overhear the two halves of the extension, and requests from the
// frame must stay protected. The ways in are not listed by hand: every method and every setter the
// browser has is tried with frames in all shapes.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { chromium } = require('playwright');

const extension = path.resolve(process.env.PRIVATENESS_EXTENSION || path.join(__dirname, '..'));
const executablePath = process.env.PRIVATENESS_BROWSER_PATH || 'C:\\Program Files\\BraveSoftware\\Brave-Browser\\Application\\brave.exe';
const LOOK = '(w => { try { return [w.navigator.hardwareConcurrency, w.navigator.platform, new w.Intl.DateTimeFormat().resolvedOptions().timeZone].join(); } catch (e) { return e.name; } })';

const DOORS = `<!doctype html><body><script>
const look = ${LOOK}, R = window.R = {}, H = window.H = []; window.own = look(window);
// What an attacker would do: listen in the empty window, greet with a word of its own, and ask with every word it hears.
window.heard = 0;
const bug = (w, where) => { const send = w.EventTarget.prototype.dispatchEvent, ask = word => {
    for (const end of ['a', 's']) w.addEventListener(word + end, e => { if (e.detail !== 'null') H.push(where + ' got: ' + e.detail.slice(0, 60)); });
    const say = () => { for (const q of [{ q:'check', url:'BLOCK/x', kind:'fetch', hasBody:true }, { q:'rewrite', url:'BLOCK/x', kind:'fetch', method:'POST', text:'a=b', type:'' }]) Reflect.apply(send, w, [new CustomEvent(word + 'q', { detail:JSON.stringify(q) })]); };
    say(); setTimeout(say, 900); };
  const own = 'evil' + H.length + where; let greeted = false;
  w.addEventListener('pn-pair', e => { heard++; ask(JSON.parse(e.detail)); if (!greeted) { greeted = true; ask(own); Reflect.apply(send, w, [new CustomEvent('pn-pair', { detail:JSON.stringify(own) })]); ask(own); } });
  w.addEventListener('pn-here', () => { heard++; if (!greeted) { greeted = true; Reflect.apply(send, w, [new CustomEvent('pn-pair', { detail:JSON.stringify(own) })]); ask(own); } });
  w.EventTarget.prototype.dispatchEvent = function (event) { if (event.type.endsWith('q') && event.detail) ask(event.type.slice(0, -1)); return Reflect.apply(send, this, arguments); }; };
const kinds = { blank() {}, srcdoc(f) { f.srcdoc = '<p>x'; }, address(f) { f.src = '/child'; } };
const doors = { contentWindow:f => f.contentWindow, contentDocument:f => f.contentDocument.defaultView, number:() => window[window.length - 1], top:() => top[top.length - 1], name:f => window[f.name] };
let n = 0; window.loads = {};
for (const [kind, make] of Object.entries(kinds)) for (const [door, open] of Object.entries(doors)) {
  const f = document.createElement('iframe'), where = kind + ' by ' + door; f.name = 'frame' + n++; make(f);
  f.addEventListener('load', () => { loads[where] = (loads[where] || 0) + 1; });
  document.body.append(f); const w = open(f); R[where] = look(w); if (kind !== 'blank') bug(w, where);
}
for (const [tag, key] of [['object', 'data'], ['embed', 'src'], ['frame', 'src']]) {
  const e = document.createElement(tag), count = window.length; e.setAttribute(key, '/child'); if (tag !== 'frame') e.type = 'text/html';
  const into = tag === 'frame' ? document.body.appendChild(document.createElement('frameset')) : document.body; into.append(e);
  if (window.length > count) R[tag] = look(window[window.length - 1]);
}
document.write('<iframe src="/child"></iframe><script>R["document.write"] = look(window[window.length - 1])<\\/script>');
</script><iframe src="/child"></iframe><script>R.parser = look(window[window.length - 1]);
const pop = (where, w) => { R[where] = look(w); if (w) bug(w, where); };
pop('pop-up', open('/child')); open('/child', 'named'); pop('pop-up by name', open('', 'named')); pop('pop-up, blank', open(''));
</script>`;

const EVERY = `<!doctype html><body><p id="here"></p><script>
const look = ${LOOK}, own = look(window), found = window.found = {}; window.ways = 0;
const reach = Object.getOwnPropertyDescriptor(window, 'length').get, count = () => Reflect.apply(reach, window, []);
const frame = () => { const f = document.createElement('iframe'); f.src = '/child'; return f; };
const inside = tag => { const e = document.createElement(tag); e.append(frame()); return e; };
const text = '<iframe src="/child"></iframe>';
const values = [() => [frame()], () => [text], () => ['beforeend', frame()], () => ['beforeend', text], () => ['afterend', text], () => [frame(), null],
  () => { const f = document.createDocumentFragment(); f.append(frame()); return [f]; }, () => ['insertHTML', false, text], () => [inside('option')], () => [inside('tbody')], () => [inside('caption')], () => [inside('thead')], () => [inside('tfoot')], () => [inside('body')], () => [inside('div'), null]];
const place = tag => { const e = document.createElement(tag); document.getElementById('here').append(e); return e; };
// One of everything a page can get hold of. Each method and setter is tried once, on the first thing that has it.
const things = [
  () => { const div = place('div'); div.append('x', document.createElement('b')); div.contentEditable = 'true'; return div; },
  () => place('div').appendChild(document.createTextNode('x')), () => place('table'), () => { const s = place('select'); s.append(document.createElement('option')); return s; },
  () => { const s = place('select'); s.append(document.createElement('option')); return s.options; }, () => { const r = document.createRange(), b = place('b'); b.append('x'); r.selectNodeContents(b); return r; },
  () => place('section').attachShadow({ mode:'open' }), () => { const div = place('div'); div.append('x'); div.contentEditable = 'true'; div.focus(); getSelection().selectAllChildren(div); return document; },
  () => getSelection(), () => document.body, () => place('template'), () => place('dialog'), () => place('textarea'), () => place('slot'), () => place('details'), () => place('svg')];
const skip = /^(constructor|open|close|print|alert|confirm|prompt|stop|write|writeln|remove|location|cookie|domain|designMode|.*[Ff]ull[Ss]creen.*|showModal|requestPointerLock|startViewTransition|requestClose|click|submit|reload)$/;
const names = [], seen = new Set();
things.forEach((make, at) => { for (let proto = Object.getPrototypeOf(make()); proto && proto !== Object.prototype && !seen.has(proto); proto = Object.getPrototypeOf(proto)) { seen.add(proto);
  for (const [name, d] of Object.entries(Object.getOwnPropertyDescriptors(proto))) if (!skip.test(name) && (typeof d.value === 'function' || d.set)) names.push([at, name]); } });
names.push([4, '0']);
for (const [at, name] of names) for (const make of values) {
  document.getElementById('here')?.replaceChildren();
  if (!document.getElementById('here')) { if (!document.body) document.documentElement.append(document.createElement('body')); const p = document.createElement('p'); p.id = 'here'; document.body.append(p); }
  let thing, args; try { thing = things[at](); args = make(); } catch { continue; }
  const before = count(); ways++;
  try { if (typeof thing[name] === 'function') thing[name](...args); else if (args.length === 1) thing[name] = args[0]; else continue; } catch {}
  if (count() > before) found[thing.constructor.name + '.' + name] = look(window[count() - 1]);
  if (count() > 0) document.querySelectorAll('iframe').forEach(f => f.remove());
}
window.own = own;
</script>`;

(async () => {
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'pn-doors-')), hits = [];
  const server = http.createServer((request, response) => {
    if (request.url.startsWith('/collect')) hits.push(request.url);
    response.setHeader('content-type', 'text/html');
    response.end({ '/doors':DOORS.replaceAll('BLOCK', `http://127.0.0.1:${server.address().port}`), '/every':EVERY }[request.url] || '<!doctype html><title>child</title><p>child');
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const site = `http://localhost:${server.address().port}`, block = `http://127.0.0.1:${server.address().port}`;
  const context = await chromium.launchPersistentContext(path.join(work, 'profile'), {
    executablePath, headless:true, env:{ ...process.env, TZ:'America/Toronto' },
    args:['--disable-popup-blocking', `--disable-extensions-except=${extension}`, `--load-extension=${extension}`]
  });
  const wrong = [];
  const check = (good, what) => { console.log(`${good ? 'ok   ' : 'BAD  '}${what}`); if (!good) wrong.push(what); };
  const shown = value => /^8,Win32,/.test(value) && !value.endsWith('America/Toronto');
  try {
    const worker = context.serviceWorkers()[0] || await context.waitForEvent('serviceworker');
    const settings = await context.newPage();
    await settings.goto(`chrome-extension://${new URL(worker.url()).host}/options.html`);
    await settings.evaluate(blacklist => chrome.runtime.sendMessage({ type:'SET_CONFIG', config:{ blacklist, loggingEnabled:true } }), [block]);
    for (let i = 0; i < 50 && !(await worker.evaluate(() => chrome.scripting.getRegisteredContentScripts())).length; i++) await new Promise(resolve => setTimeout(resolve, 100));
    const page = await context.newPage();
    await page.goto(`${site}/doors`);
    await page.waitForTimeout(2000);
    const { own, R, H, loads, heard } = await page.evaluate(() => ({ own:window.own, R:window.R, H:window.H, loads:window.loads, heard:window.heard }));
    for (const [where, value] of Object.entries(R)) check(shown(value) && value === own, `${where}: ${value}`);
    const frames = H.filter(line => !line.startsWith('pop-up'));
    check(frames.length === 0, `an eavesdropper in the frames heard ${heard} greetings and got ${frames.length} answers${frames.length ? ': ' + frames.slice(0, 4).join('; ') : ''}`);
    console.log(`     in pop-ups it got ${H.length - frames.length}`);
    check(Object.values(loads).every(times => times === 1), `each frame loads once (${[...new Set(Object.values(loads))]})`);
    await settings.evaluate(() => chrome.runtime.sendMessage({ type:'CLEAR_ACTIVITY_LOGS' }));
    // The frames afterwards: the values stay, and a request to a listed address is not sent as it is
    const later = await page.evaluate(`(async () => { const look = ${LOOK}, out = []; for (const f of document.querySelectorAll('iframe[name]')) {
      const send = () => f.contentWindow.fetch('${block}/collect/' + f.name, { method:'POST', body:'email=ann@example.org' }).then(() => 'sent', () => 'refused');
      out.push([f.name, f.contentDocument.title, look(f.contentWindow), await send()]); } return out; })()`);
    check(later.length === 15 && later.every(([, , value]) => value === own), `${later.length} frames, loaded: ${[...new Set(later.map(l => l[2]))]}`);
    check(later.filter(l => l[1] === 'child').length === 5, 'the pages in them have arrived');
    let touched = new Set();
    for (let i = 0; i < 25 && touched.size < 15; i++) { await new Promise(resolve => setTimeout(resolve, 200));
      touched = new Set(JSON.stringify(await settings.evaluate(() => chrome.runtime.sendMessage({ type:'GET_LOGS' }))).match(/collect\/frame\d+/g)); }
    check(touched.size === 15 && hits.length === 0, `requests to a listed address are handled in ${touched.size} of 15 frames, ${hits.length} arrive as they were`);
    // Every method and setter
    const every = await context.newPage();
    await every.goto(`${site}/every`);
    const { found, ways } = await every.evaluate(() => ({ found:window.found, ways:window.ways }));
    // Writing select.options[0] cannot be intercepted by anyone. That one way stays open until the page's script pauses; see README.md, Known limits.
    const open = Object.entries(found).filter(([name, value]) => !shown(value) && name !== 'HTMLOptionsCollection.0');
    check(Object.keys(found).length > 20 && open.length === 0, `${ways} tries, ${Object.keys(found).length} ways to insert a frame, ${open.length} show real values${open.length ? ': ' + open.map(([name]) => name).join(' ') : ''}`);
  } finally { await context.close(); server.close(); fs.rmSync(work, { recursive:true, force:true }); }
  assert.deepEqual(wrong, []);
})().catch(error => { console.error(error.message.split('\n')[0]); process.exitCode = 1; });
