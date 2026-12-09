// Chat core: who is connected (the registry) and who receives which message.
// Text goes in and out through `codec`, and messages are kept through `store`
// (both described in contracts.js).
const { jsonCodec, memoryStore } = require('./defaults.js');

// `onMessage` is called once for every new message accepted (used for the metrics).
// `log` receives one line per frame the server receives, exactly as it arrived on the wire.
// It is off by default; start the server with LOG_MESSAGES=1 to print them (used in the
// encryption demo to show that the server only ever sees ciphertext).
const logToConsole = process.env.LOG_MESSAGES === '1' ? console.log : () => {};
function createChat({ codec = jsonCodec, store = memoryStore(), onMessage = () => {}, log = logToConsole } = {}) {
  const clients = new Map(); // username -> socket

  const send = (socket, obj) => socket.send(codec.encode(obj));

  // A name is already connected and someone logs in with it again. Usually it is the same
  // phone back from airplane mode while the server still thinks its old connection is
  // alive, so the newest login wins and the stale socket is dropped.
  function resolveDuplicate(oldSocket, newSocket) {
    oldSocket.terminate(); // terminate, not close: a dead connection never answers a close handshake
    return true;
  }

  // Messages sent while `name` was offline are delivered now, oldest first.
  function deliverPending(name, socket) {
    for (const m of store.undelivered(name)) {
      send(socket, m);
      store.markDelivered(m.id);
    }
  }

  function handleLogin(socket, msg, name) {
    const wanted = msg.from;
    if (typeof wanted !== 'string' || wanted === '') {
      send(socket, { type: 'error', body: 'login needs a non-empty "from"' });
      return name;
    }
    const old = clients.get(wanted);
    if (old && old !== socket && !resolveDuplicate(old, socket)) {
      send(socket, { type: 'error', body: 'name already connected' });
      return name;
    }
    clients.set(wanted, socket);
    send(socket, { type: 'ack', ackId: msg.id }); // tells the client the login worked
    deliverPending(wanted, socket);
    return wanted;
  }

  function handleMsg(socket, msg, name) {
    if (!name) return send(socket, { type: 'error', body: 'login first' });
    if (msg.from !== name) return send(socket, { type: 'error', body: '"from" must be your own name' });
    if (typeof msg.id !== 'string' || msg.id === '') return send(socket, { type: 'error', body: 'msg needs an id' });
    const target = clients.get(msg.to);
    const isNew = store.save(msg, Boolean(target));
    // The ack means "the server has stored it". It is sent for a resend too, so a client
    // whose first ack was lost can stop retrying.
    send(socket, { type: 'ack', ackId: msg.id });
    if (!isNew) return; // id already seen: a resend, deliver nothing twice
    onMessage();
    if (target) send(target, msg); // offline: it stays in the store until they log in
  }

  function handleConnection(socket) {
    let name = null; // set once this socket has logged in

    socket.on('message', (data) => {
      const raw = data.toString();
      log(`[${new Date().toISOString()}] received: ${raw}`);
      let msg;
      try {
        msg = codec.decode(raw);
      } catch {
        return send(socket, { type: 'error', body: 'could not decode message' });
      }
      // Whatever goes wrong while handling this one message (a store that throws, a
      // malformed message) must never crash the server or reach other clients.
      try {
        if (msg.type === 'login') name = handleLogin(socket, msg, name);
        else if (msg.type === 'msg') handleMsg(socket, msg, name);
        else send(socket, { type: 'error', body: `unknown type: ${msg.type}` });
      } catch (err) {
        console.error('error while handling a message:', err.message);
        try {
          send(socket, { type: 'error', body: 'server could not handle that message' });
        } catch {} // the socket may already be gone
      }
    });

    socket.on('error', (err) => console.error('socket error:', err.message));

    socket.on('close', () => {
      // Only remove our own entry: a newer socket may have taken the name already.
      if (name && clients.get(name) === socket) clients.delete(name);
      console.log('client disconnected');
    });
  }

  return { handleConnection, userCount: () => clients.size };
}

module.exports = { createChat };
