// Entry point: one HTTP server on one port, with WebSocket upgrades on the same port.
const http = require('node:http');
const os = require('node:os');
const { WebSocketServer } = require('ws');

function start(port) {
  const server = http.createServer((req, res) => {
    res.writeHead(200, { 'Content-Type': 'text/plain' });
    res.end('chat server running');
  });

  const wss = new WebSocketServer({ server });

  wss.on('connection', (socket) => {
    // Each connection has its own handlers, so one bad client cannot affect the others.
    socket.on('message', (data) => socket.send(data.toString())); // echo, for now
    socket.on('error', (err) => console.error('socket error:', err.message));
    socket.on('close', () => console.log('client disconnected'));
  });

  return new Promise((resolve) => server.listen(port, '0.0.0.0', () => resolve(server)));
}

// Run only when started directly (npm start), not when a test imports this file.
if (require.main === module) {
  start(3000).then(() => {
    console.log('Listening on port 3000. Phones open:');
    for (const list of Object.values(os.networkInterfaces())) {
      for (const a of list) if (a.family === 'IPv4' && !a.internal) console.log(`  http://${a.address}:3000`);
    }
  });
}

module.exports = { start };
