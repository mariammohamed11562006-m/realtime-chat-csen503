// End-to-end encryption for message bodies: AES-256-GCM, key derived from a shared passphrase.
// Pure-JavaScript libraries (@noble) are used because crypto.subtle does not exist on plain
// http://192.168.x.x pages. Works in the browser and in Node (tests, benchmark).
import { gcm } from './vendor/noble-ciphers/aes.js';
import { pbkdf2Async } from './vendor/noble-hashes/pbkdf2.js';
import { sha256 } from './vendor/noble-hashes/sha2.js';

const SALT = 'csen503-chat-v1'; // fixed application salt (see docs/encryption.md for the limit)
const ITERATIONS = 100000;
const IV_BYTES = 12; // the size AES-GCM is designed for
const TAG_BYTES = 16; // GCM authentication tag appended to the ciphertext

const encoder = new TextEncoder();
const decoder = new TextDecoder('utf-8', { fatal: true });

function toBase64(bytes) {
  let s = '';
  for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
  return btoa(s);
}

function fromBase64(text) {
  const s = atob(text);
  const bytes = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) bytes[i] = s.charCodeAt(i);
  return bytes;
}

// Derives the key once (slow on purpose) and returns encrypt/decrypt that reuse it.
export async function makeCrypto(passphrase) {
  const key = await pbkdf2Async(sha256, encoder.encode(passphrase), encoder.encode(SALT), {
    c: ITERATIONS,
    dkLen: 32, // 32 bytes = AES-256
  });

  return {
    // text -> base64( IV || ciphertext+tag ); a fresh random IV for every call
    encrypt(text) {
      const iv = crypto.getRandomValues(new Uint8Array(IV_BYTES));
      const sealed = gcm(key, iv).encrypt(encoder.encode(text));
      const out = new Uint8Array(IV_BYTES + sealed.length);
      out.set(iv, 0);
      out.set(sealed, IV_BYTES);
      return toBase64(out);
    },

    // base64 -> text; throws if the passphrase is wrong or the data was changed
    decrypt(base64) {
      try {
        const bytes = fromBase64(base64);
        if (bytes.length < IV_BYTES + TAG_BYTES) throw new Error('too short');
        const iv = bytes.subarray(0, IV_BYTES);
        const sealed = bytes.subarray(IV_BYTES);
        return decoder.decode(gcm(key, iv).decrypt(sealed));
      } catch (e) {
        throw new Error('cannot decrypt: wrong passphrase or damaged message');
      }
    },
  };
}
