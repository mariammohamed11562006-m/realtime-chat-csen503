// Serves the files in client/ over HTTP, so a phone can open http://<laptop-ip>:3000.
const fs = require('node:fs');
const path = require('node:path');

const CLIENT_DIR = path.resolve(__dirname, '..', 'client');

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css',
  '.js': 'text/javascript',
};

function reply(res, status, type, body) {
  res.writeHead(status, { 'Content-Type': type, 'Cache-Control': 'no-cache' });
  res.end(body);
}

function serveStatic(req, res) {
  if (req.method !== 'GET') return reply(res, 405, 'text/plain', 'method not allowed');

  let url;
  try {
    url = decodeURIComponent(req.url.split('?')[0]); // drop ?x=1, turn %2f back into /
  } catch {
    return reply(res, 404, 'text/plain', 'not found'); // broken % escape
  }
  if (url === '/') url = '/index.html';

  // Resolve against client/ and refuse anything that ends up outside it (../ tricks).
  const file = path.resolve(CLIENT_DIR, '.' + url);
  if (url.includes('\0') || !file.startsWith(CLIENT_DIR + path.sep)) {
    return reply(res, 404, 'text/plain', 'not found');
  }

  fs.readFile(file, (err, data) => {
    if (err) return reply(res, 404, 'text/plain', 'not found'); // missing file or a folder
    reply(res, 200, TYPES[path.extname(file)] || 'application/octet-stream', data);
  });
}

module.exports = { serveStatic };
