// Messages and accounts must survive a server restart (SQLite store + accounts), and
// /config.json must tell phones which protocol and login style the server uses.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const WebSocket = require('ws');
const { start } = require('../server/index.js');
const { sqliteStore } = require('../server/db.js');
const { authStore } = require('../server/auth.js');
const protocol2 = require('../server/protocols/lengthPrefixedJson.js');
const { waitFor } = require('./helpers.js');

function phone(port) {
  const ws = new WebSocket(`ws://localhost:${port}`);
  const inbox = [];
  ws.on('message', (d) => inbox.push(JSON.parse(d.toString())));
  const opened = new Promise((r) => ws.on('open', r));
  return { ws, inbox, opened, send: (m) => ws.send(JSON.stringify(m)) };
}

// Opens the database file, runs a server on it, and closes everything afterwards.
async function withDisk(file, body) {
  const store = sqliteStore(file);
  const auth = authStore(file);
  const server = await start(0, { store, auth });
  const phones = [];
  const open = async () => {
    const p = phone(server.address().port);
    phones.push(p);
    await p.opened;
    return p;
  };
  try {
    await body(open);
  } finally {
    phones.forEach((p) => p.ws.terminate());
    server.close();
    store.close();
    auth.close();
  }
}

test('accounts and messages survive a server restart', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'chat-test-'));
  const file = path.join(dir, 'chat.sqlite');
  try {
    // first run: two accounts, a sends b a message while b is offline
    await withDisk(file, async (open) => {
      const a = await open();
      a.send({ type: 'register', id: 'r1', from: 'a', body: 'password-a' });
      a.send({ type: 'register', id: 'r2', from: 'b', body: 'password-b' });
      a.send({ type: 'login', id: 'l1', from: 'a', body: 'password-a' });
      await waitFor(() => a.inbox.length === 3);
      a.send({ type: 'msg', id: 'm1', from: 'a', to: 'b', ts: 1, body: 'مرحبا "q" {x} | \\n\nline2' });
      await waitFor(() => a.inbox.length === 4);
      assert.deepStrictEqual(a.inbox[3], { type: 'ack', ackId: 'm1' });
    });

    // second run on the same file: the server forgot everything in memory
    await withDisk(file, async (open) => {
      const b = await open();
      b.send({ type: 'login', id: 'l2', from: 'b', body: 'wrong-password' });
      await waitFor(() => b.inbox.length === 1);
      assert.strictEqual(b.inbox[0].type, 'error'); // the account is still there, with its password

      b.send({ type: 'login', id: 'l3', from: 'b', body: 'password-b' });
      await waitFor(() => b.inbox.some((m) => m.type === 'msg'));
      const got = b.inbox.find((m) => m.type === 'msg');
      assert.strictEqual(got.body, 'مرحبا "q" {x} | \\n\nline2'); // byte for byte, after a restart

      b.send({ type: 'ack', ackId: 'm1' });
      b.send({ type: 'history' });
      await waitFor(() => b.inbox.some((m) => m.type === 'history'));
      assert.strictEqual(JSON.parse(b.inbox.find((m) => m.type === 'history').body).length, 1);
    });

    // third run: m1 was acknowledged, so it is not delivered again
    await withDisk(file, async (open) => {
      const b = await open();
      b.send({ type: 'login', id: 'l4', from: 'b', body: 'password-b' });
      await waitFor(() => b.inbox.length >= 1);
      await new Promise((r) => setTimeout(r, 100));
      assert.strictEqual(b.inbox.filter((m) => m.type === 'msg').length, 0);
    });
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

function getJson(port, url) {
  return new Promise((resolve, reject) => {
    http.get({ port, path: url, host: 'localhost' }, (res) => {
      let text = '';
      res.on('data', (d) => (text += d));
      res.on('end', () => resolve(JSON.parse(text)));
    }).on('error', reject);
  });
}

test('/config.json tells phones the protocol and whether accounts are on', async () => {
  const plain = await start(0);
  const fancy = await start(0, { codec: protocol2, auth: { register: () => true, authenticate: () => true, hasUser: () => true } });
  try {
    assert.deepStrictEqual(await getJson(plain.address().port, '/config.json'), { protocol: 1, auth: false });
    assert.deepStrictEqual(await getJson(fancy.address().port, '/config.json'), { protocol: 2, auth: true });
  } finally {
    plain.close();
    fancy.close();
  }
});
