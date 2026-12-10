'use strict';

// ---------- helpers ----------
const $ = (id) => document.getElementById(id);

function uuid() {
  // crypto.randomUUID needs a secure context; fall back for plain http://192.168.x.x
  if (crypto.randomUUID) return crypto.randomUUID();
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

// Codec: the only place that knows the wire format. The server says which protocol it
// runs (/config.json): 1 = plain JSON, 2 = 8-digit UTF-8 byte length + JSON.
let proto = 1;
let needPw = false; // true when the server has accounts on
let accountPw = ''; // kept in memory only, to log in again after a reconnect
const utf8Length = (t) => new TextEncoder().encode(t).length;
const codec = {
  encode: (msg) => {
    const t = JSON.stringify(msg);
    return proto === 2 ? String(utf8Length(t)).padStart(8, '0') + t : t;
  },
  decode: (data) => {
    if (proto !== 2) return JSON.parse(data);
    if (typeof data !== 'string' || !/^\d{8}/.test(data)) throw new Error('bad prefix');
    const payload = data.slice(8);
    if (utf8Length(payload) !== Number(data.slice(0, 8))) throw new Error('length mismatch');
    return JSON.parse(payload);
  },
};

function serverUrl() {
  const override = new URLSearchParams(location.search).get('server');
  if (override) return override;
  if (location.protocol === 'http:' || location.protocol === 'https:') {
    return (location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host;
  }
  return 'ws://localhost:3001'; // opened from file:// -> mock server
}

// ---------- state (saved in localStorage, one copy per user name) ----------
// state = { convs: {peer: [msg...]}, unread: {peer: n}, seen: {id: true}, current: peer|null }
// our own msgs carry status: 'pending' (no ack yet) or 'sent' (acked)
let me = null;
let state = null;
let cipher = null; // {encrypt, decrypt} when "Encrypt messages" is on, otherwise null

function storeKey(name) { return 'chat-state-v1:' + name; }

function loadState(name) {
  try {
    const s = JSON.parse(localStorage.getItem(storeKey(name)));
    if (s && s.convs) return s;
  } catch (e) { /* ignore */ }
  return { convs: {}, unread: {}, seen: {}, current: null };
}

function save() {
  try { localStorage.setItem(storeKey(me), JSON.stringify(state)); } catch (e) { /* ignore */ }
}

// ---------- rendering ----------
function setStatus(online, text) {
  const el = $('status');
  el.textContent = text;
  el.className = online ? 'online' : 'offline';
}

function renderChats() {
  const nav = $('chats');
  nav.textContent = '';
  for (const peer of Object.keys(state.convs)) {
    const b = document.createElement('button');
    b.textContent = peer;
    if (peer === state.current) b.className = 'active';
    const n = state.unread[peer] || 0;
    if (n > 0) {
      const u = document.createElement('span');
      u.className = 'unread';
      u.textContent = n;
      b.appendChild(u);
    }
    b.onclick = () => openChat(peer);
    nav.appendChild(b);
  }
}

function renderLog() {
  const log = $('log');
  log.textContent = '';
  const list = state.convs[state.current] || [];
  for (const m of list) {
    const div = document.createElement('div');
    div.className = 'msg ' + (m.from === me ? 'me' : 'them');
    div.appendChild(document.createTextNode(m.body)); // text only, never HTML
    const meta = document.createElement('span');
    meta.className = 'meta';
    const time = new Date(m.ts).toLocaleTimeString();
    meta.textContent = m.from === me ? `${time} ${m.status === 'sent' ? '✓' : '⏳'}` : `${m.from} ${time}`;
    div.appendChild(meta);
    log.appendChild(div);
  }
  log.scrollTop = log.scrollHeight;
}

function sysLine(text) {
  const d = document.createElement('div');
  d.className = 'sys';
  d.textContent = text;
  $('log').appendChild(d);
  $('log').scrollTop = $('log').scrollHeight;
}

function openChat(peer) {
  peer = peer.trim();
  if (!peer) return;
  if (!state.convs[peer]) state.convs[peer] = [];
  state.current = peer;
  state.unread[peer] = 0;
  save();
  renderChats();
  renderLog();
}

// ---------- connection ----------
let socket = null;
let retry = 0;
let reconnectTimer = null;
const lastSent = {}; // id -> time we last sent it (memory only)

function isOpen() { return socket && socket.readyState === WebSocket.OPEN; }

function sendFrame(obj) {
  if (isOpen()) socket.send(codec.encode(obj));
}

// The server refused our login: stop reconnecting and show the login form again.
function backToLogin(text) {
  clearTimeout(reconnectTimer);
  if (socket) { const s = socket; socket = null; s.close(); }
  $('app').hidden = true;
  $('login').hidden = false;
  $('loginBtn').disabled = false;
  $('loginMsg').textContent = text;
}

function connect() {
  clearTimeout(reconnectTimer);
  setStatus(false, 'connecting…');
  const s = new WebSocket(serverUrl());
  socket = s;
  s.onopen = () => {
    if (socket !== s) return;
    retry = 0;
    setStatus(true, 'online');
    sendFrame({ type: 'login', id: 'login-' + me, from: me, ts: Date.now(), body: needPw ? accountPw : undefined });
    flush(true);
  };
  s.onmessage = (e) => onFrame(e.data);
  s.onclose = () => {
    if (socket !== s) return;
    socket = null;
    setStatus(false, 'offline – reconnecting…');
    const delay = Math.min(500 * 2 ** retry, 8000);
    retry++;
    reconnectTimer = setTimeout(connect, delay);
  };
  s.onerror = () => { /* onclose follows */ };
}

// send every message that has no ack yet (all of them if force, else only the stale ones)
function flush(force) {
  if (!isOpen()) return;
  const pending = [];
  for (const list of Object.values(state.convs)) {
    for (const m of list) if (m.from === me && m.status === 'pending') pending.push(m);
  }
  pending.sort((a, b) => a.ts - b.ts);
  const now = Date.now();
  for (const m of pending) {
    if (!force && lastSent[m.id] && now - lastSent[m.id] < 4000) continue;
    lastSent[m.id] = now;
    // plaintext stays on this phone; with encryption on the body is ciphertext (new IV, same id)
    sendFrame({ type: 'msg', id: m.id, from: m.from, to: m.to, ts: m.ts, body: cipher ? cipher.encrypt(m.body) : m.body });
  }
}

// Adds every stored message that this phone does not have yet (sent or received, any device).
function mergeHistory(all) {
  const touched = new Set();
  for (const m of all) {
    if (m.type !== 'msg') continue;
    const mine = m.from === me;
    const peer = mine ? m.to : m.from;
    if (!state.convs[peer]) state.convs[peer] = [];
    if (state.convs[peer].some((x) => x.id === m.id)) continue;
    if (!mine) state.seen[m.id] = true;
    let body = String(m.body);
    if (cipher) {
      try { body = cipher.decrypt(body); } catch (e) { body = '[cannot decrypt]'; }
    }
    state.convs[peer].push({ id: m.id, from: m.from, to: m.to, ts: m.ts, body, status: mine ? 'sent' : undefined });
    touched.add(peer);
  }
  for (const peer of touched) state.convs[peer].sort((x, y) => x.ts - y.ts);
  if (touched.size) { save(); renderChats(); renderLog(); }
}

function onFrame(data) {
  let m;
  try { m = codec.decode(data); } catch (e) { return; }
  if (!m || typeof m !== 'object') return;

  if (m.type === 'ack') {
    // Login accepted: ask for the full history, so a new device shows every old message too.
    if (m.ackId === 'login-' + me) sendFrame({ type: 'history', id: uuid(), from: me, ts: Date.now() });
    for (const list of Object.values(state.convs)) {
      const mine = list.find((x) => x.id === m.ackId);
      if (mine) mine.status = 'sent';
    }
    delete lastSent[m.ackId];
    save();
    renderLog();
  } else if (m.type === 'msg') {
    // always (re)ack, even if we have seen it before
    sendFrame({ type: 'ack', id: uuid(), from: me, to: m.from, ts: Date.now(), ackId: m.id });
    if (state.seen[m.id]) return;
    state.seen[m.id] = true;
    const peer = m.from;
    if (!state.convs[peer]) state.convs[peer] = [];
    let body = String(m.body);
    if (cipher) {
      try { body = cipher.decrypt(body); } catch (e) { body = '[cannot decrypt]'; }
    }
    state.convs[peer].push({ id: m.id, from: m.from, to: m.to, ts: m.ts, body });
    if (peer === state.current) renderLog();
    else state.unread[peer] = (state.unread[peer] || 0) + 1;
    save();
    renderChats();
  } else if (m.type === 'history') {
    let all = [];
    try { all = JSON.parse(m.body); } catch (e) { return; }
    mergeHistory(all);
  } else if (m.type === 'error') {
    if (m.body === 'wrong name or password') return backToLogin('Wrong name or password.');
    sysLine('error: ' + (m.body || m.message || JSON.stringify(m)));
  }
}

// ---------- sending ----------
function sendMessage(body) {
  if (!state.current) { sysLine('Open a chat first (type a name above).'); return; }
  const m = { id: uuid(), from: me, to: state.current, ts: Date.now(), body, status: 'pending' };
  state.convs[state.current].push(m);
  save();
  renderLog();
  flush(false);
}

function onSendClick() {
  const box = $('text');
  if (box.value.trim() === '') return;
  sendMessage(box.value); // raw text, exactly as typed
  box.value = '';
  box.focus();
}

// ---------- start ----------
function startApp(name, nextCipher) {
  me = name;
  cipher = nextCipher;
  state = loadState(me);
  try { localStorage.setItem('chat-me', me); } catch (e) { /* ignore */ }
  $('login').hidden = true;
  $('app').hidden = false;
  $('whoami').textContent = me + (cipher ? ' 🔒' : '');
  renderChats();
  if (state.current) openChat(state.current);
  connect();
  if (!flushTimer) flushTimer = setInterval(() => flush(false), 2000); // retry unacked msgs (half-dead sockets)
}
let flushTimer = null;

async function onLogin() {
  const n = $('name').value.trim();
  if (!n) return;
  if (needPw) {
    accountPw = $('acctPw').value;
    if (accountPw === '') { $('loginMsg').textContent = 'Type your account password.'; return; }
  }
  let c = null;
  if ($('encrypt').checked) {
    const pass = $('pass').value;
    if (pass === '') { $('loginMsg').textContent = 'Type the shared passphrase.'; return; }
    $('loginBtn').disabled = true;
    $('loginMsg').textContent = 'Deriving key…';
    try {
      const { makeCrypto } = await import('./e2e.js'); // loaded only when encryption is on
      c = await makeCrypto(pass);
    } catch (e) {
      $('loginMsg').textContent = 'Encryption could not start: ' + e.message;
      $('loginBtn').disabled = false;
      return;
    }
  }
  try { localStorage.setItem('chat-encrypt', $('encrypt').checked ? '1' : '0'); } catch (e) { /* ignore */ }
  startApp(n, c);
}
$('loginBtn').onclick = onLogin;
// Create the account on its own short connection, then the user presses Log in.
$('regBtn').onclick = () => {
  const n = $('name').value.trim();
  const pw = $('acctPw').value;
  if (!n || !pw) { $('loginMsg').textContent = 'Type a name and a password.'; return; }
  const s = new WebSocket(serverUrl());
  s.onopen = () => s.send(codec.encode({ type: 'register', id: 'reg-' + n, from: n, ts: Date.now(), body: pw }));
  s.onmessage = (e) => {
    let m = null;
    try { m = codec.decode(e.data); } catch (err) { /* ignore */ }
    $('loginMsg').textContent = m && m.type === 'ack' ? 'Registered. Now press Log in.' : (m && m.body) || 'Could not register.';
    s.close();
  };
  s.onerror = () => { $('loginMsg').textContent = 'Could not reach the server.'; };
};
$('pass').onkeydown = (e) => { if (e.key === 'Enter') $('loginBtn').click(); };
$('encrypt').onchange = () => { $('pass').hidden = !$('encrypt').checked; };
$('name').onkeydown = (e) => { if (e.key === 'Enter') $('loginBtn').click(); };
$('openBtn').onclick = () => { openChat($('peer').value); $('peer').value = ''; };
$('peer').onkeydown = (e) => { if (e.key === 'Enter') $('openBtn').click(); };
$('send').onclick = onSendClick;
$('text').onkeydown = (e) => {
  if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); onSendClick(); }
};
$('burst').onclick = () => { for (let i = 1; i <= 50; i++) sendMessage('msg ' + i); };
window.addEventListener('online', () => { if (!isOpen()) connect(); });

let saved = null;
try { saved = localStorage.getItem('chat-me'); } catch (e) { /* ignore */ }
if (saved) $('name').value = saved;
try {
  if (localStorage.getItem('chat-encrypt') === '1') { $('encrypt').checked = true; $('pass').hidden = false; }
} catch (e) { /* ignore */ }

// Ask the server how to talk to it (protocol, accounts). Without an answer (for example the
// page opened from a file for the mock server) the defaults stay: protocol 1, no password.
fetch('/config.json').then((r) => r.json()).then((cfg) => {
  proto = cfg.protocol === 2 ? 2 : 1;
  needPw = Boolean(cfg.auth);
  $('acctPw').hidden = !needPw;
  $('regBtn').hidden = !needPw;
}).catch(() => {});
