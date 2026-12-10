
// Compare Protocol 1 (plain JSON) and Protocol 2 (length-prefixed JSON).

const os = require("node:os");
const { performance } = require("node:perf_hooks");
const WebSocket = require("ws");

const { start } = require("../server/index.js");
const { jsonCodec } = require("../server/defaults.js");
const lengthPrefixedJson = require("../server/protocols/lengthPrefixedJson.js");

const ITERATIONS = 100000;
const LATENCY_MESSAGES = 200;

const protocols = [
    { name: "Protocol 1", codec: jsonCodec },
    { name: "Protocol 2", codec: lengthPrefixedJson }
];

// Create identical message structures for both protocols.
function makeMessage(body, id = "benchmark-1") {
    return {
        type: "msg",
        id,
        from: "alice",
        to: "bob",
        ts: 123456789,
        body
    };
}

// Measure encoded size in UTF-8 bytes.
function measureSizes(codec) {
    const examples = [
        { name: "Short English", body: "Hello" },
        { name: "Arabic", body: "مرحبا" },
        { name: "1 KB body", body: "x".repeat(1024) }
    ];

    return examples.map((example) => {
        const encoded = codec.encode(makeMessage(example.body));

        return {
            name: example.name,
            bytes: Buffer.byteLength(encoded, "utf8")
        };
    });
}

// Measure the time for one encode + decode operation.
function measureSpeed(codec) {
    const message = makeMessage("Benchmark message");

    // Warm up the codec before measuring.
    for (let i = 0; i < 1000; i++) {
        codec.decode(codec.encode(message));
    }

    const startTime = process.hrtime.bigint();

    for (let i = 0; i < ITERATIONS; i++) {
        codec.decode(codec.encode(message));
    }

    const endTime = process.hrtime.bigint();
    const totalMicroseconds = Number(endTime - startTime) / 1000;

    return totalMicroseconds / ITERATIONS;
}

// Create a WebSocket client and collect received messages.
async function connectClient(port, codec, name) {
    const ws = new WebSocket(`ws://localhost:${port}`);
    const inbox = [];
    const waiters = [];

    ws.on("message", (data) => {
        const message = codec.decode(data.toString());
        inbox.push(message);

        for (let i = waiters.length - 1; i >= 0; i--) {
            const index = inbox.findIndex(waiters[i].predicate);

            if (index !== -1) {
                const [received] = inbox.splice(index, 1);
                waiters[i].resolve(received);
                waiters.splice(i, 1);
            }
        }
    });

    await new Promise((resolve, reject) => {
        ws.once("open", resolve);
        ws.once("error", reject);
    });

    function waitFor(predicate) {
        const index = inbox.findIndex(predicate);

        if (index !== -1) {
            return Promise.resolve(inbox.splice(index, 1)[0]);
        }

        return new Promise((resolve) => {
            waiters.push({ predicate, resolve });
        });
    }

    const loginId = `login-${name}`;

    ws.send(codec.encode({
        type: "login",
        id: loginId,
        from: name
    }));

    await waitFor((message) =>
        message.type === "ack" && message.ackId === loginId
    );

    return { ws, waitFor };
}

// Measure send-to-recipient-receive latency.
async function measureLatency(codec) {
    const server = await start(0, { codec });
    const port = server.address().port;

    let alice;
    let bob;

    try {
        alice = await connectClient(port, codec, "alice");
        bob = await connectClient(port, codec, "bob");

        const latencies = [];

        for (let i = 1; i <= LATENCY_MESSAGES; i++) {
            const id = `benchmark-${i}`;

            const message = makeMessage(`Message ${i}`, id);

            // Register the receiver before sending to avoid missing a fast response.
            const received = bob.waitFor((msg) => msg.id === id);

            const sentAt = performance.now();

            alice.ws.send(codec.encode(message));

            await received;

            const receivedAt = performance.now();
            latencies.push(receivedAt - sentAt);
        }

        latencies.sort((a, b) => a - b);

        const mean =
            latencies.reduce((sum, value) => sum + value, 0) /
            latencies.length;

        const median = (latencies[99] + latencies[100]) / 2;
        const p95 = latencies[Math.ceil(latencies.length * 0.95) - 1];

        return { mean, median, p95 };
    } finally {
        if (alice) alice.ws.terminate();
        if (bob) bob.ws.terminate();

        await new Promise((resolve) => server.close(resolve));
    }
}

async function main() {
    console.log("PROTOCOL BENCHMARK");
    console.log("------------------");
    console.log(`Node.js: ${process.version}`);
    console.log(`Machine: ${os.platform()} ${os.arch()}`);
    console.log(`CPU: ${os.cpus()[0].model}`);
    console.log(`CPU cores: ${os.cpus().length}`);
    console.log(`Encode + decode iterations: ${ITERATIONS}`);
    console.log(`Latency messages: ${LATENCY_MESSAGES}`);
    console.log("Clients: 2 (Alice sends, Bob receives)");
    console.log("Latency: send until recipient receives the message");
    console.log("");

    for (const protocol of protocols) {
        console.log(protocol.name);
        console.log("=".repeat(protocol.name.length));

        const sizes = measureSizes(protocol.codec);

        console.log("\nEncoded size (UTF-8 bytes):");

        for (const size of sizes) {
            console.log(`${size.name}: ${size.bytes} bytes`);
        }

        const speed = measureSpeed(protocol.codec);

        console.log(
            `\nAverage encode + decode time: ${speed.toFixed(3)} microseconds/message`
        );

        const latency = await measureLatency(protocol.codec);

        console.log("\nEnd-to-end latency (milliseconds):");
        console.log(`Mean:   ${latency.mean.toFixed(3)} ms`);
        console.log(`Median: ${latency.median.toFixed(3)} ms`);
        console.log(`P95:    ${latency.p95.toFixed(3)} ms`);

        console.log("\n");
    }
}

main().catch((error) => {
    console.error("Benchmark failed:", error);
    process.exitCode = 1;
});
