# realtime-chat-csen503
CSEN 503 Real-Time Client-Server Messaging System, Winter 2026

One laptop runs the server. Each team member's phone is a client (a mobile web page) on the same Wi-Fi or hotspot.

## How to run
- Install Node.js 22.5 or newer.
- `npm install` (downloads the libraries listed in `package.json`)
- `npm start` (server listens on port 3000 and prints the laptop's address)
- `npm test`
- Protocol 2 (length-prefixed JSON) instead of the default protocol 1 (plain JSON): PowerShell `$env:PROTOCOL="2"; npm start`. The server prints which protocol it runs. Clients must speak the same protocol, so switching needs a server restart.
- Save messages to disk so they survive a server restart (`data/chat.sqlite`): `$env:PERSIST="1"; npm start`
- Accounts (registration with a password, stored salted and hashed in the same database file): `$env:AUTH="1"; npm start`. The phone page then shows a password field and a Register button. Switches combine, for example `$env:PROTOCOL="2"; $env:PERSIST="1"; $env:AUTH="1"; npm start`. `DB_FILE` picks another database file.
- The phone page asks the server (`/config.json`) which protocol is running and whether passwords are needed, so phones need no settings.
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
- `report.pdf`: the 3-page report (protocols, features, three performance metrics). Rebuild it after editing `docs/make-report.py`: `python docs/make-report.py`. `docs/phone-test-checklist.md` lists the checks to run on real phones.


## Protocol 1: Plain JSON

### Message format

Protocol 1 sends each message as a plain JSON string.

Example:

`{"type":"msg","from":"alice","to":"bob","body":"Hello"}`

- The message is converted to JSON using `JSON.stringify()`.
- There is no length prefix or additional separator.
- The receiver converts the JSON string back into an object using `JSON.parse()`.
- Each WebSocket message carries one complete JSON message.

### Supported message types

The message contract defines six types:

- `msg`: a chat message sent from one user to another.
- `ack`: acknowledges an operation or message.
- `register`: registration message.
- `login`: identifies the user connecting to the server.
- `history`: requests or represents message history.
- `error`: reports an error.

### Message fields

The fields are optional depending on the message type:

- `type`: identifies the message type.
- `id`: sender-generated message ID, used to detect duplicates.
- `from`: sender's username.
- `to`: recipient's username.
- `ts`: message timestamp in milliseconds.
- `body`: message text or base64 ciphertext.
- `ackId`: identifies the message being acknowledged.

### Rules

- The message must be valid JSON.
- The server uses the `type` field to decide how to process a message.
- The codec uses `JSON.stringify()` for encoding and `JSON.parse()` for decoding.
- The default Protocol 1 codec does not perform additional message-type validation.
- Invalid JSON causes decoding to fail and the server sends an error response.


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


### Browser-side implementation (Student 3)

The browser client must use the same Protocol 2 frame format as the server:

`[8-digit length prefix][JSON payload]`

**Encoding in the browser:**

1. Convert the message object to JSON using `JSON.stringify(message)`.
2. Use `TextEncoder` to calculate the UTF-8 byte length of the JSON payload.
3. Convert the byte length to a string and pad it to 8 digits using `padStart(8, "0")`.
4. Concatenate the prefix and JSON payload.
5. Send the resulting frame through the WebSocket.

Example:

```javascript
function encodeMessage(message) {
    const payload = JSON.stringify(message);
    const length = new TextEncoder().encode(payload).length;
    const prefix = String(length).padStart(8, "0");

    return prefix + payload;
}
```

**Decoding in the browser:**

1. Read the first 8 characters as the length prefix.
2. Check that the prefix contains exactly 8 decimal digits.
3. Extract the JSON payload using `slice(8)`.
4. Calculate its UTF-8 byte length using `TextEncoder`.
5. Compare the calculated length with the prefix.
6. Parse the payload using `JSON.parse`.
7. Validate the message type before processing it.

**Invalid frames:**

- Reject a frame if it is shorter than 8 characters.
- Reject a frame if its prefix is not exactly 8 decimal digits.
- Reject a frame if the declared length does not match the actual UTF-8 byte length.
- Reject a frame if its JSON payload is invalid or its message type is unknown.
- Handle invalid frames without crashing the client.
- The server responds to an invalid incoming frame with an error message.

**Example frames:**

1. English message — 29 UTF-8 bytes:

   `00000029{"type":"msg","body":"Hello"}`

2. Arabic message — 34 UTF-8 bytes:

   `00000034{"type":"msg","body":"مرحبا"}`

3. Message containing special characters — 31 UTF-8 bytes:

   `00000031{"type":"msg","body":"A|B {x}"}`

**Important:** JavaScript string `.length` counts UTF-16 code units, not UTF-8 bytes. Always use `TextEncoder` to calculate the payload length. The browser and server must calculate the length in the same way.


## How the protocols differ

### Framing

- **Protocol 1:** sends the JSON payload directly without a length prefix.
- **Protocol 2:** adds an 8-digit length prefix before the JSON payload.
- Both protocols use WebSocket messages, which preserve message boundaries.

### Message size

- **Protocol 1:** has no additional framing bytes.
- **Protocol 2:** adds 8 bytes to every encoded message.
- The extra prefix makes the payload length explicit.

### Encoding and decoding cost

- **Protocol 1:** uses `JSON.stringify()` and `JSON.parse()`.
- **Protocol 2:** performs JSON encoding and decoding plus prefix creation, length calculation, and validation.
- Protocol 2 therefore performs more processing.

### Error handling

- **Protocol 1:** invalid JSON causes `JSON.parse()` to fail.
- **Protocol 2:** rejects invalid prefixes, incorrect payload lengths, invalid JSON, and unsupported message types.
- Both protocols allow the server to catch decoding errors and respond with an error message.

### Best use

- **Protocol 1:** suitable when simplicity and lower encoding/decoding overhead are priorities.
- **Protocol 2:** suitable when explicit payload-length validation and stricter frame checking are priorities.

## Protocol comparison results

### Test environment

- **Operating system:** Windows x64
- **Processor:** Intel Core i7-1065G7 @ 1.30 GHz
- **Node.js:** v26.14.0
- **Clients:** 2 WebSocket clients (Alice and Bob)
- **Latency messages:** 200 per protocol per run
- **Encoding/decoding:** 100,000 iterations per protocol per run
- **Runs:** 3
- **Latency measurement:** time from sending a message until Bob receives it, using the same machine and clock.

### Encoded size

| Message | Protocol 1 | Protocol 2 |
|---|---:|---:|
| Short English | 89 bytes | 97 bytes |
| Arabic | 94 bytes | 102 bytes |
| 1 KB body | 1,108 bytes | 1,116 bytes |

Protocol 2 adds exactly 8 bytes to each encoded message because of its length prefix.

### Average encoding and decoding time

The following values are averages of three runs, in microseconds per message.

| Protocol | Run 1 | Run 2 | Run 3 | Average |
|---|---:|---:|---:|---:|
| Protocol 1 | 0.438 | 0.446 | 0.465 | 0.450 |
| Protocol 2 | 1.048 | 1.076 | 1.063 | 1.062 |

Protocol 1 was faster in this test because it performs less processing. Protocol 2 also calculates and validates the length prefix.

### End-to-end latency

Values are in milliseconds.

| Protocol | Measurement | Run 1 | Run 2 | Run 3 | Average |
|---|---|---:|---:|---:|---:|
| Protocol 1 | Mean | 0.313 | 0.299 | 0.276 | 0.296 |
| Protocol 1 | Median | 0.253 | 0.241 | 0.232 | 0.242 |
| Protocol 1 | P95 | 0.778 | 0.814 | 0.466 | 0.686 |
| Protocol 2 | Mean | 0.263 | 0.236 | 0.250 | 0.250 |
| Protocol 2 | Median | 0.220 | 0.216 | 0.208 | 0.215 |
| Protocol 2 | P95 | 0.458 | 0.670 | 0.724 | 0.617 |

### Interpretation

- Protocol 1 produces smaller messages because it does not add a length prefix.
- Protocol 1 has lower encoding and decoding time in these tests.
- Protocol 2 had slightly lower measured latency in these three local runs.
- The latency difference is small and does not prove Protocol 2 is inherently faster.
- The benchmark uses a local server, so results may differ on a real network.
- Protocol 2 provides stricter frame validation at the cost of additional bytes and processing.