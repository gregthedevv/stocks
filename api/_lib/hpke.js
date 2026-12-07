// Opens a message sealed with HPKE (RFC 9180), base mode, in the one suite Privy uses to hand over a wallet key:
// DHKEM(P-256, HKDF-SHA256), HKDF-SHA256, ChaCha20-Poly1305. Built on Node's own crypto, no libraries.
const crypto = require('crypto');

const KEM_SUITE = Buffer.concat([Buffer.from('KEM'), Buffer.from([0x00, 0x10])]);
const HPKE_SUITE = Buffer.concat([Buffer.from('HPKE'), Buffer.from([0x00, 0x10, 0x00, 0x01, 0x00, 0x03])]);
const V1 = Buffer.from('HPKE-v1');
const i2osp2 = function(n){ return Buffer.from([n >> 8, n & 255]); };
const hmac = function(key, data){ return crypto.createHmac('sha256', key).update(data).digest(); };
function extract(suite, salt, label, ikm){ return hmac(salt.length ? salt : Buffer.alloc(32), Buffer.concat([V1, suite, Buffer.from(label), ikm])); }
function expand(suite, prk, label, info, len){
  const full = Buffer.concat([i2osp2(len), V1, suite, Buffer.from(label), info]);
  let out = Buffer.alloc(0), t = Buffer.alloc(0);
  for (let i = 1; out.length < len; i++){ t = hmac(prk, Buffer.concat([t, full, Buffer.from([i])])); out = Buffer.concat([out, t]); }
  return out.subarray(0, len);
}
// The shared secret both sides derive from the sender's one-time key and the recipient's key.
function sharedSecret(dh, enc, pkR){
  const prk = extract(KEM_SUITE, Buffer.alloc(0), 'eae_prk', dh);
  return expand(KEM_SUITE, prk, 'shared_secret', Buffer.concat([enc, pkR]), 32);
}
function keyAndNonce(secret, info){
  const none = Buffer.alloc(0);
  const context = Buffer.concat([Buffer.from([0]), extract(HPKE_SUITE, none, 'psk_id_hash', none), extract(HPKE_SUITE, none, 'info_hash', info)]);
  const prk = extract(HPKE_SUITE, secret, 'secret', none);
  return { key: expand(HPKE_SUITE, prk, 'key', context, 32), nonce: expand(HPKE_SUITE, prk, 'base_nonce', context, 12) };
}

// A fresh recipient key pair. `publicKey` is the uncompressed P-256 point (65 bytes).
function newRecipient(){
  const ecdh = crypto.createECDH('prime256v1');
  ecdh.generateKeys();
  return { ecdh: ecdh, publicKey: ecdh.getPublicKey() };
}
// The same public key wrapped as SPKI DER, for services that want that form.
function spki(publicKey){ return Buffer.concat([Buffer.from('3059301306072a8648ce3d020106082a8648ce3d030107034200', 'hex'), publicKey]); }
// Accepts the sender's key as a raw point or as SPKI DER.
function rawPoint(buf){ return buf.length === 65 ? buf : buf.length === 91 ? buf.subarray(26) : buf; }

function open(recipient, encapsulatedKey, ciphertext, info){
  const enc = rawPoint(encapsulatedKey);
  if (enc.length !== 65 || enc[0] !== 4 || ciphertext.length < 17) throw new Error('hpke input');
  const kn = keyAndNonce(sharedSecret(recipient.ecdh.computeSecret(enc), enc, recipient.publicKey), info || Buffer.alloc(0));
  const d = crypto.createDecipheriv('chacha20-poly1305', kn.key, kn.nonce, { authTagLength: 16 });
  d.setAuthTag(ciphertext.subarray(ciphertext.length - 16));
  return Buffer.concat([d.update(ciphertext.subarray(0, ciphertext.length - 16)), d.final()]);
}
// The sending side, used only to test `open` against itself.
function seal(recipientPublicKey, plaintext, info){
  const eph = crypto.createECDH('prime256v1'); eph.generateKeys();
  const enc = eph.getPublicKey();
  const kn = keyAndNonce(sharedSecret(eph.computeSecret(recipientPublicKey), enc, recipientPublicKey), info || Buffer.alloc(0));
  const c = crypto.createCipheriv('chacha20-poly1305', kn.key, kn.nonce, { authTagLength: 16 });
  const body = Buffer.concat([c.update(plaintext), c.final()]);
  return { encapsulatedKey: enc, ciphertext: Buffer.concat([body, c.getAuthTag()]) };
}

module.exports = { newRecipient, spki, open, seal, _internal: { extract, expand, KEM_SUITE, HPKE_SUITE, sharedSecret, keyAndNonce } };
