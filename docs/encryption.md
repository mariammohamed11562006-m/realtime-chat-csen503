# End-to-end encryption (extra feature)

## What it does
- Message text is encrypted on the sender's phone and decrypted on the receiver's phone.
- The server only ever sees ciphertext in the `body` field. It still routes messages using `type`, `id`, `from`, `to` and `ts`, which stay readable.
- Switched on with the "Encrypt messages" checkbox on the login screen.

## How it works
- **Algorithm:** AES-256-GCM. GCM encrypts and also adds an authentication tag, so a wrong key or a changed message is detected (decryption throws) instead of giving garbage.
- **Key sharing:** all users type the same passphrase on their own phone. The key is derived on the phone, so the key and the passphrase never pass through the server.
- **Key derivation:** PBKDF2-HMAC-SHA256, 100000 iterations, fixed application salt `csen503-chat-v1`, 32-byte output. It is done once per login and then reused. The many iterations make guessing a weak passphrase slow.
- **IV:** 12 random bytes, new for every message and never reused. Reusing an IV with the same key would break GCM's security.
- **Library:** `@noble/ciphers` 2.5.0 (AES-GCM) and `@noble/hashes` 2.5.0 (PBKDF2, SHA-256), MIT license, pure JavaScript. The browser's `crypto.subtle` does not exist on plain `http://192.168.x.x`, so it could not be used. Only the needed files are copied unchanged into `client/vendor/` (the page has no build step).
- **Message format:** the schema is unchanged. `body = base64( IV (12 bytes) || ciphertext || tag (16 bytes) )`.
- **Resends:** a message keeps its `id` when it is resent after a reconnect. Each resend is encrypted again with a new IV. The receiver ignores ids it has already seen, so nothing is shown twice, and it still acks again.
- **Wrong passphrase:** decryption fails and the receiver shows `[cannot decrypt]`.
- **Code:** `client/e2e.js` (encrypt/decrypt), `client/app.js` (checkbox, passphrase field, calls), `tests/e2e.test.js`, `tools/crypto-bench.js`.

## Known limits
- One shared passphrase for everyone: anyone who knows it can read every message, and a weak passphrase can be guessed offline.
- The salt is fixed, so the same passphrase always gives the same key on every installation.
- No forward secrecy: if the passphrase leaks, old recorded messages can be decrypted.
- The server (and anyone on the Wi-Fi) still sees who talks to whom (`from`, `to`), when (`ts`) and the message sizes.
- The passphrase is typed by hand and must be shared outside the app.
- Old ciphertext can be replayed by someone who recorded it (the app ignores repeated ids only while it remembers them).
- The chat history saved in the phone's browser storage is plaintext.
- Key derivation runs in pure JavaScript, so on a phone login with encryption takes longer than on the laptop.

## Measurements
Setup for the tables below: Node v26.14.0 on a Windows laptop, one machine and one clock (`node tools/crypto-bench.js`), no network distance involved.

### Table 1: cost of encryption (unencrypted is the baseline)
Key derivation, 10 samples:

| mean (ms) | median (ms) | 95th pct (ms) | min (ms) | max (ms) |
|---|---|---|---|---|
| 130.5 | 134.1 | 150.6 | 112.8 | 150.6 |

Encrypt + decrypt per message (10000 runs each) and size:

| body (chars) | plain bytes | sent body (base64 chars) | overhead (bytes) | encrypt+decrypt (us per message) |
|---|---|---|---|---|
| 20 | 20 | 64 | 44 | 9.6 |
| 200 | 200 | 304 | 104 | 18.3 |
| 2000 | 2000 | 2704 | 704 | 54.3 |

End-to-end latency through the real server, 2 clients, 200 numbered messages per mode, 20-character bodies, sent one at a time. Time is measured from before encryption to after decryption:

| mode | mean (ms) | median (ms) | 95th pct (ms) |
|---|---|---|---|
| plain | 0.071 | 0.069 | 0.119 |
| encrypted | 0.086 | 0.078 | 0.137 |

- The key is derived once, about 0.13 s on the laptop, so it is not paid per message.
- Encrypting and decrypting one message takes 10 to 55 microseconds, which is tiny next to Wi-Fi delay (milliseconds).
- Size overhead is a fixed 28 bytes (IV and tag) plus base64, which makes the body about 4/3 larger (44 bytes more for 20 characters, 704 more for 2000).
- On the laptop the extra latency of encryption is about 0.01 ms, so encryption has almost no visible cost for chat messages.

### Table 2: latency near vs far from the hotspot (real phones)
Optional extra measurement, not one of the three metrics reported in `report.pdf` (those are scalability, protocol 1 versus 2, and encrypted versus plain). Not taken yet. To do it: 30 messages near and 30 messages far, describe the distance and the walls in between, record send-to-receive time (browser console time stamps or the metrics page), and add the table, then 3 to 4 sentences explaining the numbers.

| position | distance / walls | messages | mean (ms) | median (ms) | 95th pct (ms) |
|---|---|---|---|---|---|
| near | | 30 | | | |
| far | | 30 | | | |
