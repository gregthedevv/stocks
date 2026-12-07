// Shared wallet helpers: Privy (the wallet provider that holds the keys) and the Elysium network.
// This site never sees or stores a private key.
const PRIVY = 'https://api.privy.io';
const ELYSIUM_RPC = 'https://rpc.elysium.kinetiq.xyz';
const CHAIN_ID = 99901;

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

// One wallet per X account. The X account ID never changes, even if the handle does.
function externalIdFor(session){ return /^[0-9]{1,32}$/.test(session.id) ? 'x_' + session.id : null; }

async function findWallet(externalId){
  const r = await privy('/v1/wallets?chain_type=ethereum&external_id=' + encodeURIComponent(externalId));
  if (!r.ok) throw new Error('lookup ' + r.status);
  const j = await r.json();
  const hit = (Array.isArray(j.data) ? j.data : []).filter(function(w){ return w && w.external_id === externalId && okAddress(w.address) && !w.archived_at; })[0];
  return hit || null;
}

// One call to the Elysium node. Throws when the node reports an error.
async function rpc(method, params){
  const r = await fetch(ELYSIUM_RPC, { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: method, params: params }) });
  if (!r.ok) throw new Error('rpc ' + r.status);
  const j = await r.json();
  if (j.error || typeof j.result !== 'string'){ const e = new Error('rpc error'); e.rpc = j.error || {}; throw e; }
  return j.result;
}

// Wei to a decimal HYPE string with up to 6 decimals, rounded down, without floating point.
function formatWei(v){
  let wei;
  try { wei = BigInt(v); } catch (e) { return null; }
  const whole = wei / 10n ** 18n;
  const frac = (wei % 10n ** 18n).toString().padStart(18, '0').slice(0, 6).replace(/0+$/, '');
  return whole.toString() + (frac ? '.' + frac : '');
}
// A decimal HYPE string to wei. Returns null unless it is a plain positive number with at most 18 decimals.
function parseHype(text){
  if (typeof text !== 'string' || text.length > 40 || !/^(\d+)(\.\d{1,18})?$/.test(text)) return null;
  const parts = text.split('.');
  const wei = BigInt(parts[0]) * 10n ** 18n + BigInt((parts[1] || '').padEnd(18, '0'));
  return wei > 0n ? wei : null;
}
async function hypeBalance(address){
  try { return formatWei(await rpc('eth_getBalance', [address, 'latest'])); } catch (e) { return null; }
}

module.exports = { CHAIN_ID, privyReady, privy, okAddress, externalIdFor, findWallet, rpc, formatWei, parseHype, hypeBalance };
