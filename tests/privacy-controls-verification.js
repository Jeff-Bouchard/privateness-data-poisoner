// Offline browser regression. All changes stay in a disposable browser profile.
const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const path = require('node:path');
const os = require('node:os');
const fs = require('node:fs');
const http = require('node:http');

(async () => {
  const extension = path.resolve(__dirname, '..');
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'pn-check-'));
  let context;
  const server = http.createServer((req, res) => {
    if (req.method === 'POST') {
      let data = '';
      req.on('data', chunk => { data += chunk; });
      req.on('end', () => res.end(data));
      return;
    }
    res.setHeader('Content-Type', 'text/html');
    res.setHeader('Content-Security-Policy', "script-src 'none'");
    res.end('<!doctype html><title>Local page</title><p>Local test</p>');
  });
  try {
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    const site = 'http://127.0.0.1:' + server.address().port;
    context = await chromium.launchPersistentContext(profile, {
      executablePath: process.env.PRIVATENESS_BROWSER_PATH || 'C:\\Program Files\\BraveSoftware\\Brave-Browser\\Application\\brave.exe',
      headless: true,
      args:['--disable-extensions-except=' + extension, '--load-extension=' + extension]
    });
    context.setDefaultTimeout(10000);
    const worker = context.serviceWorkers()[0] || await context.waitForEvent('serviceworker');
    const ui = await context.newPage();
    const errors = [];
    ui.on('pageerror', error => errors.push(error.message));
    const url = new URL('options.html',worker.url()).href;
    await ui.goto(url);
    await ui.locator('#emercoinPasswordState').filter({hasText:'password stored'}).waitFor({state:'attached'});
    const send = msg => ui.evaluate(value => chrome.runtime.sendMessage(value),msg);
    const config = async () => (await send({type:'GET_CONFIG'})).config;
    const patch = async change => {
      const response = await send({type:'SET_CONFIG',config:change});
      assert.ok(response.ok && response.benjiDnr.ok,JSON.stringify(response.benjiDnr));
    };
    const click = async selector => {
      await ui.locator(selector).click();
      await ui.locator(selector + ':enabled').waitFor({state:'attached'});
    };
    const node = 'alolm3irhynbe2whvh2aewj3d7qzw4upjg2r7f3gllomxxdacgafe.skynet';
    const endpoint = site + '/chosen';
    const binding = {id:'bound',endpoint,label:'private marker',poisoning:{organizationNames:['Sample Company']}};
    await patch({suite:{meshAddress:node},emercoinNvs:{localRpcUser:'local-test-name'},benjiEndpoints:[binding]});
    assert.equal((await config()).loggingEnabled,false);
    assert.equal(await ui.locator('#loggingActions').isVisible(),false);
    const page = await context.newPage();
    await page.addInitScript(() => {
      window.broadcast = [];
      window.addEventListener('__MAX_POISE_CFG_UPDATE',ev => window.broadcast.push(ev.detail));
      window.addEventListener('__POISE_POISONED',ev => window.broadcast.push(ev.detail));
    });
    await page.goto(site);
    await page.waitForFunction(() => navigator.platform === 'Win32' && navigator.hardwareConcurrency === 8);
    const transmit = route => page.evaluate(async route => {
      const request = new Request(route,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({company:'Local original'})});
      return (await (await fetch(request)).json()).company;
    },route);
    assert.equal(await transmit('/chosen?x=1'),'Sample Company');
    assert.equal(await transmit('/chosen/child'),'Local original');
    assert.equal(await transmit('/Chosen'),'Local original');
    assert.equal(await transmit('/normal'),'Local original');
    assert.equal(await page.evaluate(() => typeof Date()), 'string');
    assert.equal((await send({type:'GET_RECENT'})).logs.length,0);
    assert.equal(await page.locator('#__MAX_POISE_DATA, [data-cfg], [data-key]').count(),0);
    assert.ok(!(await page.content()).includes(node));
    await click('#toggleActivityLogging');
    assert.equal((await config()).loggingEnabled,true);
    assert.equal(await ui.locator('#loggingActions').isVisible(),true);
    await click('#viewActivityLogs');
    assert.equal(await ui.locator('#loggedActivityContent').isVisible(),true);
    await page.waitForFunction(async () => {
      await fetch('/chosen', {method:'POST', headers:{'Content-Type':'application/json'}, body:'{"company":"sample"}'});
      return true;
    });
    await ui.waitForFunction(async () => (await chrome.runtime.sendMessage({type:'GET_RECENT'})).logs.some(item => item.comparisonId));
    assert.deepEqual(await page.evaluate(() => window.broadcast),[]);
    const unchanged = await page.evaluate(async () => {
      const result = await fetch('/chosen',{method:'POST',headers:{'Content-Type':'application/json'},body:'{"count":42}'});
      return result.json();
    });
    assert.deepEqual(unchanged,{count:42});
    await ui.waitForFunction(async () => (await chrome.runtime.sendMessage({type:'GET_RECENT'})).logs.some(item => item.action === 'unchanged' && !item.comparisonId));
    await click('#clearActivityLogs');
    const assertClear = async () => {
      assert.equal((await send({type:'GET_STATS'})).threats,0);
      assert.equal((await send({type:'GET_RECENT'})).logs.length,0);
      assert.deepEqual(await ui.evaluate(async () => Object.keys(await chrome.storage.session.get(null)).filter(k => /^(comparison:|ephemeral_)/.test(k))),[]);
    };
    await assertClear();
    await ui.locator('#advancedTools > summary').click();
    assert.equal(await ui.locator('#masterPassword').count(),0);
    await ui.locator('#audioNoise').uncheck();
    await click('#save');
    await ui.waitForFunction(async () => !(await chrome.runtime.sendMessage({type:'GET_CONFIG'})).config.modules.audioNoise);
    await click('#auditToggle');
    assert.equal((await config()).auditMode,true);
    await page.waitForFunction(async () => {
      const r = await fetch('/chosen',{method:'POST',headers:{'Content-Type':'application/json'},body:'{"company":"preserve"}'});
      return (await r.json()).company === 'preserve';
    });
    await click('#toggleActivityLogging');
    assert.equal((await config()).auditMode,false);
    assert.equal((await config()).loggingEnabled,false);
    await assertClear();
    await click('#benji');
    assert.equal((await config()).enabled,false);
    assert.deepEqual(await ui.evaluate(() => chrome.declarativeNetRequest.getEnabledRulesets()),[]);
    await page.waitForFunction(async () => (await (await fetch('/chosen',{method:'POST',body:'{"company":"unmodified"}'})).json()).company === 'unmodified');
    await click('#benji');
    await page.waitForFunction(async () => (await (await fetch('/chosen',{method:'POST',headers:{'Content-Type':'application/json'},body:'{"company":"original"}'})).json()).company === 'Sample Company');
    const down = ui.waitForEvent('download');
    await ui.locator('#exportConfig').click();
    const file = path.join(profile,'settings.json');
    await (await down).saveAs(file);
    const exported = JSON.parse(fs.readFileSync(file,'utf8'));
    assert.equal(exported.mode,'strict');
    for (const key of ['suite','emercoinNvs','loggingEnabled','auditMode','benjiEndpoints']) assert.ok(!(key in exported));
    await ui.locator('#configImportFile').setInputFiles({name:'old.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify({
      ...exported,mode:'moderate',benjiEndpoints:[],loggingEnabled:true,enabled:false,suite:{meshAddress:''},emercoinNvs:{localRpcUser:'changed'}
    }))});
    await ui.locator('#status').filter({hasText:'Settings imported'}).waitFor({state:'attached'});
    const after = await config();
    assert.equal(after.mode,'moderate');
    assert.equal(after.benjiEndpoints[0].endpoint,endpoint);
    assert.equal(after.suite.meshAddress,node);
    assert.equal(after.emercoinNvs.localRpcUser,'local-test-name');
    assert.equal(after.enabled,true);
    assert.equal(after.loggingEnabled,false);
    assert.equal(await ui.locator('input[id^="wd_"]:checked').count(),0);
    assert.equal(await ui.locator('#wd_preset').inputValue(),'hour');
    await ui.locator('#wd_cache').check();
    let confirmation = '';
    ui.once('dialog', async dialog => { confirmation = dialog.message(); await dialog.dismiss(); });
    await click('#wd_wipe');
    assert.match(confirmation,/Last hour[\s\S]*Cache/);
    assert.equal(await ui.locator('#wd_status').textContent(),'');
    assert.equal((await send({type:'WIPE_DATA',preset:'invalid',types:['cache'],confirmed:true})).ok,false);
    assert.equal((await send({type:'WIPE_DATA',preset:'hour',types:['passwords'],confirmed:true})).ok,false);
    assert.equal((await send({type:'WIPE_DATA',preset:'hour',types:['cache']})).ok,false);
    await ui.locator('#advancedTools > summary').click();
    await ui.evaluate(() => { document.getElementById('recentActivity').open=false;window.scrollTo(0,0); });
    await click('#toggleActivityLogging');
    for (const width of [1280,390]) {
      await ui.setViewportSize({width,height:820});
      assert.ok(await ui.evaluate(() => document.body.scrollWidth <= document.body.clientWidth));
      if (process.env.PN_QA_SHOTS) await ui.screenshot({path:path.join(process.env.PN_QA_SHOTS,'controls-'+width+'.png')});
    }
    await click('#toggleActivityLogging');
    assert.deepEqual(errors,[]);
    console.log('PASS: private settings, strict CSP, exact paths, Request bodies, live controls, clearing, consent, settings round trip, cleanup cancellation and layout.');
  } finally {
    if (context) await context.close();
    await new Promise(resolve => server.close(resolve));
    fs.rmSync(profile,{recursive:true,force:true});
  }
})().catch(error => {console.error(error);process.exitCode=1;});
