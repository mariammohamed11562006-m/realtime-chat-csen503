const test = require('node:test');
const assert = require('node:assert');
const WebSocket = require('ws');
const { start } = require('../server/index.js');

const pause = (ms) => new Promise((r) => setTimeout(r, ms));
const msg = (from, to, id) => JSON.stringify({ type: 'msg', id, from, to, ts: Date.now(), body: 'hi' });

// Connects, logs in, waits for the login ack, then collects every later message in `inbox`.
function connect(port, name, options) {
  const ws = new WebSocket(`ws://localhost:${port}`, options);
  const inbox = [];
  return new Promise((resolve) => {
    ws.on('open', () => ws.send(JSON.stringify({ type: 'login', from: name, id: `login-${name}` })));
    ws.once('message', () => {
      ws.on('message', (d) => inbox.push(d.toString()));
      resolve({ ws, inbox });
    });
  });
}

const getMetrics = async (port) => (await fetch(`http://localhost:${port}/metrics.json`)).json();

test('metrics show connections and messages, and react to a client leaving', async () => {
  const server = await start(0);
  const port = server.address().port;
  const a = await connect(port, 'a');
  const b = await connect(port, 'b');

  let m = await getMetrics(port);
  assert.strictEqual(m.activeConnections, 2);
  assert.strictEqual(m.loggedInUsers, 2);

  for (let i = 1; i <= 3; i++) a.ws.send(msg('a', 'b', `m${i}`));
  await pause(100);
  m = await getMetrics(port);
  assert.strictEqual(m.totalMessages, 3);
  assert.ok(m.messagesPerSecond > 0);

  b.ws.terminate();
  await pause(100);
  m = await getMetrics(port);
  assert.strictEqual(m.activeConnections, 1);
  assert.strictEqual(m.loggedInUsers, 1);

  const page = await (await fetch(`http://localhost:${port}/metrics`)).text();
  assert.ok(page.includes('Server metrics'));
  a.ws.terminate();
  server.close();
});

test('a silent client is dropped by the heartbeat, others stay connected', async () => {
  const server = await start(0, undefined, 100); // check every 100 ms
  const port = server.address().port;
  const silent = await connect(port, 'silent', { autoPong: false }); // never answers pings, like a phone in airplane mode
  const alive = await connect(port, 'alive');
  let silentClosed = false;
  silent.ws.on('close', () => (silentClosed = true));

  await pause(500);
  assert.strictEqual(silentClosed, true);
  assert.strictEqual(alive.ws.readyState, WebSocket.OPEN);
  assert.strictEqual((await getMetrics(port)).activeConnections, 1);
  alive.ws.terminate();
  server.close();
});

test('the log switch prints each received frame exactly as it arrived', async () => {
  const lines = [];
  const server = await start(0, { log: (line) => lines.push(line) });
  const port = server.address().port;
  const a = await connect(port, 'a');
  const b = await connect(port, 'b');

  const frame = JSON.stringify({ type: 'msg', id: 'e1', from: 'a', to: 'b', ts: 1, body: 'U2FsdGVkX19hYmNkZWY=' });
  a.ws.send(frame);
  await pause(100);
  assert.ok(lines.some((l) => l.endsWith(`received: ${frame}`))); // the ciphertext body, untouched
  for (const x of [a, b]) x.ws.terminate();
  server.close();
});

test('a store that throws does not crash the server or other clients', async () => {
  const store = {
    save: () => { throw new Error('boom'); },
    history: () => [],
    undelivered: () => [],
    markDelivered: () => {},
  };
  const server = await start(0, { store });
  const port = server.address().port;
  const a = await connect(port, 'a');
  const c = await connect(port, 'c');

  a.ws.send(msg('a', 'c', 'x1'));
  await pause(100);
  assert.strictEqual(JSON.parse(a.inbox[0]).type, 'error'); // a is told, politely
  assert.strictEqual(c.ws.readyState, WebSocket.OPEN);

  const d = await connect(port, 'd'); // the server still accepts new clients
  assert.strictEqual(d.ws.readyState, WebSocket.OPEN);
  for (const x of [a, c, d]) x.ws.terminate();
  server.close();
});
