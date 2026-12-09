const test = require('node:test');
const assert = require('node:assert');
const http = require('node:http');
const { start } = require('../server/index.js');

// fetch() cleans up "/../" before sending, so attacks are sent with raw http.get instead.
function rawGet(port, path) {
  return new Promise((resolve, reject) => {
    http.get({ host: 'localhost', port, path }, (res) => {
      let body = '';
      res.on('data', (c) => (body += c));
      res.on('end', () => resolve({ status: res.statusCode, type: res.headers['content-type'], body }));
    }).on('error', reject);
  });
}

test('the server serves the client files with the right types', async () => {
  const server = await start(0);
  const port = server.address().port;

  const page = await rawGet(port, '/');
  assert.strictEqual(page.status, 200);
  assert.strictEqual(page.type, 'text/html; charset=utf-8');
  assert.ok(page.body.includes('<title>Chat</title>'));

  const js = await rawGet(port, '/app.js');
  assert.strictEqual(js.status, 200);
  assert.strictEqual(js.type, 'text/javascript');
  assert.ok(js.body.includes('WebSocket'));

  const css = await rawGet(port, '/style.css');
  assert.strictEqual(css.type, 'text/css');

  assert.strictEqual((await rawGet(port, '/?x=1')).status, 200); // query string is ignored
  server.close();
});

test('nothing outside client/ is served, and missing files give 404', async () => {
  const server = await start(0);
  const port = server.address().port;

  for (const bad of [
    '/../server/index.js',
    '/..%2fpackage.json',
    '/..%2Fserver%2Findex.js',
    '/%2e%2e/package.json',
    '/..\\package.json',
    '/%00',
    '/%zz',
    '/nope.html',
    '/missing/',
  ]) {
    const r = await rawGet(port, bad);
    assert.strictEqual(r.status, 404, `${bad} should be 404`);
    assert.ok(!r.body.includes('require('), `${bad} leaked a source file`);
  }
  server.close();
});

test('only GET is answered, and the metrics pages still work', async () => {
  const server = await start(0);
  const port = server.address().port;

  const post = await fetch(`http://localhost:${port}/`, { method: 'POST' });
  assert.strictEqual(post.status, 405);

  const m = await fetch(`http://localhost:${port}/metrics.json`);
  assert.strictEqual(m.status, 200);
  assert.ok(m.headers.get('content-type').includes('application/json'));
  assert.ok('activeConnections' in (await m.json()));

  const page = await (await fetch(`http://localhost:${port}/metrics`)).text();
  assert.ok(page.includes('Server metrics'));
  server.close();
});
