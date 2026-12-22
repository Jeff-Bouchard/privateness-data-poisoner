const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const manifest = JSON.parse(fs.readFileSync(path.join(root, 'manifest.json'), 'utf8'));
const runtimeFiles = [
  'background.js',
  'content.js',
  'injector.js',
  'live.js',
  'logging.js',
  'options.js',
  'popup.js',
  'service_worker.js',
  'suite-core.js',
  'suite.js'
];
const runtimeSource = runtimeFiles
  .map(file => fs.readFileSync(path.join(root, file), 'utf8'))
  .join('\n');
const htmlSource = ['204.html', 'live.html', 'options.html', 'popup.html', 'privacy.html', 'suite.html']
  .map(file => fs.readFileSync(path.join(root, file), 'utf8'))
  .join('\n');

assert.equal(manifest.version, '0.22.0');
assert.equal(manifest.externally_connectable, undefined);
assert.ok(!manifest.permissions.includes('nativeMessaging'));
assert.ok(!manifest.permissions.includes('proxy'));
assert.match(manifest.content_security_policy.extension_pages, /script-src 'self'/);

const prohibitedRuntimePatterns = [
  /\bcreateServer\s*\(/,
  /\bWebSocketServer\b/,
  /\bDeno\.serve\s*\(/,
  /\bBun\.serve\s*\(/,
  /\bapp\.listen\s*\(/,
  /\bruntime\.connectNative\s*\(/,
  /\bruntime\.sendNativeMessage\s*\(/
];
for (const pattern of prohibitedRuntimePatterns) {
  assert.doesNotMatch(runtimeSource, pattern);
}
assert.doesNotMatch(htmlSource, /<script[^>]+src=["']https?:\/\//i);

console.log(JSON.stringify({
  version: manifest.version,
  pureClientRuntimeVerified: true,
  noServerListener: true,
  noNativeHost: true,
  noProxyPermission: true,
  noRemoteExecutableCode: true
}, null, 2));
