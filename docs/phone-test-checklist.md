# Phone test checklist (do this before the demo)

You need: the laptop (server), at least two phones (three or four is better), one phone hotspot or a Wi-Fi without client isolation. Do not use the university Wi-Fi.

## Setup
1. Laptop: join the hotspot. Windows Firewall must allow Node.js on Private and Public networks.
2. Laptop terminal in the project folder: `npm start`. It prints `http://<ip>:3000`.
3. Open `http://<ip>:3000/metrics` on the laptop and keep it visible. Connections should be 0.
4. Each phone: join the same hotspot, set auto-lock to 10 minutes or more, open `http://<ip>:3000`, and log in with a different name.
   - Expected: the status next to the name says online, and `/metrics` shows one more connection per phone.
   - If a phone cannot load the page: wrong Wi-Fi, firewall, or the hotspot isolates clients.

## Check 1: the TA's special-character message (rubric trap)
Phone A opens a chat with phone B and sends this exactly, including the real line breaks (Shift+Enter):

```
مرحبا "quotes" {braces} | pipe \ backslash literal \n and \t
line two
line three
```

- Expected: on phone B it looks identical, as one message, with the literal `\n` and `\t` still showing as characters and three real lines.
- Send five quick messages in a row: they must arrive as five separate messages, not merged and not split.

## Check 2: numbered messages, online
1. Phone A: press "Test: send 50 numbered messages" (it sends `msg 1` to `msg 50`).
2. Expected on phone B: 50 messages, in order, none missing, none twice.

## Check 3: numbered messages, airplane mode
1. Phone B: switch on airplane mode.
2. Phone A: press the 50-message button again, or send some numbered messages.
3. Phone B: airplane mode off. Wait a few seconds without refreshing the page.
- Expected: every missed message appears, once each. The page reconnects by itself.
- Also try the reverse: phone A in airplane mode, type messages (they stay pending), turn it off, and check that B gets each exactly once.

## Check 4: a killed client does not affect the others
1. Three phones logged in: note the connection count on `/metrics`.
2. Kill one phone's browser tab (or switch the phone off).
3. The other two keep chatting without any delay.
- Expected: the active-connection count drops by one within about 10 seconds.

## Check 5: server restart (only with the storage switches)
1. Laptop: stop the server (Ctrl+C), start with `$env:PERSIST="1"; $env:AUTH="1"; npm start`.
2. Phones: reload, Register (name and a password of 8 or more characters), then Log in.
3. Send a message to a phone that is offline. Stop and restart the server with the same switches.
4. The offline phone logs in: it receives the message. Wrong password: it must show "Wrong name or password."
5. Note: with these switches every phone needs an account.

## Check 6: protocol 2 and encryption
1. Restart with `$env:PROTOCOL="2"; npm start`. Phones reload and chat normally; nothing to set on the phones.
2. Encryption: on every phone tick "Encrypt messages" and type the same passphrase (login takes a second longer). Chat normally.
3. To show the server sees only ciphertext: restart the server with `$env:LOG_MESSAGES="1"` and show the printed `body` values.

## Check 7: near versus far measurement (the missing metric)
1. Phone A and phone B near the hotspot: send 30 numbered messages, record send-to-receive times (browser console timestamps or the metrics page).
2. Move phone B far away or behind walls and repeat 30 messages.
3. Fill the table in `docs/encryption.md` (Table 2) with distance, walls, mean, median and 95th percentile.

## Before the slot
- Charge the phones, keep the laptop plugged in, close other programs.
- Rehearse the 5 minutes with a timer: connect, special-character message, numbered messages, airplane mode, killed phone with the metrics page, then the two extra features.
- If anything fails, write down the exact step and what you saw, and bring it back to Claude.
