const { DatabaseSync } = require('node:sqlite');
const { mkdirSync } = require('node:fs');
const { dirname, resolve } = require('node:path');

// Synchronous methods match server/contracts.js. Keep the database on disk.
function sqliteStore(file = resolve(__dirname, '../data/chat.sqlite')) {
  if (file !== ':memory:') mkdirSync(dirname(resolve(file)), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec(`CREATE TABLE IF NOT EXISTS messages (
    seq INTEGER PRIMARY KEY AUTOINCREMENT, id TEXT NOT NULL UNIQUE,
    sender TEXT NOT NULL, recipient TEXT NOT NULL, ts INTEGER NOT NULL,
    payload TEXT NOT NULL, delivered INTEGER NOT NULL CHECK(delivered IN (0,1))
  ); CREATE INDEX IF NOT EXISTS pending_idx ON messages(recipient, delivered, seq);
  CREATE INDEX IF NOT EXISTS sender_idx ON messages(sender, seq);`);
  const insert = db.prepare('INSERT INTO messages(id,sender,recipient,ts,payload,delivered) VALUES(?,?,?,?,?,?) ON CONFLICT(id) DO NOTHING');
  const history = db.prepare('SELECT payload FROM messages WHERE sender=? OR recipient=? ORDER BY seq');
  const pending = db.prepare('SELECT payload FROM messages WHERE recipient=? AND delivered=0 ORDER BY seq');
  const mark = db.prepare('UPDATE messages SET delivered=1 WHERE id=?');
  const markFor = db.prepare('UPDATE messages SET delivered=1 WHERE id=? AND recipient=?');
  return {
    save(msg, delivered) {
      if (!msg || msg.type !== 'msg' || !['id','from','to','body'].every(k => typeof msg[k] === 'string') || !msg.id || !msg.from || !msg.to || !Number.isSafeInteger(msg.ts)) throw new Error('Invalid message');
      return Number(insert.run(msg.id,msg.from,msg.to,msg.ts,JSON.stringify(msg),delivered ? 1 : 0).changes) === 1;
    },
    history(user) { return history.all(user,user).map(r => JSON.parse(r.payload)); },
    undelivered(user) { return pending.all(user).map(r => JSON.parse(r.payload)); },
    markDelivered(id) { mark.run(id); },
    acknowledge(user,id) { return Number(markFor.run(id,user).changes) === 1; },
    close() { db.close(); }
  };
}
module.exports = { sqliteStore };
