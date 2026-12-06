// Returns the signed-in person's Montrabot wallet on Elysium, creating it on first use.
// Wallet keys are held by Privy, a wallet provider. This site never sees or stores a private key.
// Needs PRIVY_APP_ID and PRIVY_APP_SECRET in the host's environment.
const s = require('./_lib/session');

const PRIVY = 'https://api.privy.io';
const ELYSIUM_RPC = 'https://rpc.elysium.kinetiq.xyz';

function privyReady(){ return Boolean(process.env.PRIVY_APP_ID && process.env.PRIVY_APP_SECRET); }
function privy(path, opt){
  const o = opt || {};
  const headers = {
    'privy-app-id': process.env.PRIVY_APP_ID,
    'Authorization': 'Basic ' + Buffer.from(process.env.PRIVY_APP_ID + ':' + process.env.PRIVY_APP_SECRET).toString('base64'),
    'Content-Type': 'application/json'
  };
  if (o.idempotency) headers['privy-idempotency-key'] = o.idempotency;
  return fetch(PRIVY + path, { method: o.body ? 'POST' : 'GET', headers: headers, body: o.body ? JSON.stringify(o.body) : undefined });
}
function okAddress(a){ return typeof a === 'string' && /^0x[0-9a-fA-F]{40}$/.test(a); }

async function findWallet(externalId){
  const r = await privy('/v1/wallets?chain_type=ethereum&external_id=' + encodeURIComponent(externalId));
  if (!r.ok) throw new Error('lookup ' + r.status);
  const j = await r.json();
  const hit = (Array.isArray(j.data) ? j.data : []).filter(function(w){ return w && w.external_id === externalId && okAddress(w.address) && !w.archived_at; })[0];
  return hit || null;
}

// Wei (hex) to a decimal HYPE string with up to 6 decimals, without floating point.
function formatWei(hex){
  let wei;
  try { wei = BigInt(hex); } catch (e) { return null; }
  const whole = wei / 10n ** 18n;
  const frac = (wei % 10n ** 18n).toString().padStart(18, '0').slice(0, 6).replace(/0+$/, '');
  return whole.toString() + (frac ? '.' + frac : '');
}
async function hypeBalance(address){
  try {
    const r = await fetch(ELYSIUM_RPC, { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'eth_getBalance', params: [address, 'latest'] }) });
    if (!r.ok) return null;
    const j = await r.json();
    return typeof j.result === 'string' ? formatWei(j.result) : null;
  } catch (e) { return null; }
}

module.exports = async function handler(req, res){
  if (!s.configured()) return s.json(res, 200, { ready: false, reason: 'signin' });
  const session = s.open(s.readCookies(req)[s.SESSION_COOKIE]);
  if (!session) return s.json(res, 401, { ready: privyReady(), error: 'Sign in with X first.' });
  if (!privyReady()) return s.json(res, 200, { ready: false, reason: 'wallets' });
  if (!/^[0-9]{1,32}$/.test(session.id)) return s.json(res, 400, { ready: true, error: 'Unexpected account.' });

  // One wallet per X account. The X account ID never changes, even if the handle does.
  const externalId = 'x_' + session.id;
  try {
    let wallet = await findWallet(externalId);
    if (!wallet){
      const r = await privy('/v1/wallets', {
        body: { chain_type: 'ethereum', external_id: externalId, display_name: ('@' + session.username).slice(0, 100) },
        idempotency: 'montrabot_' + externalId
      });
      if (r.ok){
        const w = await r.json();
        if (okAddress(w.address)) wallet = w;
      }
      // If two requests raced, the other one created it: look again.
      if (!wallet) wallet = await findWallet(externalId);
    }
    if (!wallet) return s.json(res, 502, { ready: true, error: 'The wallet could not be created right now. Please try again.' });
    s.json(res, 200, { ready: true, address: wallet.address, network: 'Elysium', chain_id: 99901, hype: await hypeBalance(wallet.address) });
  } catch (e) {
    s.json(res, 502, { ready: true, error: 'The wallet service did not answer. Please try again.' });
  }
};
