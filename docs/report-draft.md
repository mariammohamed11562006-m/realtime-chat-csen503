# Report draft (content for the 3-page PDF)

Draft of the text only. Cut it to 3 pages at 11-12 pt, single-spaced, bullets. Every number below comes from `README.md`, `docs/scalability.md`, `docs/encryption.md` or the tests in this repo. The rows marked TODO need real measurements before the PDF is final.

## 1. System overview
- One laptop runs the server (Node.js, one process, port 3000). Each phone opens `http://<laptop-ip>:3000`, a mobile web page served by the same server, and talks to it over one WebSocket.
- Server core (`server/chat.js`): keeps a registry of connected users, validates every message, stores it, routes it to the recipient, and sends it again at the next login if the recipient never acknowledged it.
- Hooks: a codec (turns messages into text and back) and a store (saves messages) are plugged in through the contracts in `server/contracts.js`, so each protocol and each storage engine can be swapped without touching the core.
- A killed or silent phone is removed by a heartbeat (ping every 5 s, dropped if no pong by the next round, so within about 10 s). One failing client never affects the others: every connection and every message is wrapped in error handling.
- Live metrics at `/metrics`: active connections, logged-in users, total messages, messages per second.

## 2. Application-layer protocols (two, both over WebSocket)
- **Protocol 1, plain JSON:** one JSON object per WebSocket message.
- **Protocol 2, length-prefixed JSON:** 8 ASCII digits giving the payload length in UTF-8 bytes, then the JSON. Example: `00000029{"type":"msg","body":"Hello"}`. The receiver rejects a frame whose prefix is not 8 digits or whose length does not match.
- The server runs one protocol per start (`PROTOCOL=2 npm start`). The phone page asks `/config.json` which one is running, so phones need no settings.
- Special characters: JSON escaping keeps Arabic, quotes, braces, pipes, backslashes, literal `\n` and `\t`, and real line breaks intact in both protocols. Tested byte for byte.
- Message schema (both protocols): `type` (msg, ack, register, login, history, error), `id` (UUID made by the sender), `from`, `to`, `ts`, `body`, `ackId` (only in ack).

## 3. Reliability (no loss, no duplicates)
- The sender keeps each message queued until the server acknowledges it, and resends after reconnecting (phone page: offline queue in local storage, automatic reconnect with backoff).
- The server ack means "stored". A message counts as delivered only when the recipient sends its own ack. Anything unacknowledged is sent again at the next login.
- A receiver ignores any id it has already seen but still sends the ack again, so duplicates are harmless.
- Integration tests send 50 numbered messages in four scenarios (everyone online; recipient offline; sender resends everything after a reconnect; every message sent twice), on both protocols: nothing lost, nothing repeated.

## 4. Additional features
**Registration with persistent storage**
- `AUTH=1` turns on accounts: register once, then log in with a password. Passwords are stored salted and hashed (scrypt), never in plain text. An unknown name and a wrong password give the same error.
- `PERSIST=1` keeps messages in a SQLite file (`data/chat.sqlite`). A test restarts the server three times on one file: accounts, passwords, undelivered messages and history survive, and an acknowledged message is not delivered again.

**Symmetric end-to-end encryption**
- AES-256-GCM, key from a shared passphrase with PBKDF2-HMAC-SHA256 (100000 iterations), a fresh 12-byte IV per message. `body = base64(IV || ciphertext || tag)`.
- Encryption runs in the phone's browser with a pure-JavaScript library, because `crypto.subtle` does not exist on plain `http://192.168.x.x`.
- The server, its log and the database file only ever hold ciphertext (checked by a test that also uses accounts and a restart). A wrong passphrase makes decryption fail instead of showing garbage.
- Limits: one shared passphrase, no forward secrecy, `from`, `to`, `ts` and sizes stay visible.

## 5. Performance metrics (three)
**Metric 1: scalability (1 to 32 clients, loopback, protocol 1, in-memory store)**

| Clients | Median latency (ms) | 95th pct (ms) | Throughput (msg/s) | Lost |
|---|---|---|---|---|
| 1 | 0.60 to 0.76 | 1.0 to 1.3 | 31000 to 40000 | 0 |
| 4 | 0.59 to 0.67 | 1.1 to 1.3 | 22000 to 35000 | 0 |
| 32 | 1.9 | 3.7 to 3.8 | 22000 to 29000 | 0 |

- The ranges are two full runs; run-to-run variation is about 30%, so read the trend. Latency rises about 3x for 32x the clients. Throughput stays flat because one Node.js event loop uses one CPU thread.

**Metric 2: protocol 1 versus protocol 2 (local, 3 runs)**

| | Protocol 1 | Protocol 2 |
|---|---|---|
| Size of a short English message | 89 bytes | 97 bytes (+8 for the prefix) |
| Encode + decode time | 0.450 us | 1.062 us |
| End-to-end latency, mean | 0.296 ms | 0.250 ms |

- Protocol 2 costs 8 bytes and more processing but checks frame length. The latency difference is small and does not prove one is faster.

**Metric 3: cost of encryption**

| | Plain | Encrypted |
|---|---|---|
| End-to-end latency, mean (laptop) | 0.071 ms | 0.086 ms |
| Body size for 20 characters | 20 bytes | 64 base64 characters |

- Key derivation takes about 0.13 s once per login on the laptop. Encrypt + decrypt takes 10 to 55 us per message. Wi-Fi delay is in milliseconds, so the cost is almost invisible.
- TODO (Mariam): latency near versus far from the hotspot with real phones, 30 messages each, with a short explanation. This is the one measurement not yet taken.

## 6. Testing
- `npm test` runs 58 automated checks: routing and special characters, killed client and offline delivery, duplicate ids, heartbeat, error isolation, both protocols, history, acknowledgements, accounts, persistence across restarts, encryption with accounts, static file serving.
- Manual checks on real phones (see `docs/phone-test-checklist.md`): numbered messages online and in airplane mode, a killed phone, connection count back down within about 10 s.

## 7. Team and roles
- Student 1, Ziad: server core, hooks, heartbeat, metrics, integration tests, scalability benchmark, protocol and account wiring.
- Student 2, Youssef: protocol 2 codec, protocol specification and comparison benchmark.
- Student 3, Mariam: phone page, offline queue and reconnect, end-to-end encryption and its benchmark.
- Student 4, Abdullah: SQLite message store, account storage and password hashing, load test.

## 8. Known limits (say them before the TA asks)
- Benchmarks run on loopback on one laptop, so they exclude Wi-Fi delay.
- The SQLite store is slower per message than the in-memory store; the scalability numbers use memory.
- Passwords travel unencrypted over plain `http://` and `ws://` on the local network (no TLS), so accounts protect names, not the wire.
- Encrypted chats share one passphrase.
