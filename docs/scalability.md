# Scalability: latency and throughput with 1 to 32 clients

## Method
- Script: `node tools/scalability-bench.js` (add `--quick` for a short check). It starts the real server in its own process and runs the clients in a second process on the same laptop, over the loopback network.
- Setup: protocol 1 (JSON over WebSocket), body of 100 characters, in-memory store, heartbeat and metrics on. Clients form a ring: client i sends to client i+1 (a single client sends to itself). Every message is routed and acked by the server.
- Levels: 1, 2, 4, 8, 16 and 32 clients. A discarded warm-up run comes first.
- Latency: every client sends 50 messages, one every 20 ms, in each of 3 runs per level (150 messages per client in total, pooled: 150 samples at 1 client up to 4800 at 32). Latency is measured from just before `send` until the recipient receives the message, with one clock (same process).
- Throughput: 6400 messages per run, split evenly over the clients and sent back to back. Throughput is delivered chat messages per second, from the first send to the last receive (median of 3 runs). The server also sends one ack per message, which is not counted.
- Machine: 13th Gen Intel Core i7-1355U, 12 logical CPUs, Windows, Node v24.21.0.

## Results (two separate full runs of the script)
Run 1:

| Clients | Latency samples | Mean (ms) | Median (ms) | 95th pct (ms) | Max (ms) | Throughput (msg/s) | Lost |
|---|---|---|---|---|---|---|---|
| 1 | 150/150 | 0.81 | 0.76 | 1.30 | 2.39 | 31037 | 0 |
| 2 | 300/300 | 0.72 | 0.72 | 1.10 | 1.42 | 28661 | 0 |
| 4 | 600/600 | 0.73 | 0.67 | 1.29 | 3.63 | 22122 | 0 |
| 8 | 1200/1200 | 0.82 | 0.73 | 1.52 | 4.67 | 28411 | 0 |
| 16 | 2400/2400 | 1.10 | 1.01 | 1.97 | 4.09 | 23784 | 0 |
| 32 | 4800/4800 | 2.06 | 1.88 | 3.80 | 7.71 | 21934 | 0 |

Run 2:

| Clients | Latency samples | Mean (ms) | Median (ms) | 95th pct (ms) | Max (ms) | Throughput (msg/s) | Lost |
|---|---|---|---|---|---|---|---|
| 1 | 150/150 | 0.64 | 0.60 | 1.02 | 1.76 | 40128 | 0 |
| 2 | 300/300 | 0.58 | 0.55 | 0.88 | 1.38 | 37917 | 0 |
| 4 | 600/600 | 0.64 | 0.59 | 1.05 | 1.96 | 34905 | 0 |
| 8 | 1200/1200 | 1.48 | 1.18 | 2.65 | 23.59 | 34403 | 0 |
| 16 | 2400/2400 | 1.70 | 1.55 | 3.14 | 4.60 | 27613 | 0 |
| 32 | 4800/4800 | 2.09 | 1.91 | 3.73 | 5.83 | 28680 | 0 |

## What the numbers show
- No message was lost at any level, in either run (every latency sample and every burst message arrived).
- Latency stays below about 1 ms (median) up to 4 clients, then grows to about 2 ms at 32 clients. That is a roughly 3x rise for 32 times the clients.
- Throughput does not grow with the number of clients: it stays in the same band (about 22000 to 40000 messages/s) and drifts down slightly at 16 and 32 clients.
- Explanation (most likely, not separately measured): the server is one Node.js process with one event loop, so all clients share one CPU thread. Adding clients adds no capacity, so throughput stays flat; it adds more sockets and more queued work per loop turn, so each message waits a little longer and latency rises slowly.

## Limits
- Run-to-run variation is large: the two runs differ by up to about 30% in throughput and about 25% in mean latency, so read the trend, not single digits. The 23.59 ms maximum at 8 clients in run 2 is an isolated outlier (likely an operating-system pause or garbage collection).
- Clients and server share one laptop and one CPU package, so they compete for resources.
- Loopback only: no Wi-Fi, so these numbers exclude radio delay and distance (that is measured separately, near vs far).
- In-memory store: a database store (SQLite) will be slower per message.
- Protocol 1 only. Protocol 2 and encrypted bodies have not been run through this benchmark yet.
