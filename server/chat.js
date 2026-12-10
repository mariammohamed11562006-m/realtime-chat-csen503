// Chat core: who is connected (the registry) and who receives which message.
// Text goes in and out through `codec`, messages are kept through `store`, and (optionally)
// passwords are checked through `auth` (all three are described in contracts.js).
const { jsonCodec, memoryStore } = require('./defaults.js');

// `onMessage` is called once for every new message accepted (used for the metrics).
// `log` receives one line per frame the server receives, as it arrived on the wire.
// It is off by default; start the server with LOG_MESSAGES=1 to print them (used in the
// encryption demo to show that the server only ever sees ciphertext). Passwords in login
// and register frames are hidden in the log.
// `auth` is optional. Without it anyone can log in with any name and no password.
const logToConsole = process.env.LOG_MESSAGES === '1' ? console.log : () => {};
function createChat({ codec = jsonCodec, store = memoryStore(), auth = null, onMessage = () => {}, log = logToConsole } = {}) {
  const clients = new Map(); // username -> socket

  const send = (socket, obj) => socket.send(codec.encode(obj));
  const fail = (socket, body) => send(socket, { type: 'error', body });

  // A name is already connected and someone logs in with it again. Usually it is the same
  // phone back from airplane mode while the server still thinks its old connection is
  // alive, so the newest login wins and the stale socket is dropped.
  function resolveDuplicate(oldSocket, newSocket) {
    oldSocket.terminate(); // terminate, not close: a dead connection never answers a close handshake
    return true;
  }

  // Every message that the recipient has not acknowledged is sent again, oldest first.
  // A message written to a connection that had already died (a phone in airplane mode looks
  // connected for up to 10 s) is never acknowledged, so it comes back here. The client
  // ignores ids it has already seen, so a repeat is harmless.
  function deliverPending(name, socket) {
    for (const m of store.undelivered(name)) send(socket, m);
  }

  function handleRegister(socket, msg) {
    if (!auth) return fail(socket, 'registration is not enabled on this server');
    if (!auth.register(msg.from, msg.body)) return fail(socket, 'could not register: name taken, or invalid name or password');
    send(socket, { type: 'ack', ackId: msg.id }); // registered; the client now logs in
  }

  function handleLogin(socket, msg, name) {
    const wanted = msg.from;
    if (typeof wanted !== 'string' || wanted === '') {
      fail(socket, 'login needs a non-empty "from"');
      return name;
    }
    if (name && name !== wanted) {
      fail(socket, `already logged in as ${name}`);
      return name;
    }
    if (auth && !auth.authenticate(wanted, msg.body)) {
      fail(socket, 'wrong name or password'); // the same answer for an unknown name
      return name;
    }
    const old = clients.get(wanted);
    if (old && old !== socket && !resolveDuplicate(old, socket)) {
      fail(socket, 'name already connected');
      return name;
    }
    clients.set(wanted, socket);
    send(socket, { type: 'ack', ackId: msg.id }); // tells the client the login worked
    deliverPending(wanted, socket);
    return wanted;
  }

  function handleMsg(socket, msg, name) {
    if (!name) return fail(socket, 'login first');
    if (msg.from !== name) return fail(socket, '"from" must be your own name');
    if (typeof msg.id !== 'string' || msg.id === '') return fail(socket, 'msg needs an id');
    // Saved as not delivered: it counts as delivered only when the recipient acknowledges it.
    const isNew = store.save(msg, false);
    // This ack means "the server has stored it". It is sent for a resend too, so a client
    // whose first ack was lost can stop retrying.
    send(socket, { type: 'ack', ackId: msg.id });
    if (!isNew) return; // id already seen: a resend, deliver nothing twice
    onMessage();
    const target = clients.get(msg.to);
    if (target) send(target, msg); // offline: it stays in the store until they log in
  }

  // A client acknowledges a message it received. Nothing is sent back and nothing is
  // forwarded: the sender already got the server's ack when the message was stored.
  function handleAck(msg, name) {
    if (!name || typeof msg.ackId !== 'string') return;
    if (store.acknowledge) store.acknowledge(name, msg.ackId); // only counts if `name` is the recipient
    else store.markDelivered(msg.ackId);
  }

  // The full history of this user (sent and received), oldest first. The list travels as a
  // JSON string in "body", so the message schema does not need a new field.
  function handleHistory(socket, name) {
    if (!name) return fail(socket, 'login first');
    send(socket, { type: 'history', to: name, body: JSON.stringify(store.history(name)) });
  }

  function handleConnection(socket) {
    let name = null; // set once this socket has logged in

    socket.on('message', (data) => {
      const raw = data.toString();
      let msg;
      try {
        msg = codec.decode(raw);
      } catch {
        log(`[${new Date().toISOString()}] received (not decodable): ${raw}`);
        return fail(socket, 'could not decode message');
      }
      const secret = msg.type === 'login' || msg.type === 'register';
      log(`[${new Date().toISOString()}] received: ${secret && msg.body !== undefined ? codec.encode({ ...msg, body: '***' }) : raw}`);
      // Whatever goes wrong while handling this one message (a store that throws, a
      // malformed message) must never crash the server or reach other clients.
      try {
        if (msg.type === 'login') name = handleLogin(socket, msg, name);
        else if (msg.type === 'register') handleRegister(socket, msg);
        else if (msg.type === 'msg') handleMsg(socket, msg, name);
        else if (msg.type === 'ack') handleAck(msg, name);
        else if (msg.type === 'history') handleHistory(socket, name);
        else fail(socket, `unknown type: ${msg.type}`);
      } catch (err) {
        console.error('error while handling a message:', err.message);
        try {
          fail(socket, 'server could not handle that message');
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
