const MESSAGE_TYPES = new Set([
    "msg",
    "ack",
    "register",
    "login",
    "history",
    "error"
]);

function validateMessage(msg) {
    if (msg === null || typeof msg !== "object" || Array.isArray(msg)) {
        throw new Error("Message must be an object");
    }

    if (!MESSAGE_TYPES.has(msg.type)) {
        throw new Error("Unknown message type");
    }
}
function encode(msg) {
    validateMessage(msg);
    const payload = JSON.stringify(msg);

    if (typeof payload !== "string") {
        throw new Error("Message must be JSON serializable");
    }

    const length = Buffer.byteLength(payload, "utf8");

    if (length > 99999999) {
        throw new Error("Message is too large");
    }

    const prefix = String(length).padStart(8, "0");

    return prefix + payload;
}
function decode(text) {
    if (typeof text !== "string" || text.length < 8) {
        throw new Error("Invalid message");
    }

    const prefix = text.slice(0, 8);

    if (!/^\d{8}$/.test(prefix)) {
        throw new Error("Invalid length prefix");
    }

    const expectedLength = Number(prefix);
    const payload = text.slice(8);

    const actualLength = Buffer.byteLength(payload, "utf8");

    if (actualLength !== expectedLength) {
        throw new Error("Message length mismatch");
    }

    let message;

    try {
        message = JSON.parse(payload);
    } catch {
        throw new Error("Invalid JSON payload");
    }

    validateMessage(message);

    return message;
}
module.exports = { encode, decode };