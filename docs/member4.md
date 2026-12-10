# Student 4 handoff (Abdullah)
Branch suggestion: feature/abdullah-storage. PR link: pending (create under your own account).

Files: server/db.js, server/auth.js, tools/storage.test.js, tools/load-test.js, tools/member4.md.

## Run
Node 22.13+ recommended. `npm.cmd ci` on Windows PowerShell.
`node --test tools/storage.test.js` (3 passed in development, Node 22.16).
For the current main server, run `npm.cmd start` in one terminal, then `node tools/load-test.js ws://localhost:3000 4 10 login` in another. This tests current routing, not persistent integration. For a JSON echo mock, use its actual port and mode `echo` instead of `login`; this measures round-trip echo latency, not recipient delivery. For an integrated server implementing registration/login ACKs with password field, use `auth` mode. Confirm mock behavior with Student 3 before running. Only test your team's server.

## Design
- SQLite message store: unique ID, insertion order, JSON payload preserving exact text, recipient delivery flag. Prepared SQL statements bind values instead of interpolating them.
- `sqliteStore()` in server/db.js implements synchronous save/history/undelivered/markDelivered; `acknowledge(user,id)` optionally checks recipient ownership. `close()` releases the database.
- `authStore()` in server/auth.js stores account names, random salts and scrypt hashes, verifies with timingSafeEqual. Both factories default to data/chat.sqlite. Use the same explicit file path if overriding. Separate in-memory stores are independent.
- Tests cover duplicate IDs without mutation, private history, exact special characters, pending messages, recipient acknowledgement, wrong passwords, and 50 offline messages plus accounts surviving reopen.
- Load test creates unique simulated accounts, sends numbered messages, tracks UUIDs and recipient/text, measures elapsed time with performance.now().

## Student 1 integration request (no changes to your files made)
- Import `{ sqliteStore }` from `./db` and pass `store: sqliteStore()` in your start hooks; coordinate lifecycle/close.
- Import `{ authStore }` from `./auth` and wire register/authenticate into register/login handlers. Agree password field with Students 2/3; do not log credentials and use secure transport. Authenticate before replacing an existing session or exposing history. Derive history user from authenticated session, not arbitrary request fields.
- Save new messages as undelivered, ACK the sender after durable save (also ACK duplicate IDs without forwarding duplicates). Mark delivery only after authenticated recipient ACK, using acknowledge(user,id). Replay pending on reconnect; clients dedup and ACK repeats. Current main marks delivery before recipient ACK and does not handle registration/history/ACK.
- Add storage test command to your test workflow if desired; Student 4 did not edit package.json or tests/.

## Status / limitations
Latest supplied main has no Student 3 mock server. Actual mock test pending. ws dependency was not cached in development environment; updated load-test syntax checked, not network-tested. Previous standalone persistent test server results on Abdullah's laptop: 2 clients 20/20, 48.64 ms, 209.42 msg/s; 4 clients 40/40, 141.15 ms, 127.20 msg/s; 8 clients 80/80, 490.31 ms, 78.05 msg/s; zero missing/duplicates/wrong recipients. These are old-version local results, not final Wi-Fi or current branch measurements. Re-run after integration. Synchronous scrypt and SQLite can block the event loop; test scalability. No group chat implemented (optional).

### Mariam mock server
Run `node tools/mock-server/server.js` in terminal 1, then `node tools/load-test.js ws://localhost:3001 4 10 mock` in terminal 2. Mock mode logs in, correlates bot echoes by unique token in the body, and measures round-trip echo latency, not peer delivery. The unsolicited bot greeting is ignored. Actual mock test results are pending; do not report them as measured until run.
