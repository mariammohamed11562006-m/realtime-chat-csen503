// Entry point: one HTTP server on one port, with WebSocket upgrades on the same port.
const http = require('node:http');
const os = require('node:os');
const { WebSocketServer } = require('ws');
const { createChat } = require('./chat.js');
const { startHeartbeat } = require('./heartbeat.js');
const { createMetrics, metricsPage } = require('./metrics.js');
const { serveStatic } = require('./static.js');
const protocol2 = require('./protocols/lengthPrefixedJson.js');

// `hooks` can replace the codec and store (see contracts.js); the defaults are used otherwise.
// `heartbeatMs` is how often silent clients are checked (5 s drops a dead phone within about 10 s).
function start(port, hooks, heartbeatMs = 5000) {
  let wss; // the metrics below read it once the server is running
  let chat;
  const metrics = createMetrics({ connections: () => wss.clients.size, users: () => chat.userCount() });
  chat = createChat({ ...hooks, onMessage: metrics.messageIn });
  // Tells the phone page how to talk to this server, so nobody has to type flags on a phone.
  const config = JSON.stringify({ protocol: hooks && hooks.codec === protocol2 ? 2 : 1, auth: Boolean(hooks && hooks.auth) });

  const server = http.createServer((req, res) => {
    if (req.url === '/metrics.json') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(metrics.snapshot()));
    } else if (req.url === '/config.json') {
      res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
      res.end(config);
    } else if (req.url === '/metrics') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(metricsPage);
    } else {
      serveStatic(req, res); // the phone page: everything inside client/
    }
  });

  wss = new WebSocketServer({ server });
  wss.on('connection', chat.handleConnection);
  startHeartbeat(server, wss, heartbeatMs);

  return new Promise((resolve) => server.listen(port, '0.0.0.0', () => resolve(server)));
}

// Run only when started directly (npm start), not when a test imports this file.
if (require.main === module) {
  // PROTOCOL=2 runs the whole chat on protocol 2 (8-digit length prefix + JSON).
  // The default is protocol 1 (plain JSON). Switching needs a restart.
  const protocol = process.env.PROTOCOL === '2' ? 2 : 1;
  const hooks = {};
  if (protocol === 2) hooks.codec = protocol2;
  // PERSIST=1 keeps messages in data/chat.sqlite (they survive a server restart).
  // AUTH=1 turns on accounts: register once, then log in with a password (same database file).
  if (process.env.PERSIST === '1') hooks.store = require('./db.js').sqliteStore(process.env.DB_FILE);
  if (process.env.AUTH === '1') hooks.auth = require('./auth.js').authStore(process.env.DB_FILE);
  start(3000, hooks).then(() => {
    console.log(`Listening on port 3000 with protocol ${protocol}, ${hooks.store ? 'saving to disk' : 'memory only'}, ${hooks.auth ? 'accounts on' : 'no passwords'}. Phones open:`);
    for (const list of Object.values(os.networkInterfaces())) {
      for (const a of list) if (a.family === 'IPv4' && !a.internal) console.log(`  http://${a.address}:3000`);
    }
  });
}

module.exports = { start };
