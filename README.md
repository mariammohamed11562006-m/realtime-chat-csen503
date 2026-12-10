# realtime-chat-csen503
CSEN 503 Real-Time Client-Server Messaging System, Winter 2026

One laptop runs the server. Each team member's phone is a client (a mobile web page) on the same Wi-Fi or hotspot.

## How to run
- Install Node.js 22.5 or newer.
- `npm install` (downloads the libraries listed in `package.json`)
- `npm start` (server listens on port 3000 and prints the laptop's address)
- `npm test`
- Protocol 2 (length-prefixed JSON) instead of the default protocol 1 (plain JSON): PowerShell `$env:PROTOCOL="2"; npm start`. The server prints which protocol it runs. Clients must speak the same protocol, so switching needs a server restart.
- Scalability benchmark (latency and throughput with 1 to 32 clients, about 2 minutes): `node tools/scalability-bench.js`. Results and method: `docs/scalability.md`.
- Phones open `http://<laptop-ip>:3000`. Windows Firewall must allow Node.js.
- Live server metrics (active connections, messages per second, totals): `http://<laptop-ip>:3000/metrics`
- Print every frame the server receives, as it arrives (for the encryption demo): PowerShell `$env:LOG_MESSAGES="1"; npm start`

## Folders
- `server/`: WebSocket server. Users log in with a name and messages are routed to the `to` user. `contracts.js` describes the two hooks other roles implement: the message codec (role 2) and the message store (role 4). `defaults.js` has simple built-in versions of both. `heartbeat.js` pings every client every 5 s and drops any that stay silent (a phone in airplane mode is dropped within about 10 s). `metrics.js` produces the live statistics.
  - Message types the server handles: `login`, `msg`, `ack` (a client acknowledges a message it received, and only then is it marked delivered; anything unacknowledged is sent again at the next login), `history` (replies with the user's full history as a JSON list in `body`) and `register` (only when a password checker is plugged in, see `Authenticator` in `contracts.js`; then `login` must also carry the password in `body`).
- `client/`: phone web page, served by the server
- `tests/`: automated tests (`npm test`)
- `tools/`: benchmarks and the mock server
- `docs/`: design notes (`scalability.md`, `encryption.md`)

## Protocol 2: Length-Prefixed JSON

### Frame format

Protocol 2 encodes each message as:

`[8-digit length prefix][JSON payload]`

- The prefix consists of exactly 8 ASCII decimal digits.
- The prefix is zero-padded to 8 digits.
- The prefix represents the payload's length in **UTF-8 bytes**, not JavaScript characters.
- The JSON payload immediately follows the prefix. There is no separator.
- The maximum payload size is 99,999,999 bytes.

Example:

`00000029{"type":"msg","body":"Hello"}`

### Encoding

1. Validate that the input is a message object with a recognized message type.
2. Convert the message to JSON using `JSON.stringify()`.
3. Calculate the JSON payload's UTF-8 byte length.
4. Convert the length to an 8-digit, zero-padded prefix.
5. Concatenate the prefix and JSON payload.

### Decoding

1. Check that the input is a string containing at least 8 characters.
2. Read the first 8 characters as the length prefix.
3. Reject the message if the prefix contains non-digit characters.
4. Calculate the UTF-8 byte length of the remaining payload and compare it with the prefix.
5. Parse the payload using `JSON.parse()`.
6. Validate that the result is an object with a recognized message type.
7. Throw an Error if validation, length checking, or JSON parsing fails.

### Supported message types

The codec recognizes these six message types:

- `msg`
- `ack`
- `register`
- `login`
- `history`
- `error`

The optional fields depend on the message type, as described in `server/contracts.js`.

### Special characters and Unicode

The JSON encoding preserves Unicode text, including Arabic, as well as quotes, braces, pipes, backslashes, and multiple lines. JSON escaping ensures that special characters inside strings do not interfere with the frame format.

### WebSocket transport

Each WebSocket message carries exactly one complete Protocol 2 frame. WebSocket already preserves message boundaries, so the length prefix is part of the application-level protocol format rather than a mechanism for handling TCP packet fragmentation.

### Performance comparison plan

Protocol 2 will be compared with Protocol 1 using the same messages and test conditions.

The comparison will measure:

- **Encoded size:** total UTF-8 bytes of the encoded message.
- **Encoding time:** time required to encode a message.
- **Decoding time:** time required to decode a message.
- **End-to-end latency:** time from sending a message until its delivery acknowledgement is received.

Measurements should use the same message set, number of clients, and network conditions for both protocols. No benchmark results are claimed in this specification.