import assert from 'node:assert/strict';
import * as s from '../suite-core.js';
const pk = '02dcb66d113e1a126ac7a9f402593b1fe19b728f49b51f97665adccbdc60118052'; // made by `skywire cli config gen`
const name = 'alolm3irhynbe2whvh2aewj3d7qzw4upjg2r7f3gllomxxdacgafe.skynet';     // same as the Suite's mesh.skynet_name(pk)
for (const v of [pk, `${pk}:80`, name, `http://${name}/mesh`, `https://skywire.dev/?skynet=${name}/mesh&kiosk=1`]) assert.equal(s.parseMeshInput(v).address, name);
assert.equal(s.parseMeshInput(`${name}:46610`).address, `${name}:46610`);
const inv = s.parseMeshInput(`https://skywire.dev/?skynet=${name}/mesh/pair/AbC_-1&kiosk=1`);
assert.deepEqual(inv, { address: name, path: '/mesh/pair/AbC_-1', invite: true });
const link = new URL(s.meshLink('https://skywire.dev', inv.address, inv.path));
assert.equal(link.search, ''); assert.equal(new URLSearchParams(link.hash.slice(1)).get('skynet'), `${name}/mesh/pair/AbC_-1`);
for (const v of ['', 'hello', `${'a'.repeat(53)}.skynet`, `${name}:0`, `${name}:99999`, 'https://example.com/', `evil.com/${name}`]) assert.throws(() => s.parseMeshInput(v));
for (const v of ['http://example.com', 'javascript:alert(1)', 'https://u:p@example.com', 'file:///x']) assert.throws(() => s.normalizeOrigin(v));
assert.equal(s.normalizeOrigin('http://192.168.1.5:46601/suite'), 'http://192.168.1.5:46601');
assert.deepEqual(s.readComponent({ i2p: { state: 'live', via: 'process' } }, 'i2p').ok, false);
assert.equal(s.readComponent(null, 'i2p').checked, false);
assert.ok(s.hasLostPort(`${name}:46610`) && !s.hasLostPort(name));
console.log('suite-core: all checks passed');
