// Simple built-in versions of the two contracts, so the server works on its own.
// Role 2 and role 4 replace these with the real codec and database store.

/** @type {import('./contracts').MessageCodec} */
const jsonCodec = {
  encode: (msg) => JSON.stringify(msg),
  decode: (text) => JSON.parse(text),
};

/** In-memory store: lost when the server stops. @returns {import('./contracts').MessageStore} */
function memoryStore() {
  const all = new Map(); // id -> { msg, delivered }, kept in the order messages arrived
  return {
    save(msg, delivered) {
      if (all.has(msg.id)) return false;
      all.set(msg.id, { msg, delivered });
      return true;
    },
    history: (user) => [...all.values()].map((e) => e.msg).filter((m) => m.from === user || m.to === user),
    undelivered: (user) => [...all.values()].filter((e) => !e.delivered && e.msg.to === user).map((e) => e.msg),
    markDelivered(id) {
      const e = all.get(id);
      if (e) e.delivered = true;
    },
    // Like markDelivered, but only when `user` is the recipient of that message.
    acknowledge(user, id) {
      const e = all.get(id);
      if (!e || e.msg.to !== user) return false;
      e.delivered = true;
      return true;
    },
  };
}

module.exports = { jsonCodec, memoryStore };
