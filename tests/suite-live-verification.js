// The real NESS Suite, started from its own source. Set PRIVATENESS_SUITE to its ness-suite folder.
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { chromium } = require('playwright');

const source = process.env.PRIVATENESS_SUITE;
if (!source) { console.error('Set PRIVATENESS_SUITE to the ness-suite folder. There is no stand-in for it.'); process.exit(1); }
const extension = path.resolve(__dirname, '..');
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'pn-suite-'));
const home = 'http://127.0.0.1:46601';
// A well-formed node address: 33-byte key in base32.
const node = 'alolm3irhynbe2whvh2aewj3d7qzw4upjg2r7f3gllomxxdacgafe.skynet';

(async () => {
  await assert.rejects(fetch(home + '/suite'), 'Something already answers on port 46601. Stop it first.');
  fs.cpSync(source, path.join(work, 'suite'), { recursive:true });
  const suite = spawn(process.env.PRIVATENESS_PYTHON || 'python3', ['app.py'], { cwd:path.join(work, 'suite'), stdio:'ignore', env:{ ...process.env, DB_PATH:path.join(work, 'suite.db') } });
  let context;
  try {
    for (let i = 0; ; i++) {
      try { if ((await fetch(home + '/suite')).ok) break; } catch (error) { if (i > 60) throw error; }
      await new Promise(resolve => setTimeout(resolve, 500));
    }
    context = await chromium.launchPersistentContext(path.join(work, 'profile'), {
      executablePath:process.env.PRIVATENESS_BROWSER_PATH || 'C:\\Program Files\\BraveSoftware\\Brave-Browser\\Application\\brave.exe', headless:true,
      args:[`--disable-extensions-except=${extension}`, `--load-extension=${extension}`]
    });
    const worker = context.serviceWorkers()[0] || await context.waitForEvent('serviceworker');
    const ui = await context.newPage();
    const errors = [];
    ui.on('pageerror', error => errors.push(error.message));
    await ui.goto(new URL('suite.html', worker.url()).href);
    await ui.locator('#route').filter({ hasText:'Suite answered at ' + home }).waitFor();
    assert.match(await ui.locator('#checks').textContent(), /NESS SuiteRunning/);

    const [opened] = await Promise.all([context.waitForEvent('page'), ui.locator('#connect').click()]);
    await opened.waitForLoadState();
    assert.equal(opened.url(), home + '/suite');
    const own = await ui.evaluate(() => [navigator.platform, Intl.DateTimeFormat().resolvedOptions().timeZone]);
    const look = page => page.evaluate(() => [navigator.platform, Intl.DateTimeFormat().resolvedOptions().timeZone]);
    assert.deepEqual(await look(opened), own, 'the Suite is left alone');
    const failures = [];
    opened.on('pageerror', error => failures.push(error.message));
    const services = ['/', '/burn', '/invoice', '/storage', '/wormhole', '/ssh-access', '/voip', '/console'];
    for (const route of services) assert.equal((await opened.goto(home + route)).status(), 200, route);
    assert.deepEqual(failures, []);
    // The same program under another address is an ordinary site, and is protected like one.
    await opened.goto('http://localhost:46601/suite');
    assert.notDeepEqual(await look(opened), own);

    // Invite links as the Suite writes them, with a port. The user decides, and the code is not kept.
    const stored = () => ui.evaluate(async () => JSON.stringify([await chrome.storage.local.get(null), await chrome.storage.session.get(null)]));
    const invite = `https://skywire.dev/?skynet=${node}:46610/mesh/pair/AbCdEf12_-x&kiosk=1`;
    const submit = async (text, accept) => {
      let asked = '';
      const answer = dialog => { asked = dialog.message(); void (accept ? dialog.accept() : dialog.dismiss()); };
      ui.once('dialog', answer);
      await ui.locator('#mesh').fill(text);
      await ui.locator('#mesh-form button').click();
      await ui.waitForTimeout(300);
      ui.off('dialog', answer);
      return asked;
    };
    await ui.evaluate(() => { document.querySelector('details').open = true; });
    const before = context.pages().length;
    assert.match(await submit(invite, false), /names a port.*port 80/s);
    assert.equal(context.pages().length, before);
    const desk = context.waitForEvent('page');
    await submit(invite, true);
    assert.match((await desk).url(), new RegExp(`^https://skywire\\.dev/#skynet=${node}`));
    assert.ok((await stored()).includes(node));
    assert.ok(!(await stored()).includes('AbCdEf12'));
    for (const bad of ['hello', 'https://skywire.dev/?skynet=' + 'a'.repeat(53) + '.skynet', `http://${node}:99999`]) {
      await submit(bad, true);
      assert.equal(await ui.locator('#problem').isVisible(), true, bad);
    }
    assert.deepEqual(errors, []);
    console.log(JSON.stringify({ realSuite:true, services:services.length, suiteLeftAlone:true, inviteAsksFirst:true, inviteCodeNotStored:true }, null, 2));
  } finally {
    if (context) await context.close();
    const closed = new Promise(resolve => suite.once('exit', resolve));
    suite.kill(); await closed;
    fs.rmSync(work, { recursive:true, force:true });
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
