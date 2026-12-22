const assert = require('node:assert/strict');
const { spawn, spawnSync } = require('node:child_process');
const fs = require('node:fs');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');
const { chromium } = require('playwright');

const extensionPath = path.resolve(__dirname, '..');
const chromePath = process.env.PRIVATENESS_BROWSER_PATH || 'C:\\Program Files\\BraveSoftware\\Brave-Browser\\Application\\brave.exe';
const profilePath = fs.mkdtempSync(path.join(os.tmpdir(), 'privateness-worm-publish-'));
// Real Emercoin Core on its own private chain (regtest): real wallet, real coins mined there, real
// NVS records. Nothing touches the public chain. Set PRIVATENESS_EMERCOIND to the emercoind binary.
const emercoind = process.env.PRIVATENESS_EMERCOIND;
if (!emercoind) { console.error('Set PRIVATENESS_EMERCOIND to a real emercoind. There is no stand-in for it.'); process.exit(1); }
const nodePath = fs.mkdtempSync(path.join(os.tmpdir(), 'privateness-emercoin-'));
let port, node;

async function core(method, ...params){
  const response = await fetch(`http://127.0.0.1:${port}/`, {
    method:'POST', headers:{ 'Content-Type':'application/json', Authorization:`Basic ${Buffer.from('rpc-user:rpc-password').toString('base64')}` },
    body:JSON.stringify({ jsonrpc:'1.0', id:'test', method, params })
  });
  const reply = await response.json();
  if (reply.error) throw new Error(`${method}: ${reply.error.message}`);
  return reply.result;
}
async function startCore(){
  const probe = net.createServer();
  await new Promise(resolve => probe.listen(0, '127.0.0.1', resolve));
  port = probe.address().port;
  await new Promise(resolve => probe.close(resolve));
  fs.writeFileSync(path.join(nodePath, 'emercoin.conf'), ['regtest=1','server=1','listen=0','rpcuser=rpc-user','rpcpassword=rpc-password','fallbackfee=0.01',
    '[regtest]',`rpcport=${port}`,'rpcbind=127.0.0.1','rpcallowip=127.0.0.1',''].join('\n'));
  node = spawn(emercoind, [`-datadir=${nodePath}`], { stdio:'ignore' });
  for (let attempt = 0; ; attempt++) {
    try { await core('getblockcount'); break; }
    catch (error) { if (attempt > 120) throw error; await new Promise(resolve => setTimeout(resolve, 500)); }
  }
  await mine(60);
}
async function stopCore(){
  if (!node || node.exitCode !== null) return;
  const closed = new Promise(resolve => node.once('exit', resolve));
  await core('stop').catch(() => node.kill());
  await closed;
  fs.rmSync(nodePath, { recursive:true, force:true });
}
const mine = async count => core('generatetoaddress', count, await core('getnewaddress'));
const history = async name => (await core('name_history', name)).length;

(async () => {
  await startCore();
  const context = await chromium.launchPersistentContext(profilePath, {
    executablePath: chromePath,
    headless: true,
    viewport: { width:1440, height:1100 },
    args: [`--disable-extensions-except=${extensionPath}`, `--load-extension=${extensionPath}`]
  });
  try {
    let workers = context.serviceWorkers();
    if (!workers.length) workers = [await context.waitForEvent('serviceworker')];
    const extensionId = new URL(workers[0].url()).host;
    const page = await context.newPage();
    await page.goto(`chrome-extension://${extensionId}/options.html`);
    await page.locator('#emercoinPasswordState').filter({ hasText:'password stored' }).waitFor({ state:'attached' });

    const endpoint = 'https://api.segment.io/v1/track';
    await page.locator('#benjiEndpointUrl').fill(endpoint);
    await page.locator('#benjiEndpointLabel').fill('Twilio Segment');
    await page.locator('#benjiEndpointAdd').click();
    await page.locator('.benji-binding').waitFor();

    const autoFilled = await page.evaluate(() => {
      const select = document.getElementById('wormPublishBinding');
      return {
        selectText:select.options[select.selectedIndex]?.textContent || '',
        name:document.getElementById('wormPublishName').value,
        days:document.getElementById('wormPublishDays').value,
        xml:document.getElementById('wormTemplate').value,
        validation:document.getElementById('wormValidationStatus').textContent
      };
    });
    assert.equal(autoFilled.selectText, `Twilio Segment | ${endpoint}`);
    assert.match(autoFilled.name, /^worm:privateness-benji:twilio-segment:[0-9a-f-]{36}$/);
    assert.equal(autoFilled.days, '365');
    assert.match(autoFilled.xml, /^<worm version="1">/);
    assert.match(autoFilled.validation, /Valid WORM Benji XML v1/);

    await page.getByRole('button', { name:'Publish WORM' }).click();
    assert.equal(await page.locator('#wormWorkshop').getAttribute('open'), '');
    assert.equal(await page.locator('#wormPublishSelectedUrl').textContent(), endpoint);
    const workshopState = await page.evaluate(() => ({
      fightBackOpen:document.getElementById('fightBack').open,
      technicalOpen:document.getElementById('advancedTools').open,
      workshopOpen:document.getElementById('wormWorkshop').open,
      inputVisible:!!document.getElementById('emercoinLocalRpcUrl').getClientRects().length
    }));
    assert.deepEqual(workshopState, { fightBackOpen:true, technicalOpen:true, workshopOpen:true, inputVisible:true });
    await page.evaluate(async ({ rpcUrl }) => {
      document.getElementById('emercoinLocalRpcUrl').value = rpcUrl;
      document.getElementById('emercoinLocalRpcUser').value = 'rpc-user';
      const password = document.getElementById('emercoinLocalRpcPassword');
      password.value = 'rpc-password';
      password.dispatchEvent(new Event('input', { bubbles:true }));
      document.getElementById('emercoinPublicFallbackUrl').value = 'https://fallback.invalid/graphql';
      await saveEmercoinConnection(false);
    }, { rpcUrl:`http://127.0.0.1:${port}/` });
    await page.locator('#wormPublishPrepare').dispatchEvent('click');
    try { await page.locator('#wormPublishStatus').filter({ hasText:'Prepared through' }).waitFor({ state:'attached', timeout:5000 }); }
    catch {
      const debugConfig = await page.evaluate(async () => (await chrome.runtime.sendMessage({ type:'GET_CONFIG' })).config.emercoinNvs);
      throw new Error(`Prepare status: ${await page.locator('#wormPublishStatus').textContent()} | config=${JSON.stringify(debugConfig)}`);
    }
    assert.match(await page.locator('#wormPublishStatus').textContent(), /^Prepared through/);
    assert.equal(await page.locator('#wormPublishPreview').getAttribute('hidden'), null);
    assert.match(await page.locator('#wormPublishOperation').textContent(), /name_new/);
    assert.equal((await core('name_mempool')).length, 0);
    const outputPath = path.join(profilePath, 'screenshots');
    const desktopScreenshot = path.join(outputPath, 'DEMO-privateness-0.20.0-worm-publish-desktop.png');
    const mobileScreenshot = path.join(outputPath, 'DEMO-privateness-0.20.0-worm-publish-mobile.png');
    await page.locator('#wormPublishPanel').screenshot({ path:desktopScreenshot });
    await page.setViewportSize({ width:390, height:844 });
    assert.ok(await page.locator('#wormPublishPanel').evaluate(element => element.scrollWidth <= element.clientWidth));
    await page.locator('#wormPublishPanel').screenshot({ path:mobileScreenshot });
    await page.setViewportSize({ width:1440, height:1100 });
    assert.equal(await page.locator('#wormPublishCommit').isDisabled(), true);
    await page.evaluate(() => {
      const input = document.getElementById('wormPublishConfirmation');
      input.value = 'publish';
      input.dispatchEvent(new Event('input', { bubbles:true }));
    });
    assert.equal(await page.locator('#wormPublishCommit').isDisabled(), true);
    await page.evaluate(() => {
      const input = document.getElementById('wormPublishConfirmation');
      input.value = 'PUBLISH';
      input.dispatchEvent(new Event('input', { bubbles:true }));
    });
    assert.equal(await page.locator('#wormPublishCommit').isEnabled(), true);

    const frozen = await page.evaluate(() => ({
      name:document.getElementById('wormPublishPreviewName').textContent,
      hash:document.getElementById('wormPublishPreviewHash').textContent,
      xml:document.getElementById('wormTemplate').value
    }));
    assert.match(frozen.hash, /^[0-9a-f]{64}$/);
    const xmlPath = path.join(profilePath, 'prepared-worm.xml');
    fs.writeFileSync(xmlPath, frozen.xml, 'utf8');
    const xsdCheck = spawnSync(process.env.PRIVATENESS_PYTHON || 'python3', ['-c', [
      'import sys',
      'from lxml import etree',
      'schema = etree.XMLSchema(etree.parse(sys.argv[1]))',
      'parser = etree.XMLParser(resolve_entities=False, no_network=True)',
      'schema.assertValid(etree.parse(sys.argv[2], parser))'
    ].join('; '), path.join(extensionPath, 'worm-benji.xsd'), xmlPath], { encoding:'utf8' });
    assert.equal(xsdCheck.status, 0, xsdCheck.stderr || 'Canonical WORM failed XSD validation');
    await page.locator('#wormPublishCommit').dispatchEvent('click');
    await page.locator('#wormPublishResult').filter({ hasText:'submitted to Emercoin' }).waitFor({ state:'attached' });
    const created = (await core('name_mempool')).find(record => record.name === frozen.name).txid;
    assert.ok((await page.locator('#wormPublishResult').textContent()).includes(created));
    // While it waits for a block, a second write of the same name must not go out.
    const waiting = await page.evaluate(async name => {
      const binding = (await chrome.runtime.sendMessage({ type:'GET_CONFIG' })).config.benjiEndpoints[0];
      return chrome.runtime.sendMessage({ type:'PREPARE_WORM_NVS_PUBLISH', bindingId:binding.id, name, days:30 });
    }, frozen.name);
    assert.equal(waiting.ok, false);
    assert.match(waiting.error, /waiting for a block/);
    await mine(1);
    const onChain = await core('name_show', frozen.name);
    assert.equal(onChain.txid, created);
    assert.equal(onChain.value, frozen.xml);
    assert.ok((await core('getrawtransaction', created, true)).confirmations >= 1);

    await page.locator('#wormPublishPrepare').dispatchEvent('click');
    try { await page.locator('#wormPublishStatus').filter({ hasText:'Prepared through' }).waitFor({ state:'attached', timeout:5000 }); }
    catch { throw new Error(`Update prepare status: ${await page.locator('#wormPublishStatus').textContent()}`); }
    assert.match(await page.locator('#wormPublishOperation').textContent(), /name_update/);
    await page.evaluate(() => {
      const input = document.getElementById('wormPublishConfirmation');
      input.value = 'PUBLISH';
      input.dispatchEvent(new Event('input', { bubbles:true }));
    });
    await page.locator('#wormPublishCommit').dispatchEvent('click');
    await page.locator('#wormPublishResult').filter({ hasText:'365 days added' }).waitFor({ state:'attached' });
    assert.match(await page.locator('#wormPublishResult').textContent(), /365 days added/);
    await mine(1);
    assert.equal(await history(frozen.name), 2);
    assert.ok((await core('name_show', frozen.name)).expires_in > onChain.expires_in);

    // A name held by another real wallet
    const foreignName = 'worm:privateness-benji:foreign-owned-name';
    await core('createwallet', 'other');
    const reply = await fetch(`http://127.0.0.1:${port}/wallet/other`, { method:'POST', headers:{ Authorization:`Basic ${Buffer.from('rpc-user:rpc-password').toString('base64')}` },
      body:JSON.stringify({ jsonrpc:'1.0', id:'test', method:'getnewaddress', params:[] }) });
    const foreignAddress = (await reply.json()).result;
    await core('unloadwallet', 'other');
    await core('name_new', foreignName, frozen.xml, 30, foreignAddress);
    await mine(1);
    await page.evaluate(name => {
      const input = document.getElementById('wormPublishName');
      input.value = name;
      input.dispatchEvent(new Event('input', { bubbles:true }));
    }, foreignName);
    await page.locator('#wormPublishPrepare').dispatchEvent('click');
    await page.waitForTimeout(750);
    assert.match(await page.locator('#wormPublishStatus').textContent(), /not owned/);

    const stalePlan = await page.evaluate(async name => {
      const current = (await chrome.runtime.sendMessage({ type:'GET_CONFIG' })).config;
      const binding = current.benjiEndpoints[0];
      const prepared = await chrome.runtime.sendMessage({
        type:'PREPARE_WORM_NVS_PUBLISH', bindingId:binding.id, name, days:30
      });
      binding.label = `${binding.label} changed after prepare`;
      await chrome.runtime.sendMessage({ type:'SET_CONFIG', config:{ benjiEndpoints:current.benjiEndpoints } });
      const committed = await chrome.runtime.sendMessage({
        type:'COMMIT_WORM_NVS_PUBLISH', token:prepared.prepared.token, confirmation:'PUBLISH'
      });
      return { prepared, committed };
    }, 'worm:privateness-benji:stale-plan-verification');
    assert.equal(stalePlan.prepared.ok, true);
    assert.equal(stalePlan.committed.ok, false);
    assert.match(stalePlan.committed.error, /changed after preparation/);
    assert.equal((await core('name_mempool')).length, 0);

    // A review applies once, to one wallet connection and one existing record.
    const prepareAgain = async () => page.evaluate(async name => {
      const binding = (await chrome.runtime.sendMessage({ type:'GET_CONFIG' })).config.benjiEndpoints[0];
      const response = await chrome.runtime.sendMessage({ type:'PREPARE_WORM_NVS_PUBLISH', bindingId:binding.id, name, days:30 });
      if (!response.ok) throw new Error(response.error);
      return response.prepared.token;
    }, frozen.name);
    const commitAgain = token => page.evaluate(token => chrome.runtime.sendMessage({
      type:'COMMIT_WORM_NVS_PUBLISH', token, confirmation:'PUBLISH'
    }), token);
    const priorToken = await prepareAgain();
    await core('name_update', frozen.name, frozen.xml, 1);
    await mine(1);
    assert.match((await commitAgain(priorToken)).error, /existing record changed/);
    const walletToken = await prepareAgain();
    const changeUser = localRpcUser => page.evaluate(localRpcUser => chrome.runtime.sendMessage({
      type:'SET_CONFIG', config:{ emercoinNvs:{ localRpcUser } }
    }), localRpcUser);
    await changeUser('other-user');
    assert.match((await commitAgain(walletToken)).error, /wallet connection changed/);
    await changeUser('rpc-user');
    assert.equal((await core('name_mempool')).length, 0);
    const passwordError = await page.evaluate(async name => {
      await chrome.runtime.sendMessage({ type:'SET_EMERCOIN_RPC_PASSWORD', password:'wrong' });
      const binding = (await chrome.runtime.sendMessage({ type:'GET_CONFIG' })).config.benjiEndpoints[0];
      const response = await chrome.runtime.sendMessage({ type:'PREPARE_WORM_NVS_PUBLISH', bindingId:binding.id, name, days:30 });
      await chrome.runtime.sendMessage({ type:'SET_EMERCOIN_RPC_PASSWORD', password:'rpc-password' });
      return response.error;
    }, frozen.name);
    assert.match(passwordError, /user name or password/);
    const once = await prepareAgain();
    const outcomes = await Promise.all([commitAgain(once), commitAgain(once)]);
    assert.equal(outcomes.filter(r => r.ok).length, 1);
    assert.match(outcomes.find(r => !r.ok).error, /missing/);
    await mine(1);
    assert.equal(await history(frozen.name), 4);
    assert.equal((await core('name_show', frozen.name)).value.trim(), frozen.xml.replace(/name="Twilio Segment"/, 'name="Twilio Segment changed after prepare"').trim());
    console.log(JSON.stringify({
      canonicalWormAutoCreated:true,
      exactFieldsAutoFilled:true,
      explicitConfirmationRequired:true,
      createOperationVerified:true,
      updateOwnershipVerified:true,
      foreignOwnershipBlocked:true,
      xsdValidated:true,
      changedBindingCommitBlocked:true, changedWalletBlocked:true, changedRecordBlocked:true, simultaneousReplayBlocked:true,
      desktopScreenshot,
      mobileScreenshot,
      emercoinCore:(await core('getnetworkinfo')).subversion,
      fullNvsName:frozen.name,
      xmlBytes:Buffer.byteLength(frozen.xml, 'utf8'),
      sha256:frozen.hash
    }, null, 2));
  } finally {
    await context.close();
    fs.rmSync(profilePath, { recursive:true, force:true });
    await stopCore();
  }
})().catch(async error => {
  console.error(error);
  await stopCore();
  process.exitCode = 1;
});
