// Milestone 2: the rubric's "no message loss" and "no message duplication" scenarios,
// with 50 numbered messages. Each test passes only if the recipient gets exactly 1..50.
const test = require('node:test');
const assert = require('node:assert');
const { start } = require('../server/index.js');
const { json, pause, waitFor, connect, numbers, acks, range } = require('./helpers.js');

// Every test below runs once per protocol in this list.
const protocols = {
  'protocol 1 (JSON)': json,
  'protocol 2 (length-prefixed JSON)': require('../server/protocols/lengthPrefixedJson.js'),
};

const sorted = (nums) => [...nums].sort((x, y) => x - y);

// Starts a server with `codec`, runs `body(join)` where join(name) logs a phone in, and
// always shuts everything down afterwards, even when an assertion fails (otherwise a
// failing test would leave the server open and the test run would never end).
async function withServer(codec, body) {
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

for (const [label, codec] of Object.entries(protocols)) {
  test(`${label}: A) everyone online, 50 messages one by one, no gaps and no repeats`, () =>
    withServer(codec, async (join) => {
      const a = await join('a');
      const b = await join('b');

      for (let n = 1; n <= 50; n++) {
        a.say('b', n);
        await waitFor(() => acks(a.inbox) === n); // one by one: wait for the ack before the next
      }
      await waitFor(() => numbers(b.inbox).length >= 50);

      assert.deepStrictEqual(numbers(b.inbox), range(1, 50)); // exactly 1..50, in order
    }));

  test(`${label}: B) recipient offline while two senders send 50, then back online`, () =>
    withServer(codec, async (join) => {
      const a = await join('a');
      const c = await join('c');
      const b = await join('b');

      b.ws.terminate(); // like airplane mode: no goodbye
      await waitFor(() => b.ws.readyState === 3);

      for (let n = 1; n <= 50; n++) (n % 2 ? a : c).say('b', n); // odd from a, even from c, interleaved
      await waitFor(() => acks(a.inbox) + acks(c.inbox) === 50); // the server has stored all 50

      const b2 = await join('b'); // network is back, the app is not touched
      await waitFor(() => numbers(b2.inbox).length >= 50);
      await pause(100); // give any wrongly repeated message time to show up

      const got = numbers(b2.inbox);
      assert.deepStrictEqual(sorted(got), range(1, 50)); // no gap, no repeat
      const odd = got.filter((n) => n % 2);
      const even = got.filter((n) => n % 2 === 0);
      assert.deepStrictEqual(odd, sorted(odd)); // each sender's own order is kept
      assert.deepStrictEqual(even, sorted(even));
    }));

  test(`${label}: sender resends everything after a reconnect, still no repeats`, () =>
    withServer(codec, async (join) => {
      const a = await join('a');
      const b = await join('b');
      b.ws.terminate();
      await waitFor(() => b.ws.readyState === 3);

      for (let n = 1; n <= 50; n++) a.say('b', n);
      await waitFor(() => acks(a.inbox) === 50);

      // a's connection drops and a reconnects, then resends all 50 (as if the acks had been lost)
      a.ws.terminate();
      await waitFor(() => a.ws.readyState === 3);
      const a2 = await join('a');
      for (let n = 1; n <= 50; n++) a2.say('b', n);
      await waitFor(() => acks(a2.inbox) === 50); // every resend is acked again, so a can stop retrying

      const b2 = await join('b');
      await waitFor(() => numbers(b2.inbox).length >= 50);
      await pause(100);
      assert.deepStrictEqual(numbers(b2.inbox), range(1, 50)); // exactly once each

      // b goes away and comes back again: nothing is delivered a second time
      b2.ws.terminate();
      await waitFor(() => b2.ws.readyState === 3);
      const b3 = await join('b');
      await pause(200);
      assert.deepStrictEqual(numbers(b3.inbox), []);
    }));

  test(`${label}: every message sent twice while both are online arrives once`, () =>
    withServer(codec, async (join) => {
      const a = await join('a');
      const b = await join('b');

      for (let n = 1; n <= 50; n++) {
        a.say('b', n);
        a.say('b', n); // a duplicate, as a client retrying too early would send
      }
      await waitFor(() => acks(a.inbox) === 100);
      await waitFor(() => numbers(b.inbox).length >= 50);
      await pause(100);

      assert.deepStrictEqual(numbers(b.inbox), range(1, 50));
    }));
}
