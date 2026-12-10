
const test = require("node:test");
const assert = require("node:assert");
const WebSocket = require("ws");
const { start } = require("../server/index.js");
const codec = require("../server/protocols/lengthPrefixedJson.js");

const TRICKY =
    'مرحبا "quotes" {braces} | backslash: \\ literal newline: \\n literal tab: \\t\nreal line 2\nreal line 3';

function waitForCount(inbox, waiters, count) {
    if (inbox.length >= count) {
        return Promise.resolve(inbox);
    }

    return new Promise((resolve) => {
        waiters.push({ count, resolve });
    });
}

async function connect(port, name) {
    const ws = new WebSocket(`ws://localhost:${port}`);
    const inbox = [];
    const waiters = [];

    ws.on("message", (data) => {
        inbox.push(codec.decode(data.toString()));

        for (let i = waiters.length - 1; i >= 0; i--) {
            if (inbox.length >= waiters[i].count) {
                waiters[i].resolve(inbox);
                waiters.splice(i, 1);
            }
        }
    });

    await new Promise((resolve, reject) => {
        ws.once("open", resolve);
        ws.once("error", reject);
    });

    ws.send(codec.encode({
        type: "login",
        from: name,
        id: `login-${name}`
    }));

    await waitForCount(inbox, waiters, 1);

    return {
        ws,
        inbox,
        waitForCount: (count) => waitForCount(inbox, waiters, count)
    };
}

test("Protocol 2 works with real WebSocket clients", async () => {
    const server = await start(0, { codec });
    const port = server.address().port;

    let alice;
    let bob;

    try {
        alice = await connect(port, "alice");
        bob = await connect(port, "bob");

        // Both clients must receive login acknowledgements.
        assert.strictEqual(alice.inbox[0].type, "ack");
        assert.strictEqual(bob.inbox[0].type, "ack");

        // Send the tricky text to Bob.
        const trickyMessage = {
            type: "msg",
            id: "tricky-1",
            from: "alice",
            to: "bob",
            ts: Date.now(),
            body: TRICKY
        };

        alice.ws.send(codec.encode(trickyMessage));

        await bob.waitForCount(2);

        // The complete message must arrive unchanged.
        assert.deepStrictEqual(bob.inbox[1], trickyMessage);

        // Send five messages rapidly, without waiting between sends.
        for (let i = 1; i <= 5; i++) {
            alice.ws.send(codec.encode({
                type: "msg",
                id: `rapid-${i}`,
                from: "alice",
                to: "bob",
                ts: Date.now(),
                body: `message ${i}`
            }));
        }

        await bob.waitForCount(7);

        // All five messages must arrive separately and in order.
        assert.deepStrictEqual(
            bob.inbox.slice(2).map((m) => m.body),
            [
                "message 1",
                "message 2",
                "message 3",
                "message 4",
                "message 5"
            ]
        );

        // Send a frame with an incorrect length prefix.
        alice.ws.send("00000001{}");

        // Alice's inbox already holds 7 acks (login + 6 messages she sent); the error is the 8th.
        await alice.waitForCount(8);

        assert.strictEqual(alice.inbox[7].type, "error");

        // The server must still work after receiving the bad frame.
        alice.ws.send(codec.encode({
            type: "msg",
            id: "after-error",
            from: "alice",
            to: "bob",
            ts: Date.now(),
            body: "server is still working"
        }));

        await bob.waitForCount(8);

        assert.strictEqual(
            bob.inbox[7].body,
            "server is still working"
        );

    } finally {
        if (alice) alice.ws.terminate();
        if (bob) bob.ws.terminate();

        await new Promise((resolve) => server.close(resolve));
    }
});
