// Shared helpers for the integration tests (not a test file, so `npm test` skips it).
const WebSocket = require('ws');

const json = { encode: (m) => JSON.stringify(m), decode: (t) => JSON.parse(t) }; // protocol 1

const pause = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitFor(check, ms = 3000) {
  const end = Date.now() + ms;
  while (!check()) {
    if (Date.now() > end) throw new Error('waited too long');
    await pause(10);
  }
}

// A test phone: connects, logs in, then keeps every message the server sends in `inbox`
// (already decoded). `say(to, n)` sends the numbered message n; its id is "<name>-<n>",
// so sending the same n again is a resend with the same id, like the real client does.
function connect(port, name, codec = json) {
  const ws = new WebSocket(`ws://localhost:${port}`);
  const inbox = [];
  return new Promise((resolve) => {
    ws.on('open', () => ws.send(codec.encode({ type: 'login', from: name, id: `login-${name}` })));
    ws.once('message', () => {
      ws.on('message', (d) => {
        const m = codec.decode(d.toString());
        inbox.push(m);
        // Like the real client: acknowledge every message received, so the server can mark it delivered.
        if (m.type === 'msg') ws.send(codec.encode({ type: 'ack', id: `ack-${m.id}`, from: name, to: m.from, ts: Date.now(), ackId: m.id }));
      });
      resolve({
        ws,
        inbox,
        say: (to, n) => ws.send(codec.encode({ type: 'msg', id: `${name}-${n}`, from: name, to, ts: Date.now(), body: String(n) })),
      });
    });
  });
}

const numbers = (inbox) => inbox.filter((m) => m.type === 'msg').map((m) => Number(m.body));
const acks = (inbox) => inbox.filter((m) => m.type === 'ack').length;
const range = (from, to) => Array.from({ length: to - from + 1 }, (_, i) => from + i);

module.exports = { json, pause, waitFor, connect, numbers, acks, range };
