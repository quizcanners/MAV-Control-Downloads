import { sha256 } from './vendor/noble-hashes/sha2.js';
import { hmac } from './vendor/noble-hashes/hmac.js';

const BLOCK = 1024 * 1024;
const text = new TextEncoder();
export class UnsealError extends Error {
  constructor(code) { super(code); this.name = 'UnsealError'; this.code = code; }
}
const fail = code => { throw new UnsealError(code); };
const equal = (a, b) => {
  if (a.length !== b.length) return false;
  let difference = 0;
  for (let i = 0; i < a.length; i++) difference |= a[i] ^ b[i];
  return difference === 0;
};
const hex = bytes => Array.from(bytes, x => x.toString(16).padStart(2, '0')).join('');

// Both formats open here: MAVSEAL1 (one seal over the whole file) and MAVSEAL2 (sealed in segments, task SEALED-PACKAGE-CHUNKS).
// The first eight bytes pick the reader; they are put back in front of the stream, so neither reader sees the peek.
export async function unseal(stream, descriptor, keyBytes, sink, signal, progress) {
  if (!stream || typeof stream.getReader !== 'function') fail('source');
  const reader = stream.getReader();
  const head = [];
  let have = 0;
  try {
    while (have < 8) {
      if (signal?.aborted) fail('cancelled');
      const next = await reader.read();
      if (next.done) break;
      if (!(next.value instanceof Uint8Array)) fail('source');
      head.push(next.value); have += next.value.length;
    }
  } catch (error) {
    try { await reader.cancel(); } catch {}
    reader.releaseLock();
    throw error instanceof UnsealError ? error : new UnsealError(signal?.aborted ? 'cancelled' : 'source');
  }
  const first = new Uint8Array(have);
  for (let at = 0, i = 0; i < head.length; at += head[i].length, i++) first.set(head[i], at);
  const joined = new ReadableStream({
    start(controller) { if (first.length) controller.enqueue(first); },
    async pull(controller) {
      const next = await reader.read();
      if (next.done) controller.close(); else controller.enqueue(next.value);
    },
    cancel(reason) { return reader.cancel(reason); }
  });
  const version2 = first.length >= 8 && equal(first.subarray(0, 8), text.encode('MAVSEAL2'));
  return (version2 ? unseal2 : unseal1)(joined, descriptor, keyBytes, sink, signal, progress);
}

// The sink is PRIVATE staging: authentication happens only after the last ciphertext byte.
// This function creates no File, URL or download and never retains the complete package.
async function unseal1(stream, descriptor, keyBytes, sink, signal, progress) {
  if (!descriptor || !Number.isSafeInteger(descriptor.size) || descriptor.size < 57 || descriptor.size >= 2 ** 31
      || typeof descriptor.sha256 !== 'string' || !/^[a-f0-9]{64}$/i.test(descriptor.sha256)
      || typeof descriptor.filename !== 'string' || descriptor.filename.length < 1 || descriptor.filename.length > 160
      || !['android-arm64', 'windows-x64', 'linux-x64'].includes(descriptor.platform)) fail('descriptor');
  if (!(keyBytes instanceof Uint8Array) || keyBytes.length !== 32) fail('key');
  if (!stream || typeof stream.getReader !== 'function' || !sink || typeof sink.write !== 'function') fail('source');
  if (!globalThis.crypto?.subtle) fail('unsupported');
  const size = descriptor.size, expectedHash = descriptor.sha256.toLowerCase();
  const cancelled = () => { if (signal?.aborted) fail('cancelled'); };
  cancelled();
  const key = keyBytes.slice(), enc = hmac(sha256, key, text.encode('mav-seal-enc'));
  const macKey = hmac(sha256, key, text.encode('mav-seal-mac'));
  const identity = sha256.create().update(text.encode('mav-seal-id')).update(key).digest().slice(0, 4);
  const auth = hmac.create(sha256, macKey), digest = sha256.create();
  const header = new Uint8Array(24), tag = new Uint8Array(32), buffer = new Uint8Array(BLOCK);
  const reader = stream.getReader();
  const abort = () => { reader.cancel().catch(() => {}); };
  signal?.addEventListener('abort', abort, { once: true });
  let received = 0, written = 0, buffered = 0, cipherReceived = 0, tagReceived = 0, authenticated = false;
  const cipherSize = size - 56;
  let aes;
  async function decryptBuffered() {
    if (!buffered) return;
    cancelled();
    const counter = new Uint8Array(16);
    counter.set(header.subarray(12, 24));
    new DataView(counter.buffer).setUint32(12, written / 16, false);
    let plaintext;
    try {
      plaintext = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-CTR', counter, length: 32 }, aes, buffer.subarray(0, buffered)));
      cancelled();
      try { await sink.write(plaintext); } catch { fail('storage'); }
      written += buffered;
    } catch (error) {
      if (error instanceof UnsealError) throw error;
      fail('integrity');
    } finally { plaintext?.fill(0); buffer.fill(0, 0, buffered); buffered = 0; }
  }
  try {
    aes = await crypto.subtle.importKey('raw', enc, 'AES-CTR', false, ['decrypt']);
    for (;;) {
      cancelled();
      let next;
      try { next = await reader.read(); } catch { cancelled(); fail('source'); }
      cancelled();
      if (next.done) break;
      const bytes = next.value;
      if (!(bytes instanceof Uint8Array)) fail('source');
      if (bytes.length > size - received) fail('integrity');
      digest.update(bytes);
      let at = 0;
      if (received < header.length) {
        const count = Math.min(bytes.length, header.length - received);
        header.set(bytes.subarray(0, count), received); received += count; at += count;
        if (received === header.length) {
          if (!equal(header.subarray(0, 8), text.encode('MAVSEAL1'))) fail('header');
          if (!equal(header.subarray(8, 12), identity)) fail('key');
          auth.update(header);
        }
      }
      while (at < bytes.length && cipherReceived < cipherSize) {
        const count = Math.min(bytes.length - at, cipherSize - cipherReceived, BLOCK - buffered);
        const part = bytes.subarray(at, at + count);
        auth.update(part); buffer.set(part, buffered);
        at += count; received += count; cipherReceived += count; buffered += count;
        if (buffered === BLOCK || cipherReceived === cipherSize) await decryptBuffered();
      }
      if (at < bytes.length) {
        const part = bytes.subarray(at);
        if (part.length > tag.length - tagReceived) fail('integrity');
        tag.set(part, tagReceived); tagReceived += part.length; received += part.length;
      }
      if (progress) progress({ received, total: size });
    }
    if (received !== size || cipherReceived !== cipherSize || tagReceived !== tag.length || written !== cipherSize) fail('integrity');
    if (!equal(auth.digest(), tag) || hex(digest.digest()) !== expectedHash) fail('integrity');
    cancelled();
    authenticated = true;
    return { received, written };
  } finally {
    signal?.removeEventListener('abort', abort);
    if (!authenticated) { try { await reader.cancel(); } catch {} }
    reader.releaseLock();
    key.fill(0); enc.fill(0); macKey.fill(0); identity.fill(0); header.fill(0); tag.fill(0); buffer.fill(0);
    auth.destroy(); digest.destroy();
  }
}

// MAVSEAL2: "MAVSEAL2" | key id (4) | nonce prefix (8) | record*, record = length (4, big-endian) | AES-256-CTR | HMAC-SHA256 (32).
// Mirrors AppUpdateManager_SealV2.cs and publish.seal2. Counter block = nonce prefix | segment index | block index (big-endian);
// the MAC covers header | length | segment index | last flag | ciphertext. Unlike MAVSEAL1 every segment is authenticated BEFORE
// its plaintext reaches the sink; a segment is at most MAX_SEGMENT bytes, so memory stays bounded. The last flag is set where a
// record ends exactly at the descriptor size, so a package cut at a record edge fails the tag of its new final record.
const HEADER2 = 20, MAX_SEGMENT = 8 * 1024 * 1024;
async function unseal2(stream, descriptor, keyBytes, sink, signal, progress) {
  if (!descriptor || !Number.isSafeInteger(descriptor.size) || descriptor.size < 57 || descriptor.size >= 2 ** 31
      || typeof descriptor.sha256 !== 'string' || !/^[a-f0-9]{64}$/i.test(descriptor.sha256)
      || typeof descriptor.filename !== 'string' || descriptor.filename.length < 1 || descriptor.filename.length > 160
      || !['android-arm64', 'windows-x64', 'linux-x64'].includes(descriptor.platform)) fail('descriptor');
  if (!(keyBytes instanceof Uint8Array) || keyBytes.length !== 32) fail('key');
  if (!sink || typeof sink.write !== 'function') fail('source');
  if (!globalThis.crypto?.subtle) fail('unsupported');
  const size = descriptor.size, expectedHash = descriptor.sha256.toLowerCase();
  const cancelled = () => { if (signal?.aborted) fail('cancelled'); };
  cancelled();
  const key = keyBytes.slice(), enc = hmac(sha256, key, text.encode('mav-seal2-enc'));
  const macKey = hmac(sha256, key, text.encode('mav-seal2-mac'));
  const identity = sha256.create().update(text.encode('mav-seal-id')).update(key).digest().slice(0, 4);
  const digest = sha256.create();
  const header = new Uint8Array(HEADER2), lengthBytes = new Uint8Array(4), tag = new Uint8Array(32);
  const reader = stream.getReader();
  const abort = () => { reader.cancel().catch(() => {}); };
  signal?.addEventListener('abort', abort, { once: true });
  let received = 0, written = 0, authenticated = false;
  // Parser state: 0 header, 1 length, 2 ciphertext, 3 tag.
  let state = 0, stateReceived = 0, segment = 0, cipher = null, cipherLength = 0, recordEnd = 0;
  let aes;
  async function finishRecord() {
    const last = recordEnd === size;
    const index = new Uint8Array([segment >>> 24, segment >>> 16, segment >>> 8, segment, last ? 1 : 0].map(x => x & 255));
    const expected = hmac.create(sha256, macKey).update(header).update(lengthBytes).update(index).update(cipher).digest();
    if (!equal(expected, tag)) fail('integrity');
    const counter = new Uint8Array(16);
    counter.set(header.subarray(12, 20));
    new DataView(counter.buffer).setUint32(8, segment, false);
    let plaintext;
    try {
      plaintext = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-CTR', counter, length: 32 }, aes, cipher));
    } catch { fail('integrity'); }
    try {
      for (let at = 0; at < plaintext.length; at += 1024 * 1024) {
        cancelled();
        try { await sink.write(plaintext.subarray(at, Math.min(plaintext.length, at + 1024 * 1024))); } catch { fail('storage'); }
      }
      written += plaintext.length;
    } finally { plaintext.fill(0); cipher.fill(0); cipher = null; }
    segment++;
  }
  try {
    aes = await crypto.subtle.importKey('raw', enc, 'AES-CTR', false, ['decrypt']);
    for (;;) {
      cancelled();
      let next;
      try { next = await reader.read(); } catch { cancelled(); fail('source'); }
      cancelled();
      if (next.done) break;
      const bytes = next.value;
      if (!(bytes instanceof Uint8Array)) fail('source');
      if (bytes.length > size - received) fail('integrity');
      digest.update(bytes);
      received += bytes.length;
      let at = 0;
      while (at < bytes.length) {
        if (state === 0) {
          const count = Math.min(bytes.length - at, HEADER2 - stateReceived);
          header.set(bytes.subarray(at, at + count), stateReceived); stateReceived += count; at += count;
          if (stateReceived === HEADER2) {
            if (!equal(header.subarray(0, 8), text.encode('MAVSEAL2'))) fail('header');
            if (!equal(header.subarray(8, 12), identity)) fail('key');
            state = 1; stateReceived = 0;
          }
        } else if (state === 1) {
          const count = Math.min(bytes.length - at, 4 - stateReceived);
          lengthBytes.set(bytes.subarray(at, at + count), stateReceived); stateReceived += count; at += count;
          if (stateReceived === 4) {
            cipherLength = new DataView(lengthBytes.buffer).getUint32(0, false);
            const start = received - (bytes.length - at);
            // A record must hold at least one byte, stay within MAX_SEGMENT and end inside the descriptor size.
            if (cipherLength < 1 || cipherLength > MAX_SEGMENT || start + cipherLength + 32 > size) fail('integrity');
            recordEnd = start + cipherLength + 32;
            cipher = new Uint8Array(cipherLength); state = 2; stateReceived = 0;
          }
        } else if (state === 2) {
          const count = Math.min(bytes.length - at, cipherLength - stateReceived);
          cipher.set(bytes.subarray(at, at + count), stateReceived); stateReceived += count; at += count;
          if (stateReceived === cipherLength) { state = 3; stateReceived = 0; }
        } else {
          const count = Math.min(bytes.length - at, 32 - stateReceived);
          tag.set(bytes.subarray(at, at + count), stateReceived); stateReceived += count; at += count;
          if (stateReceived === 32) { await finishRecord(); state = 1; stateReceived = 0; }
        }
      }
      if (progress) progress({ received, total: size });
    }
    if (received !== size || state !== 1 || stateReceived !== 0 || segment < 1 || recordEnd !== size) fail('integrity');
    if (hex(digest.digest()) !== expectedHash) fail('integrity');
    cancelled();
    authenticated = true;
    return { received, written };
  } finally {
    signal?.removeEventListener('abort', abort);
    if (!authenticated) { try { await reader.cancel(); } catch {} }
    reader.releaseLock();
    key.fill(0); enc.fill(0); macKey.fill(0); identity.fill(0); header.fill(0); tag.fill(0); lengthBytes.fill(0);
    cipher?.fill(0);
    digest.destroy();
  }
}
