// Entry point: one HTTP server on one port, with WebSocket upgrades on the same port.
const http = require('node:http');
const os = require('node:os');
const { WebSocketServer } = require('ws');
const { createChat } = require('./chat.js');
const { jsonCodec } = require('./defaults.js');
const lengthPrefixedJson = require('./protocols/lengthPrefixedJson.js');
// `hooks` can replace the codec and store (see contracts.js); the defaults are used otherwise.
function start(port, hooks) {
  const { handleConnection } = createChat(hooks);
  const server = http.createServer((req, res) => {
    res.writeHead(200, { 'Content-Type': 'text/plain' });
    res.end('chat server running');
  });

  const wss = new WebSocketServer({ server });

  wss.on('connection', handleConnection);

  return new Promise((resolve) => server.listen(port, '0.0.0.0', () => resolve(server)));
}

// Run only when started directly (npm start), not when a test imports this file.
if (require.main === module) {
  const useProtocol2 = process.env.PROTOCOL === '2';
  const codec = useProtocol2 ? lengthPrefixedJson : jsonCodec;

  start(3000, { codec }).then(() => {
    console.log(`Protocol ${useProtocol2 ? 2 : 1} is active.`);
    console.log('Listening on port 3000. Phones open:');
    for (const list of Object.values(os.networkInterfaces())) {
      for (const a of list) if (a.family === 'IPv4' && !a.internal) console.log(`  http://${a.address}:3000`);
    }
  });
}

module.exports = { start };
