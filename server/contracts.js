// The two hooks other roles plug into. This file only describes them (JSDoc types);
// chat.js calls every codec and store function through these shapes and nothing else.
// All functions are synchronous.

/**
 * One chat message. Which fields are used depends on `type`.
 * @typedef {Object} Message
 * @property {'msg'|'ack'|'register'|'login'|'history'|'error'} type
 * @property {string} [id]     UUID made by the sender, used to detect duplicates
 * @property {string} [from]   sender's user name
 * @property {string} [to]     recipient's user name
 * @property {number} [ts]     send time in milliseconds
 * @property {string} [body]   text, or base64 ciphertext when encryption is on
 * @property {string} [ackId]  only in `ack`: the id being acknowledged
 */

/**
 * Role 2 (protocols) implements this. Turns messages into the text sent over the
 * WebSocket and back.
 * @typedef {Object} MessageCodec
 * @property {(msg: Message) => string} encode
 * @property {(text: string) => Message} decode  must throw an Error if the text is invalid
 */

/**
 * Role 4 (storage) implements this.
 * @typedef {Object} MessageStore
 * @property {(msg: Message, delivered: boolean) => boolean} save
 *   Stores a `msg`. Returns true if it is new, or false (and changes nothing) if a
 *   message with the same id is already stored.
 * @property {(user: string) => Message[]} history
 *   Every stored message sent or received by `user`, oldest first.
 * @property {(user: string) => Message[]} undelivered
 *   Stored messages to `user` that are not yet marked delivered, oldest first.
 * @property {(id: string) => void} markDelivered
 *   Marks the stored message with this id as delivered.
 */

module.exports = {};
