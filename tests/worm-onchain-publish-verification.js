const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { chromium } = require('playwright');

const extensionPath = path.resolve(__dirname, '..');
const chromePath = process.env.PRIVATENESS_BROWSER_PATH || 'C:\\Program Files\\BraveSoftware\\Brave-Browser\\Application\\brave.exe';
const profilePath = fs.mkdtempSync(path.join(os.tmpdir(), 'privateness-worm-publish-'));
const calls = [];
const records = new Map();
const owned = new Set();
const transactionIds = {
  name_new: 'a'.repeat(64),
  name_update: 'b'.repeat(64)
};

function rpcResult(id, result){
  return JSON.stringify({ result, error:null, id });
}

function activeRecord(name){
  const value = records.get(name);
  return value ? { name, value, expires_in:52560, expired:false, txid:'c'.repeat(64) } : null;
}

const server = http.createServer((request, response) => {
  if (request.method === 'OPTIONS') {
    response.writeHead(204, {
      'Access-Control-Allow-Origin':'*',
      'Access-Control-Allow-Headers':'authorization, content-type',
      'Access-Control-Allow-Methods':'POST, OPTIONS',
      'Access-Control-Allow-Private-Network':'true'
    });
    response.end();
    return;
  }
  let raw = '';
  request.setEncoding('utf8');
  request.on('data', chunk => { raw += chunk; });
  request.on('end', () => {
    try {
      const message = JSON.parse(raw);
      calls.push({ method:message.method, params:message.params, authorization:request.headers.authorization || '' });
      let result;
      if (message.method === 'name_filter') {
        result = [...records.keys()].map(activeRecord).filter(Boolean);
      } else if (message.method === 'name_list') {
        const name = String(message.params?.[0] || '');
        result = owned.has(name) && records.has(name) ? [activeRecord(name)] : [];
      } else if (message.method === 'name_new') {
        const [name, value] = message.params;
        records.set(name, value);
        owned.add(name);
        result = transactionIds.name_new;
      } else if (message.method === 'name_update') {
        const [name, value] = message.params;
        if (!owned.has(name)) throw new Error('attempted update without ownership');
        records.set(name, value);
        result = transactionIds.name_update;
      } else {
        throw new Error(`unexpected RPC method ${message.method}`);
      }
      response.writeHead(200, { 'Content-Type':'application/json', 'Access-Control-Allow-Origin':'*' });
      response.end(rpcResult(message.id, result));
    } catch (error) {
      response.writeHead(500, { 'Content-Type':'application/json', 'Access-Control-Allow-Origin':'*' });
      response.end(JSON.stringify({ error:{ code:-1, message:String(error.message || error) }, result:null, id:null }));
    }
  });
});

(async () => {
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;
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
      throw new Error(`Prepare status: ${await page.locator('#wormPublishStatus').textContent()} | config=${JSON.stringify(debugConfig)} | calls=${JSON.stringify(calls)}`);
    }
    assert.match(await page.locator('#wormPublishStatus').textContent(), /^Prepared through/);
    assert.equal(await page.locator('#wormPublishPreview').getAttribute('hidden'), null);
    assert.match(await page.locator('#wormPublishOperation').textContent(), /name_new/);
    assert.equal(calls.some(call => call.method === 'name_new'), false);
    const outputPath = path.resolve(extensionPath, '..', '..', 'outputs');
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
    const xsdCheck = spawnSync('python', ['-c', [
      'import sys',
      'from lxml import etree',
      'schema = etree.XMLSchema(etree.parse(sys.argv[1]))',
      'parser = etree.XMLParser(resolve_entities=False, no_network=True)',
      'schema.assertValid(etree.parse(sys.argv[2], parser))'
    ].join('; '), path.join(extensionPath, 'worm-benji.xsd'), xmlPath], { encoding:'utf8' });
    assert.equal(xsdCheck.status, 0, xsdCheck.stderr || 'Canonical WORM failed XSD validation');
    await page.locator('#wormPublishCommit').dispatchEvent('click');
    await page.locator('#wormPublishResult').filter({ hasText:'submitted to Emercoin' }).waitFor({ state:'attached' });
    assert.match(await page.locator('#wormPublishResult').textContent(), new RegExp(transactionIds.name_new));

    const createCall = calls.find(call => call.method === 'name_new');
    assert.ok(createCall);
    assert.deepEqual(createCall.params, [frozen.name, frozen.xml, 365]);
    assert.equal(createCall.authorization, `Basic ${Buffer.from('rpc-user:rpc-password').toString('base64')}`);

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
    await page.locator('#wormPublishResult').filter({ hasText:transactionIds.name_update }).waitFor({ state:'attached' });
    assert.match(await page.locator('#wormPublishResult').textContent(), new RegExp(transactionIds.name_update));
    assert.match(await page.locator('#wormPublishResult').textContent(), /365 days added/);
    assert.equal(calls.filter(call => call.method === 'name_update').length, 1);

    const foreignName = 'worm:privateness-benji:foreign-owned-name';
    records.set(foreignName, frozen.xml);
    await page.evaluate(name => {
      const input = document.getElementById('wormPublishName');
      input.value = name;
      input.dispatchEvent(new Event('input', { bubbles:true }));
    }, foreignName);
    await page.locator('#wormPublishPrepare').dispatchEvent('click');
    await page.waitForTimeout(750);
    assert.match(await page.locator('#wormPublishStatus').textContent(), /not owned/);
    assert.equal(calls.filter(call => call.method === 'name_update').length, 1);

    const writesBeforeStaleCommit = calls.filter(call => call.method === 'name_new' || call.method === 'name_update').length;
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
    assert.equal(calls.filter(call => call.method === 'name_new' || call.method === 'name_update').length, writesBeforeStaleCommit);

    const writeMethods = calls.filter(call => call.method === 'name_new' || call.method === 'name_update').map(call => call.method);
    assert.deepEqual(writeMethods, ['name_new', 'name_update']);
    console.log(JSON.stringify({
      canonicalWormAutoCreated:true,
      exactFieldsAutoFilled:true,
      explicitConfirmationRequired:true,
      createOperationVerified:true,
      updateOwnershipVerified:true,
      foreignOwnershipBlocked:true,
      xsdValidated:true,
      changedBindingCommitBlocked:true,
      desktopScreenshot,
      mobileScreenshot,
      writeMethods,
      fullNvsName:frozen.name,
      xmlBytes:Buffer.byteLength(frozen.xml, 'utf8'),
      sha256:frozen.hash
    }, null, 2));
  } finally {
    await context.close();
    await new Promise(resolve => server.close(resolve));
    fs.rmSync(profilePath, { recursive:true, force:true });
  }
})().catch(error => {
  console.error(error);
  server.close();
  process.exitCode = 1;
});
