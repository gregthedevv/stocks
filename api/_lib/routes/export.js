// Hands the signed-in person the private key of their Montrabot wallet, so they can move to a wallet app they hold themselves.
// Privy encrypts the key to a one-time key made here; this function decrypts it, checks it against the wallet's address,
// and returns it once over the person's own HTTPS connection. It is never logged or stored.
// Because the key controls the wallet outright, the person must have signed in within the last few minutes.
const crypto = require('crypto');
const s = require('../session');
const w = require('../wallet');
const hpke = require('../hpke');
const { keccak256 } = require('../keccak');

const FRESH_MINUTES = 10;
function readBody(req){
  if (req.body && typeof req.body === 'object') return Promise.resolve(req.body);
  return new Promise(function(done){
    let text = '';
    req.on('data', function(c){ text += c; if (text.length > 1024) req.destroy(); });
    req.on('end', function(){ try { done(JSON.parse(text || '{}')); } catch (e) { done({}); } });
    req.on('error', function(){ done({}); });
  });
}
// The Ethereum address that a private key controls.
function addressOf(keyHex){
  const e = crypto.createECDH('secp256k1');
  e.setPrivateKey(Buffer.from(keyHex, 'hex'));
  return '0x' + keccak256(e.getPublicKey().subarray(1)).slice(24);
}
async function askPrivy(walletId, publicKeyBase64){
  const r = await w.privy('/v1/wallets/' + encodeURIComponent(walletId) + '/export', { body: { encryption_type: 'HPKE', recipient_public_key: publicKeyBase64 } });
  const j = await r.json().catch(function(){ return {}; });
  return { ok: r.ok && typeof j.ciphertext === 'string' && typeof j.encapsulated_key === 'string', status: r.status, j: j };
}

module.exports = async function handler(req, res){
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST'){ res.setHeader('Allow', 'POST'); return s.json(res, 405, { error: 'Use POST.' }); }
  if (!s.configured() || !w.privyReady()) return s.json(res, 503, { error: 'Wallets are not connected yet.' });
  let origin = '';
  try { origin = new URL(req.headers.origin || '').host; } catch (e) {}
  if (!origin || origin !== new URL(s.siteUrl(req)).host && origin !== req.headers.host) return s.json(res, 403, { error: 'This request did not come from the Montrabot site.' });
  const session = s.open(s.readCookies(req)[s.SESSION_COOKIE]);
  if (!session) return s.json(res, 401, { error: 'Sign in with X first.' });
  const externalId = w.externalIdFor(session);
  if (!externalId) return s.json(res, 400, { error: 'Unexpected account.' });
  // How long ago this sign-in happened, worked out from when the session ends.
  const signedInAt = Number(session.exp) - s.SESSION_DAYS * 24 * 60 * 60 * 1000;
  if (!(Date.now() - signedInAt < FRESH_MINUTES * 60000))
    return s.json(res, 403, { fresh: false, error: 'For your safety, sign out and sign in with X again, then export within ' + FRESH_MINUTES + ' minutes.' });
  const body = await readBody(req);
  if (body.understood !== true) return s.json(res, 400, { error: 'Confirm that you understand what exporting the key means.' });

  try {
    const wallet = await w.findWallet(externalId);
    if (!wallet) return s.json(res, 404, { error: 'No wallet yet. Open the Wallet page first.' });
    const me = hpke.newRecipient();
    // Privy takes the one-time public key as a raw point; fall back to the wrapped form if it asks for that.
    let got = await askPrivy(wallet.id, me.publicKey.toString('base64'));
    if (!got.ok && got.status >= 400 && got.status < 500 && got.status !== 401 && got.status !== 403) got = await askPrivy(wallet.id, hpke.spki(me.publicKey).toString('base64'));
    if (!got.ok) return s.json(res, 502, { error: 'The wallet service did not release the key (' + got.status + ').' + (got.status === 401 || got.status === 403 ? ' Key export may be switched off for this wallet in the wallet provider\'s settings.' : '') });
    let plain;
    try { plain = hpke.open(me, Buffer.from(got.j.encapsulated_key, 'base64'), Buffer.from(got.j.ciphertext, 'base64')); }
    catch (e) { return s.json(res, 502, { error: 'The key arrived but could not be decrypted. Nothing was shown.' }); }
    // The key may arrive as 32 raw bytes or as hex text.
    const text = plain.toString('utf8').trim().replace(/^0x/i, '');
    const keyHex = plain.length === 32 ? plain.toString('hex') : /^[0-9a-fA-F]{64}$/.test(text) ? text.toLowerCase() : null;
    if (!keyHex || addressOf(keyHex) !== wallet.address.toLowerCase())
      return s.json(res, 502, { error: 'The key that arrived does not match your wallet, so it was not shown.' });
    s.json(res, 200, { ok: true, address: wallet.address, privateKey: '0x' + keyHex });
  } catch (e) {
    s.json(res, 502, { error: 'The wallet service did not answer. Try again in a moment.' });
  }
};
