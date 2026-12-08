const { WebSocketServer } = require('ws');
const { randomUUID } = require('node:crypto');
const wss = new WebSocketServer({ port: 3001 });
console.log('mock server listening on ws://localhost:3001');

wss.on('connection', (socket) => {
  console.log('client connected');
    
    let name = null;

  setTimeout(() => {
    if (name && socket.readyState === 1) {
      socket.send(JSON.stringify({
        type: 'msg', id: randomUUID(), from: 'bot', to: name, ts: Date.now(), body: 'hi, I wrote first!',
      }));
    }
  }, 3000);
    socket.on('message', (data) => {
    const msg = JSON.parse(data.toString());
    console.log('got:', msg);
      if (msg.type === 'login') name = msg.from;
     if (msg.type === 'login' || msg.type === 'msg')  {
      socket.send(JSON.stringify({ type: 'ack', ackId: msg.id }));
    }
        if (msg.type === 'msg') {
      socket.send(JSON.stringify({
        type: 'msg', id: randomUUID(), from: 'bot', to: msg.from, ts: Date.now(), body: 'echo: ' + msg.body,
      }));
    }
  });
});