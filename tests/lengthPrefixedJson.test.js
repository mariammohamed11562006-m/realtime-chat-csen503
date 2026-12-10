const { test } = require("node:test");
const assert = require("node:assert");
const codec = require("../server/protocols/lengthPrefixedJson");

const messageTypes = [
    { type: "msg", id: "123", from: "Youssef", to: "Ahmed", ts: 123456, body: "Hello" },
    { type: "ack", ackId: "123" },
    { type: "register", from: "Youssef", body: "password" },
    { type: "login", from: "Youssef" },
    { type: "history", from: "Youssef" },
    { type: "error", body: "Something went wrong" }
];

for (const message of messageTypes) {
    test(`encodes and decodes ${message.type}`, () => {
        const encoded = codec.encode(message);
        const decoded = codec.decode(encoded);

        assert.deepStrictEqual(decoded, message);
    });
}
test("preserves special characters and multiple lines", () => {
    const message = {
        type: "msg",
        from: "Youssef",
        body: `مرحبا "hello" {test} | backslash \\
First line
Second line
Third line
Literal \\n and \\t`
    };

    const encoded = codec.encode(message);
    const decoded = codec.decode(encoded);

    assert.deepStrictEqual(decoded, message);
});
test("rejects messages shorter than 8 characters", () => {
    assert.throws(() => codec.decode("123"));
});

test("rejects a non-numeric length prefix", () => {
    assert.throws(() => codec.decode("ABCDEFGH{}"));
});

test("rejects an incorrect payload length", () => {
    assert.throws(() => codec.decode("00000010{}"));
});

test("rejects invalid JSON", () => {
    assert.throws(() => codec.decode("00000001{"));
});
test("rejects undefined messages", () => {
    assert.throws(() => codec.encode(undefined));
});
test("rejects unknown message types", () => {
    const message = JSON.stringify({
        type: "unknown",
        body: "Hello"
    });

    const encoded = String(Buffer.byteLength(message)).padStart(8, "0") + message;

    assert.throws(() => codec.decode(encoded));
});

test("rejects JSON that is not a message object", () => {
    const payload = "null";
    const encoded = String(Buffer.byteLength(payload)).padStart(8, "0") + payload;

    assert.throws(() => codec.decode(encoded));
});