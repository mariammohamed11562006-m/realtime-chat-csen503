"""Builds report.pdf (the 3-page report) from the text below.
Run from the repo root:  python docs/make-report.py   (needs: pip install reportlab pypdf)
Edit the text here, run it again, and commit the new report.pdf.
"""
from reportlab.lib.pagesizes import letter
from reportlab.lib.styles import ParagraphStyle
from reportlab.lib.units import inch
from reportlab.lib import colors
from reportlab.platypus import SimpleDocTemplate, Paragraph, Spacer, Table, TableStyle, ListFlowable, ListItem
from pypdf import PdfReader

FONT = 11
body = ParagraphStyle('body', fontName='Helvetica', fontSize=FONT, leading=FONT * 1.2)
h1 = ParagraphStyle('h1', parent=body, fontName='Helvetica-Bold', fontSize=13, leading=15.6, spaceBefore=7, spaceAfter=2)
title = ParagraphStyle('title', parent=body, fontName='Helvetica-Bold', fontSize=16, leading=19, spaceAfter=1)
cell = ParagraphStyle('cell', parent=body, fontSize=10, leading=11.5)


def bullets(items):
    return ListFlowable([ListItem(Paragraph(t, body), leftIndent=14, spaceAfter=0) for t in items],
                        bulletType='bullet', start='•', leftIndent=14, bulletFontSize=FONT)


def table(rows, widths):
    data = [[Paragraph(('<b>%s</b>' if r == 0 else '%s') % c, cell) for c in row] for r, row in enumerate(rows)]
    t = Table(data, colWidths=[w * inch for w in widths])
    t.setStyle(TableStyle([('GRID', (0, 0), (-1, -1), 0.5, colors.grey),
                           ('BACKGROUND', (0, 0), (-1, 0), colors.HexColor('#e8e8e8')),
                           ('TOPPADDING', (0, 0), (-1, -1), 1.5), ('BOTTOMPADDING', (0, 0), (-1, -1), 1.5)]))
    return t


S = []
def H(t): S.append(Paragraph(t, h1))
def B(items): S.append(bullets(items))
def T(rows, widths):
    S.append(Spacer(1, 3)); S.append(table(rows, widths)); S.append(Spacer(1, 3))

S.append(Paragraph('Real-Time Client-Server Messaging System', title))
S.append(Paragraph('CSEN 503, Winter 2026. Ziad (server core), Youssef (protocol 2), Mariam (client and encryption), Abdullah (storage and accounts).', body))

H('1. System overview')
B(['One laptop runs the server (Node.js, one process, port 3000). Each phone opens <font name="Courier">http://&lt;laptop-ip&gt;:3000</font>, a mobile web page served by the same server, and talks to it over one WebSocket.',
   'Server core: a registry of connected users; each message is validated, stored, routed to the recipient, and sent again at the recipient\'s next login if never acknowledged.',
   'A codec (text to message and back), a message store and an optional account checker are plugged in through the contracts in <font name="Courier">server/contracts.js</font>, so protocols and storage can be swapped without touching the core.',
   'A silent or killed phone is removed by a heartbeat (ping every 5 s, dropped if no pong by the next round: within about 10 s). Every connection and every message is wrapped in error handling, so one failing client never affects the others.',
   'Live metrics at <font name="Courier">/metrics</font>: active connections, logged-in users, total messages, messages per second.'])

H('2. Application-layer protocols (two, both over WebSocket)')
B(['<b>Protocol 1, plain JSON:</b> one JSON object per WebSocket message.',
   '<b>Protocol 2, length-prefixed JSON:</b> 8 ASCII digits with the payload length in UTF-8 bytes, then the JSON, for example <font name="Courier">00000029{"type":"msg","body":"Hello"}</font>. A frame whose prefix is not 8 digits or whose length does not match is rejected with an error message.',
   'The server runs one protocol per start (<font name="Courier">PROTOCOL=2 npm start</font>). The phone page asks <font name="Courier">/config.json</font> which one is running, so phones need no settings.',
   'Message schema (both): <font name="Courier">type</font> (msg, ack, register, login, history, error), <font name="Courier">id</font> (UUID made by the sender), <font name="Courier">from</font>, <font name="Courier">to</font>, <font name="Courier">ts</font>, <font name="Courier">body</font>, <font name="Courier">ackId</font> (only in ack).',
   'JSON escaping keeps Arabic text, quotes, braces, pipes, backslashes, literal \\n and \\t, and real line breaks intact in both protocols (tested byte for byte).'])

H('3. Reliability: no loss, no duplicates')
B(['The sender keeps each message queued until the server acknowledges it and resends after reconnecting (phone page: offline queue, automatic reconnect with backoff).',
   'The server ack means "stored". A message counts as delivered only when the recipient sends its own ack; anything unacknowledged is sent again at the next login.',
   'A receiver ignores any id it has already seen but still sends the ack again, so duplicates are harmless.',
   'Integration tests send 50 numbered messages in four scenarios (everyone online; recipient offline; sender resends everything after a reconnect; every message sent twice) on both protocols: nothing lost, nothing repeated.'])

H('4. Additional features')
B(['<b>Registration with persistent storage.</b> Accounts are registered once and then log in with a password, stored salted and hashed (scrypt); an unknown name and a wrong password give the same error. Messages are kept in a SQLite file. A test restarts the server three times on one file: accounts, undelivered messages and history survive, and an acknowledged message is not delivered again.',
   '<b>Symmetric end-to-end encryption.</b> AES-256-GCM; the key comes from a shared passphrase with PBKDF2-HMAC-SHA256 (100000 iterations); a fresh 12-byte IV per message; <font name="Courier">body = base64(IV, ciphertext, tag)</font>. It runs in the phone\'s browser with a pure-JavaScript library, because <font name="Courier">crypto.subtle</font> does not exist on plain <font name="Courier">http://192.168.x.x</font>.',
   'The server, its log and the database file only ever hold ciphertext (a test with accounts and a restart checks this). A wrong passphrase fails to decrypt instead of showing garbage. Limits: one shared passphrase, no forward secrecy, and <font name="Courier">from</font>, <font name="Courier">to</font>, <font name="Courier">ts</font> and sizes stay visible.'])

H('5. Performance metrics (three)')
S.append(Paragraph('<b>Metric 1: scalability</b> (1 to 32 clients, loopback, protocol 1, in-memory store; two full runs, so values are ranges).', body))
T([['Clients', 'Median latency (ms)', '95th percentile (ms)', 'Throughput (msg/s)', 'Lost'],
   ['1', '0.60 to 0.76', '1.0 to 1.3', '31000 to 40000', '0'],
   ['4', '0.59 to 0.67', '1.1 to 1.3', '22000 to 35000', '0'],
   ['32', '1.9', '3.7 to 3.8', '22000 to 29000', '0']], [0.8, 1.7, 1.7, 1.7, 0.7])
B(['Latency rises about 3 times for 32 times the clients. Throughput stays flat because one Node.js event loop uses one CPU thread. Run-to-run variation is about 30%, so read the trend.'])
S.append(Paragraph('<b>Metric 2: protocol 1 versus protocol 2</b> (local, 3 runs).', body))
T([['', 'Protocol 1', 'Protocol 2'],
   ['Short English message', '89 bytes', '97 bytes (8 more for the prefix)'],
   ['Encode plus decode time', '0.450 us', '1.062 us'],
   ['End-to-end latency, mean', '0.296 ms', '0.250 ms']], [2.2, 1.7, 2.7])
B(['Protocol 2 costs 8 bytes and extra processing but validates the frame length. The latency difference is small and does not prove one is faster.'])
S.append(Paragraph('<b>Metric 3: cost of encryption</b> (laptop, 2 clients, 200 messages).', body))
T([['', 'Plain', 'Encrypted'],
   ['End-to-end latency, mean', '0.071 ms', '0.086 ms'],
   ['Body of 20 characters', '20 bytes', '64 base64 characters']], [2.2, 1.7, 2.7])
B(['The key is derived once per login (about 0.13 s on the laptop); encrypt plus decrypt takes 10 to 55 us per message, tiny next to Wi-Fi delay. Latency near versus far from the hotspot with real phones is still to be measured.'])

H('6. Testing')
B(['<font name="Courier">npm test</font> runs 58 automated checks: routing and special characters, killed client and offline delivery, duplicate ids, heartbeat, error isolation, both protocols, history, acknowledgements, accounts, persistence across restarts, encryption with accounts.',
   'Manual checks on real phones (<font name="Courier">docs/phone-test-checklist.md</font>): numbered messages online and in airplane mode, a killed phone, and the connection count back down within about 10 s.'])

H('7. Known limits')
B(['Benchmarks run on one laptop over loopback, so they exclude Wi-Fi delay; the scalability numbers use the in-memory store, and SQLite is slower per message.',
   'Passwords and messages travel unencrypted over plain <font name="Courier">ws://</font> on the local network (no TLS), so accounts protect names, not the wire; encrypted chats share one passphrase.'])

OUT = 'report.pdf'
doc = SimpleDocTemplate(OUT, pagesize=letter, leftMargin=0.8 * inch, rightMargin=0.8 * inch,
                        topMargin=0.7 * inch, bottomMargin=0.7 * inch,
                        title='CSEN 503 Real-Time Messaging System: Report', author='CSEN 503 team')
doc.build(S)
print(OUT, len(PdfReader(OUT).pages), 'pages')
