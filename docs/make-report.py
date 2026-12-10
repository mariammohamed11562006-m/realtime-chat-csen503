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

FONT = 11  # the rubric wants 11 to 12 pt everywhere, tables included
body = ParagraphStyle('body', fontName='Helvetica', fontSize=FONT, leading=FONT * 1.2)
h1 = ParagraphStyle('h1', parent=body, fontName='Helvetica-Bold', fontSize=12, leading=14.4, spaceBefore=6, spaceAfter=2)
title = ParagraphStyle('title', parent=body, fontName='Helvetica-Bold', fontSize=12, leading=14.4, spaceAfter=1)


def mono(t):
    return '<font name="Courier">%s</font>' % t


def bullets(items):
    return ListFlowable([ListItem(Paragraph(t, body), leftIndent=14, spaceAfter=0) for t in items],
                        bulletType='bullet', start='•', leftIndent=14, bulletFontSize=FONT)


def table(rows, widths):
    data = [[Paragraph(('<b>%s</b>' if r == 0 else '%s') % c, body) for c in row] for r, row in enumerate(rows)]
    t = Table(data, colWidths=[w * inch for w in widths])
    t.setStyle(TableStyle([('GRID', (0, 0), (-1, -1), 0.5, colors.grey),
                           ('BACKGROUND', (0, 0), (-1, 0), colors.HexColor('#e8e8e8')),
                           ('VALIGN', (0, 0), (-1, -1), 'TOP'),
                           ('TOPPADDING', (0, 0), (-1, -1), 1), ('BOTTOMPADDING', (0, 0), (-1, -1), 1.5),
                           ('LEFTPADDING', (0, 0), (-1, -1), 3), ('RIGHTPADDING', (0, 0), (-1, -1), 3)]))
    return t


S = []
def H(t): S.append(Paragraph(t, h1))
def P(t): S.append(Paragraph(t, body))
def B(items): S.append(bullets(items))
def T(rows, widths):
    S.append(Spacer(1, 2)); S.append(table(rows, widths)); S.append(Spacer(1, 3))

S.append(Paragraph('Real-Time Client-Server Messaging System', title))
P('CSEN 503, Winter 2026. Ziad (server core), Youssef (protocol 2), Mariam (client and encryption), Abdullah (storage and accounts).')

H('1. System overview')
B(['One laptop runs the server (Node.js, one process, port 3000). Each phone opens %s, a mobile web page served by the same server, and talks to it over one WebSocket.' % mono('http://&lt;laptop-ip&gt;:3000'),
   'Server core: a registry of connected users; each message is validated, stored, routed to the recipient, and sent again at the recipient\'s next login if never acknowledged. A codec, a message store and an account checker plug in through %s, so protocols and storage can be swapped.' % mono('server/contracts.js'),
   'A silent or killed phone is removed by a heartbeat (ping every 5 s, dropped if no pong by the next round: within about 10 s). Every connection and message is wrapped in error handling, so one failing client never affects the others.',
   'Live metrics at %s: active connections, logged-in users, total messages, messages per second.' % mono('/metrics')])

H('2. Application-layer protocols (two, both over WebSocket)')
P('<b>Protocol 1, plain JSON.</b> Each WebSocket message is one JSON object, for example %s. <b>Protocol 2, length-prefixed JSON.</b> Each WebSocket message is 8 ASCII digits (the payload length in UTF-8 bytes) followed by the same JSON, for example %s.' % (mono('{"type":"msg","body":"Hi"}'), mono('00000026{"type":"msg","body":"Hi"}')))
P('<b>Message types</b> (identical in both protocols):')
T([['Type', 'Sent by', 'Meaning and rule'],
   ['login', 'client', 'Names the user (%s). The server answers with an ack. A second login with the same name replaces the old connection. With accounts on, %s must carry the password.' % (mono('from'), mono('body'))],
   ['register', 'client', 'Creates an account (name in %s, password in %s). Answered with an ack, or an error if the name is taken or invalid.' % (mono('from'), mono('body'))],
   ['msg', 'client, server', 'A chat message to user %s. The server stores it, acks the sender, and forwards it if the recipient is online; otherwise it waits for the next login.' % mono('to')],
   ['ack', 'server, client', 'The server acks a login, a register or a stored message. A client acks every message it receives. %s names what is acknowledged.' % mono('ackId')],
   ['history', 'client, server', 'The client asks for its full history; the server replies with a list of messages as a JSON string in %s.' % mono('body')],
   ['error', 'server', 'Reports a bad frame, a message before login, a wrong password, or a faked sender. %s holds the reason.' % mono('body')]],
  [0.85, 1.15, 4.9])
P('<b>Fields:</b> %s (message type), %s (UUID made by the sender; the receiver uses it to ignore duplicates), %s and %s (user names; the server rejects a %s that is not the logged-in name), %s (sender time in ms), %s (text, base64 ciphertext when encryption is on, or the password in login and register), %s (the id being acknowledged, only in ack).' % (mono('type'), mono('id'), mono('from'), mono('to'), mono('from'), mono('ts'), mono('body'), mono('ackId')))
P('<b>How they differ:</b>')
B(['Framing: protocol 1 trusts the WebSocket message boundary alone; protocol 2 adds an explicit length that the receiver checks, and rejects a frame with a non-digit prefix or a length that does not match (answered with an error).',
   'Cost: protocol 2 adds exactly 8 bytes per message and about twice the encode and decode time (metric 2). Special characters are safe in both because JSON escapes them.',
   'The server runs one protocol per start (%s). The phone page asks %s which one, so phones need no settings.' % (mono('PROTOCOL=2 npm start'), mono('/config.json'))])

H('3. Reliability: no loss, no duplicates')
B(['The sender keeps each message queued until the server acks it and resends after reconnecting (phone page: offline queue, automatic reconnect with backoff). A message counts as delivered only when the recipient acks it; anything unacknowledged is sent again at its next login.',
   'A receiver ignores any id it has already seen but still sends the ack again. Integration tests send 50 numbered messages in four scenarios (everyone online; recipient offline; sender resends everything after a reconnect; every message sent twice) on both protocols: nothing lost, nothing repeated.'])

H('4. Additional features')
P('<b>Feature 1: registration with persistent storage.</b>')
B(['<b>What it does:</b> users register once and log in with a password; messages and accounts are kept in a SQLite file, so after a server restart nothing accepted is lost, and a new device shows the full history after login.',
   '<b>How it works:</b> passwords are stored salted and hashed (scrypt), never in plain text; an unknown name and a wrong password give the same error. Main design decision: a message is stored before the server acks it, and marked delivered only when the recipient acks, so a crash or a dead connection never loses it. Tests restart the server and check accounts, undelivered messages and history.',
   '<b>Known limits:</b> no password reset or change; passwords travel unencrypted over plain %s (no TLS); history is stored in plaintext on the laptop unless encryption is on; names are first come, first served.' % mono('ws://')])
P('<b>Feature 2: symmetric end-to-end encryption.</b>')
B(['<b>What it does:</b> message text is encrypted on the sender\'s phone and decrypted on the receiver\'s; the server, its log and the database only see ciphertext.',
   '<b>How it works:</b> AES-256-GCM from a library (not a homemade cipher). Main design decision: every user types the same shared passphrase on their own phone and the key is derived there (PBKDF2-HMAC-SHA256, 100000 iterations), so the key never passes through the server. A fresh 12-byte IV per message; %s. A pure-JavaScript library is used because %s does not exist on plain %s.' % (mono('body = base64(IV, ciphertext, tag)'), mono('crypto.subtle'), mono('http://192.168.x.x')),
   '<b>Known limits:</b> one shared passphrase (anyone who knows it reads everything); no forward secrecy; %s, %s, %s and message sizes stay visible; the passphrase is shared outside the app; a wrong passphrase shows %s.' % (mono('from'), mono('to'), mono('ts'), mono('[cannot decrypt]'))])

H('5. Performance metrics (three)')
P('<b>Metric 1: scalability.</b> Setup: protocol 1, 100-character messages, in-memory store, 1 to 32 clients in a ring on one laptop over loopback, 50 messages per client in each of 3 runs (150 to 4800 samples per level), throughput from 6400 back-to-back messages; two full runs, so values are ranges.')
T([['Clients', 'Median latency (ms)', '95th pct (ms)', 'Throughput (msg/s)', 'Lost'],
   ['1', '0.60 to 0.76', '1.0 to 1.3', '31000 to 40000', '0'],
   ['4', '0.59 to 0.67', '1.1 to 1.3', '22000 to 35000', '0'],
   ['32', '1.9', '3.7 to 3.8', '22000 to 29000', '0']], [0.9, 1.7, 1.4, 1.9, 0.8])
B(['Latency rises about 3 times for 32 times the clients. Throughput stays flat because one Node.js event loop uses one CPU thread, so extra clients add queueing, not capacity. Run-to-run variation is about 30%, so read the trend.'])
P('<b>Metric 2: protocol 1 versus protocol 2.</b> Setup: 2 clients, 200 messages per protocol per run, 100,000 encode and decode iterations, 3 runs, local server.')
T([['', 'Protocol 1', 'Protocol 2'],
   ['Short English message', '89 bytes', '97 bytes (8 more for the prefix)'],
   ['Encode plus decode time', '0.450 us', '1.062 us'],
   ['End-to-end latency, mean', '0.296 ms', '0.250 ms']], [2.4, 1.7, 2.8])
B(['Protocol 2 costs 8 bytes and about twice the processing but validates the frame length. The latency difference is small and does not prove one is faster; a local server hides network effects.'])
P('<b>Metric 3: encrypted versus plain.</b> Setup: 2 clients through the real server, 200 numbered messages of 20 characters per mode, sent one at a time, 10000 runs for the encrypt and decrypt timing.')
T([['', 'Plain', 'Encrypted'],
   ['End-to-end latency, mean', '0.071 ms', '0.086 ms'],
   ['Body of 20 characters', '20 bytes', '64 base64 characters'],
   ['Encrypt plus decrypt (20 / 2000 chars)', '-', '9.6 us / 54.3 us']], [2.8, 1.5, 2.6])
B(['The key is derived once per login (about 0.13 s on the laptop). Encryption adds about 0.015 ms and 28 bytes plus base64 growth (4/3), tiny next to Wi-Fi delay of milliseconds.'])

H('6. Testing and known limits')
B(['%s runs 58 automated checks: routing and special characters, killed client and offline delivery, duplicates, heartbeat, error isolation, both protocols, history, accounts, persistence across restarts, encryption with accounts. Real phones: numbered messages online and in airplane mode, a killed phone, the connection count back down within about 10 s.' % mono('npm test'),
   'Benchmarks run on one laptop over loopback, so they exclude Wi-Fi delay, and the scalability numbers use the in-memory store (SQLite is slower per message).'])

OUT = 'report.pdf'
doc = SimpleDocTemplate(OUT, pagesize=letter, leftMargin=0.75 * inch, rightMargin=0.75 * inch,
                        topMargin=0.65 * inch, bottomMargin=0.65 * inch,
                        title='CSEN 503 Real-Time Messaging System: Report', author='CSEN 503 team')
doc.build(S)
print(OUT, len(PdfReader(OUT).pages), 'pages')
