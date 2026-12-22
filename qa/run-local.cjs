// Runs every test against the real browser, the real Emercoin Core and the real NESS Suite.
//   PRIVATENESS_BROWSER_PATH  Brave or another Chromium
//   PRIVATENESS_EMERCOIND     emercoind (used on its own private chain, never the public one)
//   PRIVATENESS_SUITE         the ness-suite folder
// Needs Node 22, Playwright, and Python with lxml and the Suite's own requirements.
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const root = path.resolve(__dirname, '..');
const skip = process.env.PRIVATENESS_YOUTUBE ? null : /^youtube-compatibility/; // YouTube refuses many servers
const results = {};
for (const file of fs.readdirSync(path.join(root, 'tests')).sort()) {
  if (!/\.m?js$/.test(file) || skip?.test(file)) continue;
  const test = spawnSync(process.execPath, [path.join('tests', file)], { cwd:root, timeout:240000, encoding:'utf8' });
  results[file] = test.status === 0;
  console.log(test.status === 0 ? 'PASS' : 'FAIL', file);
  if (test.status !== 0) console.error(test.error || test.stderr);
}
if (process.argv[2]) {
  const out = path.join(__dirname, 'results.json');
  const all = fs.existsSync(out) ? JSON.parse(fs.readFileSync(out, 'utf8')) : {};
  all[process.argv[2]] = results;
  fs.writeFileSync(out, JSON.stringify(all, null, 2) + '\n');
}
process.exitCode = Object.values(results).every(Boolean) ? 0 : 1;
