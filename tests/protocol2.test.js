// Protocol 2 (8-digit length prefix + JSON) through the real server.
const test = require('node:test');
const assert = require('node:assert');
const { start } = require('../server/index.js');
const codec = require('../server/protocols/lengthPrefixedJson.js');
const { pause, waitFor, connect } = require('./helpers.js');

// The TA's special-character test: Arabic, quotes, braces, pipe, backslash,
// literal \n and \t typed as characters, and real line breaks.
const TRICKY = 'مرحبا "q" {a:1} | \\ \\n \\t\nline2\nline3';

// Starts a server on protocol 2, runs body(join), and always shuts everything down.
async function withServer(body) {
  const server = await start(0, { codec });
  const port = server.address().port;
  const phones = [];
  const join = async (name) => {
    const phone = await connect(port, name, codec);
    phones.push(phone);
    return phone;
  };
  try {
    await body(join);
  } finally {
    phones.forEach((p) => p.ws.terminate());
    server.close();
  }
}

test('protocol 2: the tricky text arrives exactly as typed, one message each', () =>
  withServer(async (join) => {
    const a = await join('a');
    const b = await join('b');

    a.ws.send(codec.encode({ type: 'msg', id: 't1', from: 'a', to: 'b', ts: 1, body: TRICKY }));
    for (let n = 1; n <= 5; n++) a.say('b', n); // quick messages right behind it
    await waitFor(() => b.inbox.length >= 6);
    await pause(100);

    assert.strictEqual(b.inbox.length, 6); // none merged or split
    assert.strictEqual(b.inbox[0].body, TRICKY); // byte for byte, after the prefix and the JSON are removed
  }));

test('protocol 2: bad frames get an error back and never crash the server', () =>
  withServer(async (join) => {
    const a = await join('a');
    const b = await join('b');

    const bad = [
      '{"type":"msg","id":"p1","from":"a","to":"b","body":"plain JSON, no prefix"}', // a protocol 1 client by mistake
      '00000099{"type":"msg"}', // length says 99, payload is shorter
      'abcdefgh{"type":"msg"}', // the prefix is not digits
      '00000012{"type":"x"}', // valid frame, unknown message type
      '12', // too short to hold a prefix
    ];
    for (const frame of bad) a.ws.send(frame);
    await waitFor(() => a.inbox.length >= bad.length);
    assert.ok(a.inbox.every((m) => m.type === 'error')); // one polite error per bad frame
    assert.strictEqual(b.inbox.length, 0); // the other phone saw nothing

    a.say('b', 1); // the connection still works afterwards
    await waitFor(() => b.inbox.length === 1);
    assert.strictEqual(b.inbox[0].body, '1');
  }));
