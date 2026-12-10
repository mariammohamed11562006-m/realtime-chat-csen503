// Encryption (Mariam's client/e2e.js) used together with accounts, the SQLite store and
// protocol 2: the server and the database must only ever see ciphertext.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const WebSocket = require('ws');
const { start } = require('../server/index.js');
const { sqliteStore } = require('../server/db.js');
const { authStore } = require('../server/auth.js');
const codec = require('../server/protocols/lengthPrefixedJson.js');
const { waitFor } = require('./helpers.js');

const SECRET = 'مرحبا "q" {x} | \\n \\t\nline2 TOP-SECRET-TEXT';

function phone(port) {
  const ws = new WebSocket(`ws://localhost:${port}`);
  const inbox = [];
  ws.on('message', (d) => inbox.push(codec.decode(d.toString())));
  const opened = new Promise((r) => ws.on('open', r));
  return { ws, inbox, opened, send: (m) => ws.send(codec.encode(m)) };
}

async function withDisk(file, frames, body) {
  const store = sqliteStore(file);
  const auth = authStore(file);
  const server = await start(0, { codec, store, auth, log: (l) => frames.push(l) });
  const phones = [];
  const open = async () => {
    const p = phone(server.address().port);
    phones.push(p);
    await p.opened;
    return p;
  };
  try {
    await body(open, store);
  } finally {
    phones.forEach((p) => p.ws.terminate());
    server.close();
    store.close();
    auth.close();
  }
}

test('encrypted messages between accounts: the server, the log and the database see only ciphertext', async () => {
  const { makeCrypto } = await import('../client/e2e.js');
  const mine = await makeCrypto('shared passphrase');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'chat-enc-'));
  const file = path.join(dir, 'chat.sqlite');
  const frames = [];
  try {
    // run 1: a sends an encrypted message to b, who is offline
    await withDisk(file, frames, async (open, store) => {
      const a = await open();
      a.send({ type: 'register', id: 'r1', from: 'a', body: 'password-a' });
      a.send({ type: 'register', id: 'r2', from: 'b', body: 'password-b' });
      a.send({ type: 'login', id: 'l1', from: 'a', body: 'password-a' });
      await waitFor(() => a.inbox.length === 3);
      a.send({ type: 'msg', id: 'm1', from: 'a', to: 'b', ts: 1, body: mine.encrypt(SECRET) });
      await waitFor(() => a.inbox.length === 4);

      const stored = store.history('a')[0].body;
      assert.ok(!stored.includes('TOP-SECRET-TEXT')); // the database holds ciphertext
    });

    // run 2 (after a restart): b logs in, gets the ciphertext, decrypts it with the passphrase
    await withDisk(file, frames, async (open) => {
      const b = await open();
      b.send({ type: 'login', id: 'l2', from: 'b', body: 'password-b' });
      await waitFor(() => b.inbox.some((m) => m.type === 'msg'));
      const sealed = b.inbox.find((m) => m.type === 'msg').body;
      assert.strictEqual(mine.decrypt(sealed), SECRET); // byte for byte

      const stranger = await (await import('../client/e2e.js')).makeCrypto('wrong passphrase');
      assert.throws(() => stranger.decrypt(sealed), /cannot decrypt/); // account login is not the key
    });

    // nothing the server received or logged contains the plaintext, and passwords are hidden
    assert.strictEqual(frames.length, 5); // 2 registers, 2 logins, 1 message
    for (const f of frames) {
      assert.ok(!f.includes('TOP-SECRET-TEXT'));
      assert.ok(!f.includes('password-'));
    }
    const raw = fs.readFileSync(file);
    assert.ok(!raw.includes('TOP-SECRET-TEXT')); // not in the database file bytes either
    assert.ok(!raw.includes('password-a')); // passwords are hashed, not stored
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
