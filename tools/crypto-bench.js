// Benchmark for the encryption feature. Run: node tools/crypto-bench.js
// (a) key derivation time, (b) encrypt+decrypt time and size overhead, (c) latency through the
// real server (plain vs encrypted bodies). Everything runs on one machine with one clock.
const WebSocket = require('ws');
const { start } = require('../server/index.js');

const stats = (xs) => {
  const s = [...xs].sort((a, b) => a - b);
  const mean = s.reduce((a, b) => a + b, 0) / s.length;
  return { mean, median: s[Math.floor(s.length / 2)], p95: s[Math.min(s.length - 1, Math.ceil(s.length * 0.95) - 1)] };
};
const f = (n, d = 3) => n.toFixed(d);

async function keyDerivation(makeCrypto) {
  const times = [];
  for (let i = 0; i < 10; i++) {
    const t0 = performance.now();
    await makeCrypto('benchmark passphrase ' + i);
    times.push(performance.now() - t0);
  }
  const s = stats(times);
  console.log('\n### (a) Key derivation (PBKDF2-SHA256, 100000 iterations), 10 samples');
  console.log('| mean (ms) | median (ms) | 95th pct (ms) | min (ms) | max (ms) |');
  console.log('|---|---|---|---|---|');
  console.log(`| ${f(s.mean, 1)} | ${f(s.median, 1)} | ${f(s.p95, 1)} | ${f(Math.min(...times), 1)} | ${f(Math.max(...times), 1)} |`);
}

async function perMessage(makeCrypto) {
  const c = await makeCrypto('benchmark passphrase');
  const RUNS = 10000;
  console.log(`\n### (b) Encrypt + decrypt per message (${RUNS} runs each) and size overhead`);
  console.log('| body (chars) | plain bytes | sent body (base64 chars) | overhead (bytes) | encrypt+decrypt (us per message) |');
  console.log('|---|---|---|---|---|');
  for (const size of [20, 200, 2000]) {
    const text = 'a'.repeat(size);
    for (let i = 0; i < 200; i++) c.decrypt(c.encrypt(text)); // warm-up
    const t0 = performance.now();
    for (let i = 0; i < RUNS; i++) c.decrypt(c.encrypt(text));
    const us = ((performance.now() - t0) * 1000) / RUNS;
    const sent = c.encrypt(text).length;
    console.log(`| ${size} | ${size} | ${sent} | ${sent - size} | ${f(us, 1)} |`);
  }
}

function openClient(port, name, onBody) {
  const ws = new WebSocket(`ws://localhost:${port}`);
  return new Promise((resolve) => {
    ws.on('open', () => ws.send(JSON.stringify({ type: 'login', id: 'login-' + name, from: name })));
    ws.once('message', () => {
      ws.on('message', (d) => {
        const m = JSON.parse(d.toString());
        if (m.type === 'msg') onBody(m.body);
      });
      resolve(ws);
    });
  });
}

// Sends `count` numbered messages one at a time; latency = before encrypt -> after decrypt.
async function latencyRun(port, cipher, count) {
  let waiting = null;
  const decode = (body) => (cipher ? cipher.decrypt(body) : body);
  const receiverName = 'receiver' + Math.random();
  const b = await openClient(port, receiverName, (body) => {
    const text = decode(body);
    if (waiting) waiting(text);
  });
  const senderName = 'sender' + Math.random();
  const a2 = await openClient(port, senderName, () => {});
  const times = [];
  for (let i = 1; i <= count + 20; i++) { // first 20 are warm-up and are not reported
    const text = `msg ${String(i).padStart(4, '0')} hello world`; // 20 chars
    const arrived = new Promise((resolve) => { waiting = resolve; });
    const t0 = performance.now();
    const body = cipher ? cipher.encrypt(text) : text;
    a2.send(JSON.stringify({ type: 'msg', id: `${senderName}-${i}`, from: senderName, to: receiverName, ts: Date.now(), body }));
    const got = await arrived;
    const dt = performance.now() - t0;
    if (got !== text) throw new Error('message changed on the way: ' + got);
    if (i > 20) times.push(dt);
  }
  a2.terminate();
  b.terminate();
  return times;
}

async function latency(makeCrypto) {
  const server = await start(0);
  const port = server.address().port;
  const cipher = await makeCrypto('benchmark passphrase');
  const COUNT = 200;
  const plain = stats(await latencyRun(port, null, COUNT));
  const enc = stats(await latencyRun(port, cipher, COUNT));
  console.log(`\n### (c) End-to-end latency through the real server (${COUNT} messages, 20-char bodies, 2 clients, localhost, one clock)`);
  console.log('| mode | mean (ms) | median (ms) | 95th pct (ms) |');
  console.log('|---|---|---|---|');
  console.log(`| plain | ${f(plain.mean)} | ${f(plain.median)} | ${f(plain.p95)} |`);
  console.log(`| encrypted | ${f(enc.mean)} | ${f(enc.median)} | ${f(enc.p95)} |`);
  server.close();
}

(async () => {
  const { makeCrypto } = await import('../client/e2e.js');
  console.log(`Node ${process.version}, ${process.platform}`);
  await keyDerivation(makeCrypto);
  await perMessage(makeCrypto);
  await latency(makeCrypto);
  process.exit(0);
})();
