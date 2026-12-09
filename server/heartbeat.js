// Drops connections that stop answering pings. A phone in airplane mode sends no
// goodbye, so without this the server would keep its socket open for a very long time.
// Every `ms`, each socket must have answered the previous ping or it is terminated,
// so a dead phone is dropped within two intervals (about 10 s with the default 5 s).
function startHeartbeat(server, wss, ms) {
  wss.on('connection', (socket) => {
    socket.isAlive = true;
    socket.on('pong', () => {
      socket.isAlive = true;
    });
  });

  const timer = setInterval(() => {
    for (const socket of wss.clients) {
      if (!socket.isAlive) {
        socket.terminate();
        continue;
      }
      socket.isAlive = false;
      socket.ping();
    }
  }, ms);

  timer.unref(); // never keeps the process alive on its own
  server.on('close', () => clearInterval(timer));
}

module.exports = { startHeartbeat };
