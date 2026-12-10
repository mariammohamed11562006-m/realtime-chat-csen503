// History request, ack-based redelivery, and the optional password check (register + login).
const test = require('node:test');
const assert = require('node:assert');
const WebSocket = require('ws');
const { start } = require('../server/index.js');
const { pause, waitFor } = require('./helpers.js');

// A bare socket (no automatic login or acks) so each test controls exactly what is sent.
function raw(port) {
  const ws = new WebSocket(`ws://localhost:${port}`);
  const inbox = [];
  ws.on('message', (d) => inbox.push(JSON.parse(d.toString())));
  const opened = new Promise((r) => ws.on('open', r));
  return { ws, inbox, opened, send: (m) => ws.send(JSON.stringify(m)) };
}

async function withServer(hooks, body) {
  const server = await start(0, hooks);
  const sockets = [];
  const open = async () => {
    const s = raw(server.address().port);
    sockets.push(s);
    await s.opened;
    return s;
  };
  try {
    await body(open);
  } finally {
    sockets.forEach((s) => s.ws.terminate());
    server.close();
  }
}

const login = (s, name, password) => s.send({ type: 'login', id: `login-${name}`, from: name, body: password });
const say = (s, from, to, id, body) => s.send({ type: 'msg', id, from, to, ts: 1, body });

test('history: returns everything sent and received, and needs a login first', () =>
  withServer(undefined, async (open) => {
    const a = await open();
    login(a, 'a');
    say(a, 'a', 'b', 'm1', 'one');
    say(a, 'a', 'b', 'm2', 'two');
    await waitFor(() => a.inbox.filter((m) => m.type === 'ack').length === 3);

    const b = await open();
    b.send({ type: 'history' });
    await waitFor(() => b.inbox.length === 1);
    assert.strictEqual(b.inbox[0].type, 'error'); // not logged in yet

    login(b, 'b');
    await waitFor(() => b.inbox.filter((m) => m.type === 'msg').length === 2); // offline messages arrive
    b.send({ type: 'history' });
    await waitFor(() => b.inbox.some((m) => m.type === 'history'));
    const list = JSON.parse(b.inbox.find((m) => m.type === 'history').body);
    assert.deepStrictEqual(list.map((m) => m.body), ['one', 'two']);
  }));

test('a message is only delivered once the recipient acknowledges it', () =>
  withServer(undefined, async (open) => {
    const a = await open();
    login(a, 'a');
    await waitFor(() => a.inbox.length === 1);

    // b receives m1 but never acknowledges it (like a phone that dies mid-delivery)
    const b1 = await open();
    login(b1, 'b');
    await waitFor(() => b1.inbox.length === 1);
    say(a, 'a', 'b', 'm1', 'hello');
    await waitFor(() => b1.inbox.some((m) => m.type === 'msg'));
    b1.ws.terminate();
    await pause(100);

    // b comes back: the server sends m1 again because it was never acknowledged
    const b2 = await open();
    login(b2, 'b');
    await waitFor(() => b2.inbox.some((m) => m.type === 'msg'));

    // someone else (a) cannot acknowledge b's message
    a.send({ type: 'ack', ackId: 'm1' });
    await pause(50);

    // b acknowledges it; now a third login gets nothing
    b2.send({ type: 'ack', ackId: 'm1' });
    await pause(50);
    b2.ws.terminate();
    await pause(100);
    const b3 = await open();
    login(b3, 'b');
    await waitFor(() => b3.inbox.length >= 1);
    await pause(100);
    assert.strictEqual(b3.inbox.filter((m) => m.type === 'msg').length, 0);
  }));

test('a stranger acknowledging someone else\'s message does not mark it delivered', () =>
  withServer(undefined, async (open) => {
    const a = await open();
    login(a, 'a');
    await waitFor(() => a.inbox.length === 1);
    say(a, 'a', 'b', 'm1', 'for b only');
    await waitFor(() => a.inbox.length === 2);
    a.send({ type: 'ack', ackId: 'm1' }); // a is the sender, not the recipient

    const b = await open();
    login(b, 'b');
    await waitFor(() => b.inbox.some((m) => m.type === 'msg'));
  }));

// A fake authenticator that follows the Authenticator contract.
function fakeAuth() {
  const users = new Map();
  return {
    register: (name, pw) => typeof name === 'string' && name !== '' && typeof pw === 'string' && pw.length >= 8 && !users.has(name) && users.set(name, pw) && true,
    authenticate: (name, pw) => users.get(name) === pw,
    hasUser: (name) => users.has(name),
  };
}

test('auth: register, then login needs the right password', () =>
  withServer({ auth: fakeAuth() }, async (open) => {
    const s = await open();
    s.send({ type: 'register', id: 'r1', from: 'ziad', body: 'secret-pass' });
    await waitFor(() => s.inbox.length === 1);
    assert.deepStrictEqual(s.inbox[0], { type: 'ack', ackId: 'r1' });

    s.send({ type: 'register', id: 'r2', from: 'ziad', body: 'another-pass' }); // name taken
    login(s, 'ziad', 'wrong-pass');
    login(s, 'nobody', 'whatever1');
    await waitFor(() => s.inbox.length === 4);
    assert.deepStrictEqual(s.inbox.slice(1).map((m) => m.type), ['error', 'error', 'error']);
    assert.strictEqual(s.inbox[2].body, s.inbox[3].body); // unknown name and wrong password look the same

    say(s, 'ziad', 'x', 'm1', 'hi'); // still not logged in
    await waitFor(() => s.inbox.length === 5);
    assert.strictEqual(s.inbox[4].type, 'error');

    login(s, 'ziad', 'secret-pass');
    await waitFor(() => s.inbox.length === 6);
    assert.deepStrictEqual(s.inbox[5], { type: 'ack', ackId: 'login-ziad' });
    say(s, 'ziad', 'x', 'm2', 'hi again');
    await waitFor(() => s.inbox.length === 7);
    assert.deepStrictEqual(s.inbox[6], { type: 'ack', ackId: 'm2' });
  }));

test('auth: a logged-in socket cannot switch to another name', () =>
  withServer({ auth: fakeAuth() }, async (open) => {
    const s = await open();
    s.send({ type: 'register', id: 'r1', from: 'a', body: 'password-a' });
    s.send({ type: 'register', id: 'r2', from: 'b', body: 'password-b' });
    login(s, 'a', 'password-a');
    await waitFor(() => s.inbox.length === 3);
    login(s, 'b', 'password-b');
    await waitFor(() => s.inbox.length === 4);
    assert.strictEqual(s.inbox[3].type, 'error');
  }));

test('without an authenticator, register is refused and login needs no password', () =>
  withServer(undefined, async (open) => {
    const s = await open();
    s.send({ type: 'register', id: 'r1', from: 'a', body: 'password-a' });
    login(s, 'a');
    await waitFor(() => s.inbox.length === 2);
    assert.strictEqual(s.inbox[0].type, 'error');
    assert.strictEqual(s.inbox[1].type, 'ack');
  }));

test('passwords never appear in the log', () => {
  const lines = [];
  return withServer({ auth: fakeAuth(), log: (l) => lines.push(l) }, async (open) => {
    const s = await open();
    s.send({ type: 'register', id: 'r1', from: 'a', body: 'top-secret-pw' });
    login(s, 'a', 'top-secret-pw');
    await waitFor(() => s.inbox.length === 2);
    assert.ok(lines.length >= 2);
    assert.ok(lines.every((l) => !l.includes('top-secret-pw')));
  });
});
