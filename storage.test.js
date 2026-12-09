const test = require('node:test');
const assert = require('node:assert/strict');
const { mkdtempSync, rmSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { sqliteStore } = require('../server/db');
const { authStore } = require('../server/auth');
const message = (id,from='a',to='b') => ({type:'msg',id,from,to,ts:123,body:'مرحبا | "hello"\n\\ literal \\n \\t { }\t'});
test('registration and password verification', () => {
 const a=authStore(':memory:'); try {
 assert.equal(a.register('a','password123'),true);
 assert.equal(a.register('a','different123'),false);
 assert.equal(a.authenticate('a','password123'),true);
 assert.equal(a.authenticate('a','different123'),false);
 assert.equal(a.authenticate('unknown','password123'),false);
 assert.equal(a.register('b','short'),false);
 } finally {a.close();}
});
test('store contract, privacy, exact text and recipient acknowledgement', () => {
 const s=sqliteStore(':memory:'); try {
 const a=message('1'),b=message('2','b','a'),c=message('3','c','b');
 assert.equal(s.save(a,false),true); assert.equal(s.save({...a,body:'changed'},true),false);
 s.save(b,true); s.save(c,false);
 assert.deepEqual(s.history('a'),[a,b]); assert.deepEqual(s.undelivered('b'),[a,c]);
 assert.equal(s.acknowledge('a','1'),false); assert.equal(s.acknowledge('b','1'),true);
 s.markDelivered('3'); assert.deepEqual(s.undelivered('b'),[]); assert.deepEqual(s.history('a'),[a,b]);
 } finally {s.close();}
});
test('accounts and 50 offline messages survive reopening the same file', () => {
 const dir=mkdtempSync(join(tmpdir(),'chat-store-')); const file=join(dir,'chat.db');
 let s,a; try {
 s=sqliteStore(file); a=authStore(file); a.register('b','password123');
 const messages=Array.from({length:50},(_,i)=>message(String(i)));
 for(const m of messages) s.save(m,false);
 s.close(); s=null; a.close(); a=null; s=sqliteStore(file); a=authStore(file);
 assert.equal(a.authenticate('b','password123'),true); assert.deepEqual(s.undelivered('b'),messages);
 for(const m of messages){assert.equal(s.save(m,false),false);s.markDelivered(m.id);}
 assert.deepEqual(s.undelivered('b'),[]); assert.deepEqual(s.history('b'),messages);
 } finally {if(s)s.close();if(a)a.close();rmSync(dir,{recursive:true,force:true});}
});
