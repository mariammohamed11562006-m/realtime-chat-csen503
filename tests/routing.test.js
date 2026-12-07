const test = require('node:test');
const assert = require('node:assert');
const WebSocket = require('ws');
const { start } = require('../server/index.js');

// The TA's special-character test: Arabic, quotes, braces, pipe, backslash,
// literal \n and \t typed as characters, and real line breaks.
const TRICKY = 'مرحبا "q" {a:1} | \\ \\n \\t\nline2\nline3';

const pause = (ms) => new Promise((r) => setTimeout(r, ms));
const msg = (from, to, id, body) => JSON.stringify({ type: 'msg', id, from, to, ts: Date.now(), body });

// Connects, logs in, waits for the login ack, then collects every later message in `inbox`.
function connect(port, name) {
  const ws = new WebSocket(`ws://localhost:${port}`);
  const inbox = [];
  return new Promise((resolve) => {
    ws.on('open', () => ws.send(JSON.stringify({ type: 'login', from: name, id: `login-${name}` })));
    ws.once('message', () => {
      ws.on('message', (d) => inbox.push(d.toString()));
      resolve({ ws, inbox });
    });
  });
}

async function setup(names) {
  const server = await start(0); // port 0 = let the OS pick a free port
  const port = server.address().port;
  const clients = {};
  for (const n of names) clients[n] = await connect(port, n);
  const close = () => {
    for (const c of Object.values(clients)) c.ws.terminate();
    server.close();
  };
  return { clients, close };
}

test('delivers only to the recipient, exactly as typed, in order', async () => {
  const { clients: { a, b, c }, close } = await setup(['a', 'b', 'c']);

  const tricky = msg('a', 'b', 'x', TRICKY);
  a.ws.send(tricky);
  for (let i = 1; i <= 5; i++) a.ws.send(msg('a', 'b', `n${i}`, String(i))); // sent back to back
  await pause(200);

  assert.strictEqual(b.inbox[0], tricky); // byte for byte
  assert.deepStrictEqual(b.inbox.slice(1).map((m) => JSON.parse(m).body), ['1', '2', '3', '4', '5']);
  assert.strictEqual(b.inbox.length, 6); // none merged or split
  assert.strictEqual(a.inbox.length, 0); // sender gets nothing back
  assert.strictEqual(c.inbox.length, 0); // silent bystander gets nothing
  close();
});

test('a killed client does not disturb the others', async () => {
  const { clients: { a, b, c }, close } = await setup(['a', 'b', 'c']);

  b.ws.terminate(); // abrupt close, like closing a browser tab
  await pause(100);

  a.ws.send(msg('a', 'b', '1', 'to the dead one'));
  await pause(100);
  assert.strictEqual(JSON.parse(a.inbox[0]).type, 'error'); // b is not online

  a.ws.send(msg('a', 'c', '2', 'still works'));
  await pause(100);
  assert.strictEqual(JSON.parse(c.inbox[0]).body, 'still works');
  close();
});

test('logging in again with the same name takes over from the old socket', async () => {
  const { clients: { a, b }, close } = await setup(['a', 'b']);
  const port = Number(new URL(b.ws.url).port);

  const b2 = await connect(port, 'b'); // same name, new connection
  await pause(100);
  assert.strictEqual(b.ws.readyState, WebSocket.CLOSED); // old one was dropped

  a.ws.send(msg('a', 'b', '1', 'after reconnect'));
  await pause(100);
  assert.strictEqual(JSON.parse(b2.inbox[0]).body, 'after reconnect');
  b2.ws.terminate();
  close();
});

test('rejects messages before login and with a faked sender', async () => {
  const { clients: { a }, close } = await setup(['a']);
  const server2 = await start(0);
  const raw = new WebSocket(`ws://localhost:${server2.address().port}`);
  const got = [];
  raw.on('message', (d) => got.push(JSON.parse(d.toString())));
  await new Promise((r) => raw.on('open', r));
  raw.send(msg('a', 'b', '1', 'hi')); // never logged in
  a.ws.send(msg('someone-else', 'a', '2', 'fake')); // logged in, but wrong "from"
  await pause(100);

  assert.strictEqual(got[0].body, 'login first');
  assert.strictEqual(JSON.parse(a.inbox[0]).body, '"from" must be your own name');
  raw.terminate();
  server2.close();
  close();
});
