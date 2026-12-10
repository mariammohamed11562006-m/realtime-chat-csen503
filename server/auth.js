const { DatabaseSync } = require('node:sqlite');
const { mkdirSync } = require('node:fs');
const { dirname, resolve } = require('node:path');
const { randomBytes, scryptSync, timingSafeEqual } = require('node:crypto');

// Separate account store; uses the same SQLite file as the message store.
function authStore(file = resolve(__dirname, '../data/chat.sqlite')) {
  if (file !== ':memory:') mkdirSync(dirname(resolve(file)), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec('CREATE TABLE IF NOT EXISTS users (name TEXT PRIMARY KEY, salt TEXT NOT NULL, hash TEXT NOT NULL)');
  const addUser = db.prepare('INSERT INTO users VALUES(?,?,?) ON CONFLICT(name) DO NOTHING');
  const getUser = db.prepare('SELECT salt,hash FROM users WHERE name=?');
  const exists = db.prepare('SELECT 1 FROM users WHERE name=?');
  const valid = (name,password) => typeof name === 'string' && name.trim() === name && name.length > 0 && name.length <= 64 && typeof password === 'string' && password.length >= 8 && password.length <= 256;
  return {
    register(name,password) {
      if (!valid(name,password)) return false;
      const salt = randomBytes(16).toString('hex');
      const hash = scryptSync(password,salt,64).toString('hex');
      return Number(addUser.run(name,salt,hash).changes) === 1;
    },
    authenticate(name,password) {
      if (!valid(name,password)) return false;
      const row = getUser.get(name);
      if (!row) return false;
      return timingSafeEqual(Buffer.from(row.hash,'hex'),scryptSync(password,row.salt,64));
    },
    hasUser(name) { return !!exists.get(name); },
    close() { db.close(); }
  };
}
module.exports = { authStore };
