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

### Performance comparison plan

Protocol 2 will be compared with Protocol 1 using the same messages and test conditions.

The comparison will measure:

- **Encoded size:** total UTF-8 bytes of the encoded message.
- **Encoding time:** time required to encode a message.
- **Decoding time:** time required to decode a message.
- **End-to-end latency:** time from sending a message until its delivery acknowledgement is received.

Measurements should use the same message set, number of clients, and network conditions for both protocols. No benchmark results are claimed in this specification.