# realtime-chat-csen503
CSEN 503 Real-Time Client-Server Messaging System, Winter 2026

One laptop runs the server. Each team member's phone is a client (a mobile web page) on the same Wi-Fi or hotspot.

## How to run
- Install Node.js 22.5 or newer.
- `npm install` (downloads the libraries listed in `package.json`)
- `npm start` (server listens on port 3000 and prints the laptop's address)
- `npm test`
- Phones open `http://<laptop-ip>:3000`. Windows Firewall must allow Node.js.

## Folders
- `server/`: WebSocket server. Users log in with a name and messages are routed to the `to` user. `contracts.js` describes the two hooks other roles implement: the message codec (role 2) and the message store (role 4). `defaults.js` has simple built-in versions of both.
- `client/`: phone web page (empty for now)
- `tests/`: automated tests
- `tools/`: load-test client and mock server (empty for now)
- `docs/`: reference documents and design notes (empty for now)
