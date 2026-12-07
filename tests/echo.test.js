const test = require('node:test');
const assert = require('node:assert');
const WebSocket = require('ws');
const { start } = require('../server/index.js');

// The TA's special-character test: Arabic, quotes, braces, pipe, backslash,
// literal \n and \t typed as characters, and real line breaks.
const TRICKY = 'مرحبا "q" {a:1} | \\ \\n \\t\nline2\nline3';

test('echo returns the exact text, including special characters', async () => {
  const server = await start(0); // port 0 = let the OS pick a free port
  const ws = new WebSocket(`ws://localhost:${server.address().port}`);
  await new Promise((resolve) => ws.on('open', resolve));

  const reply = new Promise((resolve) => ws.on('message', (d) => resolve(d.toString())));
  ws.send(TRICKY);
  assert.strictEqual(await reply, TRICKY);

  ws.close();
  server.close();
});
