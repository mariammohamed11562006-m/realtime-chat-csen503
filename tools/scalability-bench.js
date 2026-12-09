// Scalability benchmark: how latency and throughput change with the number of clients.
// Run: node tools/scalability-bench.js          (add --quick for a short check run)
//
// Setup: the real server runs in its own process (its own event loop) on a free port;
// the clients run in this process and talk to it over the loopback network of one laptop.
// Clients log in and form a ring (client i sends to client i+1; a lone client sends to
// itself), so every message crosses the server and is routed and acked.
//   1) Latency: every client sends LATENCY_MSGS messages, one every INTERVAL_MS. Latency is
//      the time from just before ws.send until the recipient receives it (one clock).
//   2) Throughput: BURST_TOTAL messages are sent back to back, split evenly over the
//      clients (the same total at every level, so the levels are comparable). Throughput
//      is delivered chat messages divided by the time from the first send to the last
//      receive. The server also sends one ack per message, which is not counted here.
// A small warm-up run is made first and discarded.
// Wi-Fi is NOT part of these numbers; they measure the server and the loopback only.
const { spawn } = require('node:child_process');
const os = require('node:os');
const path = require('node:path');
const WebSocket = require('ws');

const QUICK = process.argv.includes('--quick');
const LEVELS = QUICK ? [1, 2, 4] : [1, 2, 4, 8, 16, 32]; // number of connected clients
const RUNS = QUICK ? 1 : 3; // repetitions per level, samples are pooled
const LATENCY_MSGS = QUICK ? 10 : 50; // per client
const INTERVAL_MS = 20; // between a client's latency messages
const BURST_TOTAL = QUICK ? 600 : 6400; // messages per run, split over the clients
const BODY = 'x'.repeat(100); // message body: 100 characters
const ROOT = path.resolve(__dirname, '..');

const pause = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitUntil(check, ms) {
  const end = Date.now() + ms;
  while (!check() && Date.now() < end) await pause(5);
  return check();
}

// The server runs as a child process; it prints its port once it is listening.
function startServer() {
  const code = "require('./server/index.js').start(0).then((s) => console.log('PORT ' + s.address().port))";
  const child = spawn(process.execPath, ['-e', code], { cwd: ROOT, stdio: ['ignore', 'pipe', 'inherit'] });
  return new Promise((resolve, reject) => {
    child.stdout.on('data', (d) => { // keeps draining the server's log lines too
      const m = /PORT (\d+)/.exec(d.toString());
      if (m) resolve({ child, port: Number(m[1]) });
    });
    child.on('error', reject);
    child.on('exit', (code) => reject(new Error(`server exited early (code ${code})`)));
  });
}

function connectClient(port, name, onMsg) {
  return new Promise((resolve) => {
    const ws = new WebSocket(`ws://127.0.0.1:${port}`);
    ws.on('open', () => ws.send(JSON.stringify({ type: 'login', from: name, id: `login-${name}` })));
    ws.once('message', () => { // the login ack; everything after it is chat traffic
      ws.on('message', (d) => {
        const m = JSON.parse(d.toString());
        if (m.type === 'msg') onMsg(m, performance.now());
      });
      resolve({ name, ws });
    });
  });
}

const msg = (from, to, id) => JSON.stringify({ type: 'msg', id, from, to, ts: Date.now(), body: BODY });

async function runOnce(port, n, tag) {
  let handler = () => {};
  const clients = [];
  for (let i = 0; i < n; i++) clients.push(await connectClient(port, `${tag}-c${i}`, (m, t) => handler(m, t)));
  const targetOf = (i) => clients[(i + 1) % n].name; // a ring

  // 1) latency
  const sentAt = new Map();
  const latencies = [];
  handler = (m, t) => {
    const s = sentAt.get(m.id);
    if (s !== undefined) latencies.push(t - s);
  };
  clients.forEach((c, i) => {
    for (let k = 0; k < LATENCY_MSGS; k++) {
      setTimeout(() => {
        const id = `${c.name}-L${k}`;
        sentAt.set(id, performance.now());
        c.ws.send(msg(c.name, targetOf(i), id));
      }, k * INTERVAL_MS);
    }
  });
  const expectedLat = n * LATENCY_MSGS;
  await waitUntil(() => latencies.length >= expectedLat, 10000);

  // 2) throughput
  let got = 0;
  let last = 0;
  handler = (m, t) => {
    if (m.id.includes('-B')) {
      got++;
      last = t;
    }
  };
  const perClient = Math.ceil(BURST_TOTAL / n);
  const total = n * perClient;
  const t0 = performance.now();
  clients.forEach((c, i) => {
    for (let k = 0; k < perClient; k++) c.ws.send(msg(c.name, targetOf(i), `${c.name}-B${k}`));
  });
  await waitUntil(() => got >= total, 30000);
  const perSec = got > 0 ? got / ((last - t0) / 1000) : 0;

  clients.forEach((c) => c.ws.terminate());
  await pause(100);
  return { latencies, expectedLat, got, total, perSec };
}

const sum = (a) => a.reduce((x, y) => x + y, 0);
const pct = (sortedArr, p) => sortedArr[Math.min(sortedArr.length - 1, Math.ceil((p / 100) * sortedArr.length) - 1)];
const median = (a) => pct([...a].sort((x, y) => x - y), 50);
const f = (x) => (Number.isFinite(x) ? x.toFixed(2) : 'n/a');

async function main() {
  const { child, port } = await startServer();
  console.log(`Scalability benchmark (${QUICK ? 'quick' : 'full'} run)`);
  console.log(`- Machine: ${os.cpus()[0].model.trim()}, ${os.cpus().length} logical CPUs, ${os.platform()}, Node ${process.version}`);
  console.log(`- Server: real server in its own process; clients in another process; same laptop, loopback network`);
  console.log(`- Protocol 1 (JSON over WebSocket), body ${BODY.length} characters, in-memory store, ring of clients`);
  console.log(`- Latency: ${LATENCY_MSGS} messages per client, one every ${INTERVAL_MS} ms, ${RUNS} run(s) pooled`);
  console.log(`- Throughput: ${BURST_TOTAL} messages per run, split over the clients, sent back to back, median of ${RUNS} run(s)\n`);

  const rows = [];
  try {
    await runOnce(port, 2, 'warmup'); // discarded: lets the server and the clients warm up
    for (const n of LEVELS) {
      const runs = [];
      for (let r = 0; r < RUNS; r++) runs.push(await runOnce(port, n, `n${n}r${r}`));
      const lat = runs.flatMap((r) => r.latencies).sort((a, b) => a - b);
      const expected = sum(runs.map((r) => r.expectedLat));
      const lostBurst = sum(runs.map((r) => r.total - r.got));
      rows.push(
        `| ${n} | ${lat.length}/${expected} | ${f(sum(lat) / lat.length)} | ${f(pct(lat, 50))} | ${f(pct(lat, 95))} | ${f(lat[lat.length - 1])} | ${Math.round(median(runs.map((r) => r.perSec)))} | ${lostBurst} |`
      );
      console.error(`done: ${n} client(s)`);
    }
  } finally {
    child.removeAllListeners('exit');
    child.kill();
  }
  console.log('| Clients | Latency samples received/sent | Mean (ms) | Median (ms) | 95th pct (ms) | Max (ms) | Throughput (msg/s) | Burst messages lost |');
  console.log('|---|---|---|---|---|---|---|---|');
  rows.forEach((r) => console.log(r));
}

main().catch((err) => {
  console.error('benchmark failed:', err.message);
  process.exit(1);
});
