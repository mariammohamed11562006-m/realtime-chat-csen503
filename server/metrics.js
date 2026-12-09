// Live statistics shown on /metrics. The numbers come from the server itself.
const WINDOW_MS = 5000; // messages per second is averaged over the last 5 seconds

function createMetrics({ connections, users }) {
  const startedAt = Date.now();
  let total = 0;
  let recent = []; // arrival times (ms) of messages inside the window

  return {
    messageIn() {
      total++;
      recent.push(Date.now());
    },
    snapshot() {
      const now = Date.now();
      recent = recent.filter((t) => now - t < WINDOW_MS);
      return {
        activeConnections: connections(), // open sockets, logged in or not
        loggedInUsers: users(),
        totalMessages: total,
        messagesPerSecond: Number((recent.length / (WINDOW_MS / 1000)).toFixed(2)),
        uptimeSeconds: Math.round((now - startedAt) / 1000),
      };
    },
  };
}

// The page asks /metrics.json every second, so the numbers update without a reload.
const metricsPage = `<!doctype html>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Server metrics</title>
<style>body{font-family:sans-serif;margin:1.5rem}td{padding:.3rem 1.2rem .3rem 0;font-size:1.2rem}td+td{font-weight:bold}</style>
<h1>Server metrics</h1>
<table>
<tr><td>Active connections</td><td id="activeConnections">-</td></tr>
<tr><td>Logged-in users</td><td id="loggedInUsers">-</td></tr>
<tr><td>Messages per second</td><td id="messagesPerSecond">-</td></tr>
<tr><td>Total messages</td><td id="totalMessages">-</td></tr>
<tr><td>Uptime (s)</td><td id="uptimeSeconds">-</td></tr>
</table>
<script>
async function refresh() {
  try {
    const m = await (await fetch('/metrics.json')).json();
    for (const k in m) document.getElementById(k).textContent = m[k];
  } catch {}
}
refresh();
setInterval(refresh, 1000);
</script>`;

module.exports = { createMetrics, metricsPage };
