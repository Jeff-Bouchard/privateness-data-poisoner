// Workers, shared workers, service workers and sound worklets, also from inside each other. None may show this
// computer's real values, and a worker's script must not notice that it was started differently.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { chromium } = require('playwright');

const extension = path.resolve(process.env.PRIVATENESS_EXTENSION || path.join(__dirname, '..'));
const executablePath = process.env.PRIVATENESS_BROWSER_PATH || 'C:\\Program Files\\BraveSoftware\\Brave-Browser\\Application\\brave.exe';
const see = `(()=>{const n=globalThis.navigator;return [n?.hardwareConcurrency,n?.platform,Intl.DateTimeFormat().resolvedOptions().timeZone,new Date(1.7e12).getTimezoneOffset()].join()})()`;
const notes = `(async()=>{const out={},say=async(k,f)=>{try{out[k]=await f()}catch(e){out[k]=e.name}};
await say('location',()=>[location.href,location.pathname,location.search,location.origin,String(location),origin].join(' '));
await say('fetch',async()=>(await fetch('data.txt')).text());await say('fetch from the root',async()=>(await fetch('/d/data.txt')).text());
await say('Request',()=>new Request('data.txt').url);await say('URL',()=>new URL('data.txt',location).href);
await say('XHR',()=>new Promise((r,j)=>{const x=new XMLHttpRequest;x.open('GET','data.txt');x.onload=()=>r(x.responseText);x.onerror=j;x.send()}));
await say('import()',async()=>(await import('./part.js')).where);
await say('cache',async()=>{const c=await caches.open('t');await c.add('data.txt');const r=await (await c.match('data.txt')).text();return r+(await c.keys())[0].url});
await say('EventSource',()=>new EventSource('data.txt').url);await say('name',()=>self.name);await say('text',()=>[fetch,Worker,Request].map(String).join().replace(/\\s+/g,' '));
await say('bad address',()=>fetch('http://['));await say('keys',()=>Object.keys(self).filter(k=>/pn|priv|surface|doors/i.test(k)).join());return out})()`;
const files = {
  '/d/w.js': `postMessage(${see})`, '/d/m.js': `import {early} from './part.js';postMessage([early,${see}])`,
  '/d/part.js': `export const early=${see};export const where=import.meta.url`,
  '/d/s.js': `let n=0;onconnect=e=>e.ports[0].postMessage([++n,${see}])`, '/d/sm.js': `import {early} from './part.js';onconnect=e=>e.ports[0].postMessage([1,early])`,
  '/d/sw.js': `onmessage=e=>e.source.postMessage(${see});oninstall=()=>skipWaiting();onactivate=e=>e.waitUntil(clients.claim())`,
  '/d/notes.js': `importScripts('more.js');${notes}.then(o=>postMessage({...o,imported:self.more}))`, '/d/more.js': 'self.more=1',
  '/d/notes-module.js': `import './part.js';${notes}.then(o=>postMessage({...o,meta:import.meta.url}))`,
  '/d/echo.js': `onmessage=e=>postMessage([e.data.n,e.data.b?.byteLength])`, '/d/fails.js': `throw new Error('mine')`,
  '/d/nest.js': `const out=[],w=(u,o)=>new Promise(r=>{const k=new Worker(u,o);k.onmessage=e=>r(e.data);k.onerror=()=>r('error')});(async()=>{out.push(await w('w.js'),await w('m.js',{type:'module'}),await w(URL.createObjectURL(new Blob([${JSON.stringify(`postMessage(${see})`)}]))));postMessage(out)})()`,
  '/d/sound.js': `const z=${see};registerProcessor('p',class extends AudioWorkletProcessor{constructor(){super();this.port.postMessage(z)}process(){return false}})`
};
const visit = async (executable, args) => {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'pn-worker-'));
  const context = await chromium.launchPersistentContext(profile, { executablePath:executable, headless:true, args });
  return { context, close:async () => { await context.close(); fs.rmSync(profile, { recursive:true, force:true }); } };
};
(async () => {
  const wrong = [], check = (good, what) => { console.log(`${good ? 'ok   ' : 'BAD  '}${what}`); if (!good) wrong.push(what); };
  const server = http.createServer((request, response) => {
    const at = request.url.split('?')[0];
    if (files[at]) { response.setHeader('content-type', 'text/javascript'); response.setHeader('service-worker-allowed', '/'); return response.end(files[at]); }
    if (at === '/d/data.txt') return response.end('data');
    if (at.startsWith('/d/')) { response.statusCode = 404; return response.end(); }
    response.setHeader('content-type', 'text/html');
    if (at === '/closed') response.setHeader('content-security-policy', "script-src 'self' 'unsafe-inline' 'unsafe-eval'; worker-src 'self'");
    if (at === '/strict') response.setHeader('content-security-policy', "script-src 'nonce-a' 'strict-dynamic' 'unsafe-eval'");
    response.end('<!doctype html><title>x</title><body>');
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const site = `http://localhost:${server.address().port}`;
  const work = page => page.evaluate(async see => {
    const soon = (promise, ms = 3000) => Promise.race([promise, new Promise(done => setTimeout(() => done('no answer'), ms))]);
    const say = (make, send) => soon(new Promise(done => { let w; try { w = make(); } catch (e) { return done(e.name); } const port = w.port || w; port.onmessage = e => done(e.data); w.onerror = e => { e.preventDefault(); done(`error ${e.constructor.name} ${e.message ? e.message.replace(/^Uncaught /, '').slice(0, 11) : ''}`); }; send?.(port); }));
    const blob = (text, type) => URL.createObjectURL(new Blob([text], { type })), mine = `postMessage(${see})`;
    const o = { values:{}, same:{} }, v = o.values, s = o.same;
    v.page = eval(see);
    v['from its own text'] = await say(() => new Worker(blob(mine)));
    v['from its own text, revoked at once'] = await say(() => { const u = blob(mine), w = new Worker(u); URL.revokeObjectURL(u); return w; });
    v['from its own text, a module that imports'] = await say(() => new Worker(blob(`import {early} from '${location.origin}/d/part.js';postMessage(early)`, 'text/javascript'), { type:'module' }));
    v['own text of unknown type'] = await say(() => new Worker(blob(mine, 'application/octet-stream')));
    v['data address'] = await say(() => new Worker('data:text/javascript,' + encodeURIComponent(mine)));
    v['data address, base64'] = await say(() => new Worker('data:text/javascript;base64,' + btoa(mine)));
    v['data address, module'] = await say(() => new Worker('data:text/javascript,' + encodeURIComponent(mine), { type:'module' }));
    v['from an address'] = await say(() => new Worker('/d/w.js'));
    v['from a URL object'] = await say(() => new Worker(new URL('/d/w.js', location)));
    v['subclass'] = await say(() => new (class extends Worker {})('/d/w.js'));
    v['module'] = String(await say(() => new Worker('/d/m.js', { type:'module' })));
    v['workers in a worker'] = String(await say(() => new Worker('/d/nest.js')));
    const frame = document.body.appendChild(document.createElement('iframe'));
    v['of a new frame'] = await say(() => new window[window.length - 1].Worker(location.origin + '/d/w.js'));
    v['shared'] = String(await say(() => new SharedWorker('/d/s.js')));
    v['shared, module'] = String(await say(() => new SharedWorker('/d/sm.js', { type:'module' })));
    v['shared, own text'] = String(await say(() => new SharedWorker(blob(`onconnect=e=>e.ports[0].postMessage(${see})`))));
    const sound = async () => { const a = new OfflineAudioContext(1, 128, 44100); await a.audioWorklet.addModule('/d/sound.js'); const n = new AudioWorkletNode(a, 'p'); return new Promise(done => { n.port.onmessage = e => done(e.data); a.startRendering(); }); };
    v['sound worklet'] = await soon(sound().catch(e => e.name));
    v['service'] = await soon((async () => { try { const r = await navigator.serviceWorker.register('/d/sw.js', { scope:'/' }); await navigator.serviceWorker.ready; return await new Promise(done => { navigator.serviceWorker.onmessage = e => done(e.data); (r.active || r.waiting || r.installing).postMessage(1); }); } catch (e) { return e.name; } })());
    // A page that bends the browser's own functions, each in a frame of its own, to get past the preparation
    const bend = {
      'an address that changes': w => { let n = 0; return [{ toString: () => (n++ ? location.origin + '/d/w.js' : 'http://[') }]; },
      'a type that changes': w => { let n = 0; return [location.origin + '/d/w.js', { get type() { return n++ ? 'classic' : 'module'; } }]; },
      'own origin replaced': w => { Object.defineProperty(w, 'origin', { value:'x', configurable:true }); },
      'URL.origin': w => { Object.defineProperty(w.URL.prototype, 'origin', { get:() => 'x' }); },
      'URL.href': w => { Object.defineProperty(w.URL.prototype, 'href', { get:() => '' }); },
      'URL.protocol': w => { Object.defineProperty(w.URL.prototype, 'protocol', { get:() => 'x:' }); },
      'array walk': w => { w.Array.prototype[Symbol.iterator] = function* () { yield `postMessage(${see})`; }; },
      'array walk, next': w => { const p = Object.getPrototypeOf(new w.Array()[Symbol.iterator]()); let n = 0; p.next = () => (n++ % 2 ? { done:true } : { done:false, value:`postMessage(${see})` }); },
      'regular expressions': w => { w.RegExp.prototype.exec = () => null; w.RegExp.prototype.test = () => false; },
      'texts': w => { for (const k of ['split', 'replace', 'startsWith', 'slice', 'match']) w.String.prototype[k] = () => ''; },
      'baseURI': w => { Object.defineProperty(w.Node.prototype, 'baseURI', { get:() => 'x' }); return ['/d/w.js']; },
      'Reflect and JSON': w => { w.Reflect.construct = w.Reflect.apply = () => {}; w.JSON.stringify = () => '""'; },
      'Function.toString': w => { w.Function.prototype.toString = () => '()=>{}'; },
      'Object.prototype': w => { for (const k of ['persona', 'off', 'mode']) w.Object.prototype[k] = { timezone:true, navigatorClamp:true }; w.Object.prototype.type = 'module'; },
      'the constructor of the prototype': w => { w.Worker = w.Worker.prototype.constructor; }
    };
    for (const [name, change] of Object.entries(bend)) {
      const f = document.createElement('iframe'); f.src = '/empty'; await new Promise(done => { f.onload = done; document.body.append(f); });
      const w = f.contentWindow;
      v[`bent, ${name}`] = String(await say(() => { const args = change(w) || [location.origin + '/d/w.js']; return new w.Worker(...args); }).then(r => r === 'no answer' ? 'error, no answer' : r));
      f.remove();
    }
    s.script = await say(() => new Worker('/d/notes.js?q=1', { name:'mine' }));
    s.module = await say(() => new Worker('/d/notes-module.js?q=1', { type:'module', name:'mine' }));
    s['message with a buffer, sent at once'] = await say(() => new Worker('/d/echo.js'), w => { const b = new ArrayBuffer(8); w.postMessage({ n:1, b }, [b]); });
    s['the same for a module'] = await say(() => new Worker('/d/echo.js', { type:'module' }), w => w.postMessage({ n:2 }));
    s['error in the script'] = await say(() => new Worker('/d/fails.js'));
    s['another site'] = await say(() => new Worker('http://127.0.0.1:1/w.js'));
    s['bad address'] = await say(() => new Worker('http://['));
    s['no address'] = await say(() => new Worker());
    s['without new'] = (() => { try { Worker('/d/w.js'); } catch (e) { return e.name; } })();
    s['shared twice'] = [await say(() => new SharedWorker('/d/s.js', 'twice')), await say(() => new SharedWorker('/d/s.js', 'twice'))].map(a => a[0]).join();
    s['text'] = [Worker, SharedWorker, Worklet.prototype.addModule, ServiceWorkerContainer.prototype.register].map(f => `${f} ${f.name} ${f.length}`).join();
    s['kind'] = (() => { const w = new Worker('/d/echo.js'), good = w instanceof Worker && w.constructor === Worker; w.terminate(); return good; })();
    return o;
  }, see);
  const plain = await visit(executablePath, []), without = await plain.context.newPage();
  await without.goto(`${site}/`);
  const before = await work(without);
  await plain.close();
  const covered = await visit(executablePath, [`--disable-extensions-except=${extension}`, `--load-extension=${extension}`]);
  try {
    if (!covered.context.serviceWorkers().length) await covered.context.waitForEvent('serviceworker');
    await wait(1500);
    const [realCores, realSystem, realZone] = before.values.page.split(',');
    for (const where of ['/', '/strict', '/closed']) {
      const page = await covered.context.newPage();
      await page.goto(site + where);
      const { values, same } = await work(page), [cores, system, zone, offset] = values.page.split(',');
      check(system === 'Win32' && system !== realSystem && zone !== realZone && realCores !== cores, `page ${where}: ${values.page}`);
      for (const [name, value] of Object.entries(values)) {
        if (name === 'page') continue;
        const real = value.includes(realSystem) || value.includes(realZone);
        const shown = value.includes(`${zone},${offset}`), refused = /^(error|SecurityError|SyntaxError|AbortError|NetworkError)/.test(value);
        // The service worker is not started. On the page that forbids own text, workers are not either.
        check(!real && (name === 'service' ? refused : where === '/closed' || name.startsWith('bent') ? shown || refused : shown), `  ${name}: ${value}`);
      }
      if (where === '/') for (const [name, value] of Object.entries(same)) {
        if (value && typeof value === 'object' && !Array.isArray(value)) for (const [key, one] of Object.entries(value))
          check(String(one) === String(before.same[name][key]), `same as without: ${name}, ${key}: ${String(one).slice(0, 90)}${String(one) === String(before.same[name][key]) ? '' : `  <>  ${before.same[name][key]}`}`);
        else check(String(value) === String(before.same[name]), `same as without: ${name}: ${String(value).slice(0, 90)}${String(value) === String(before.same[name]) ? '' : `  <>  ${before.same[name]}`}`);
      }
      await page.close();
    }
  } finally { await covered.close(); server.close(); }
  assert.deepEqual(wrong, []);
  process.exit(0);
})().catch(error => { console.error(error.message.split('\n').slice(0, 3).join(' ')); process.exit(1); });
function wait(ms) { return new Promise(resolve => setTimeout(resolve, ms)); }
