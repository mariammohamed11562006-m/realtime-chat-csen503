const test = require('node:test');
const assert = require('node:assert');

// client/e2e.js is an ES module, this file is CommonJS, so it is loaded with dynamic import().
const load = () => import('../client/e2e.js');

const TRICKY = 'مرحبا "quotes" {braces} | pipe \\ backslash literal \\n and \\t\nline two\r\nline three\n\n';

test('round trip of the tricky text is byte for byte', async () => {
  const { makeCrypto } = await load();
  const c = await makeCrypto('correct horse');
  const sealed = c.encrypt(TRICKY);
  assert.strictEqual(typeof sealed, 'string');
  assert.ok(!sealed.includes('quotes')); // plaintext is not visible
  const back = c.decrypt(sealed);
  assert.strictEqual(back, TRICKY);
  assert.deepStrictEqual(Buffer.from(back, 'utf8'), Buffer.from(TRICKY, 'utf8'));
});

test('two encryptions of the same text differ (fresh IV each time)', async () => {
  const { makeCrypto } = await load();
  const c = await makeCrypto('pw');
  const a = c.encrypt('same text');
  const b = c.encrypt('same text');
  assert.notStrictEqual(a, b);
  assert.strictEqual(c.decrypt(a), 'same text');
  assert.strictEqual(c.decrypt(b), 'same text');
});

test('a wrong passphrase throws', async () => {
  const { makeCrypto } = await load();
  const good = await makeCrypto('right');
  const bad = await makeCrypto('wrong');
  const sealed = good.encrypt('secret');
  assert.throws(() => bad.decrypt(sealed), /cannot decrypt/);
});

test('a flipped byte throws', async () => {
  const { makeCrypto } = await load();
  const c = await makeCrypto('pw');
  const bytes = Buffer.from(c.encrypt('do not touch'), 'base64');
  for (const position of [0, 12, bytes.length - 1]) { // in the IV, the ciphertext, the tag
    const copy = Buffer.from(bytes);
    copy[position] ^= 1;
    assert.throws(() => c.decrypt(copy.toString('base64')), /cannot decrypt/);
  }
});

test('garbage and too-short input throw', async () => {
  const { makeCrypto } = await load();
  const c = await makeCrypto('pw');
  assert.throws(() => c.decrypt('not base64 !!'), /cannot decrypt/);
  assert.throws(() => c.decrypt(''), /cannot decrypt/);
  assert.throws(() => c.decrypt(Buffer.alloc(10).toString('base64')), /cannot decrypt/);
});

test('an empty string and a 5000-character text work', async () => {
  const { makeCrypto } = await load();
  const c = await makeCrypto('pw');
  assert.strictEqual(c.decrypt(c.encrypt('')), '');
  const big = 'مرحبا x'.repeat(715).slice(0, 5000);
  assert.strictEqual(big.length, 5000);
  assert.strictEqual(c.decrypt(c.encrypt(big)), big);
});

test('output is base64 of IV(12) + ciphertext + tag(16)', async () => {
  const { makeCrypto } = await load();
  const c = await makeCrypto('pw');
  const raw = Buffer.from(c.encrypt('hello'), 'base64'); // 5 bytes of text
  assert.strictEqual(raw.length, 12 + 5 + 16);
});
