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
 * @property {(user: string, id: string) => boolean} [acknowledge]
 *   Optional. Like markDelivered, but only if `user` is the recipient of that message.
 *   Returns true if it marked it. The server prefers it when it exists, so a client
 *   cannot acknowledge someone else's messages.
 *
 * The server saves every new message as not delivered and only marks it delivered when the
 * recipient acknowledges it (the client sends {type:"ack", ackId:<message id>}). Messages
 * that were never acknowledged come back from `undelivered` and are sent again at login.
 */

/**
 * Role 4 (storage) implements this; it is optional. Without it the server accepts any name
 * and no password. When present, `login` must carry the password in "body" and `register`
 * creates the account (the password also travels in "body").
 * @typedef {Object} Authenticator
 * @property {(name: string, password: string) => boolean} register
 *   Creates the account. False if the name is taken or the name or password is invalid.
 * @property {(name: string, password: string) => boolean} authenticate
 *   True only if the account exists and the password is right (passwords are stored salted
 *   and hashed, never in plain text).
 * @property {(name: string) => boolean} hasUser
 */

module.exports = {};
