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

// Base units to a decimal string with up to `shown` decimals, rounded down, without floating point.
function formatUnits(v, decimals, shown){
  let n;
  try { n = BigInt(v); } catch (e) { return null; }
  const d = BigInt(decimals == null ? 18 : decimals), keep = shown == null ? 6 : shown;
  const whole = n / 10n ** d;
  const frac = d === 0n ? '' : (n % 10n ** d).toString().padStart(Number(d), '0').slice(0, keep).replace(/0+$/, '');
  return whole.toString() + (frac ? '.' + frac : '');
}
function formatWei(v){ return formatUnits(v, 18, 6); }
// A decimal string to base units. Returns null unless it is a plain positive number with no more decimals than the asset has.
function parseUnits(text, decimals){
  if (typeof text !== 'string' || text.length > 60 || !/^\d+(\.\d+)?$/.test(text)) return null;
  const parts = text.split('.'), frac = parts[1] || '';
  if (frac.length > decimals) return null;
  const n = BigInt(parts[0]) * 10n ** BigInt(decimals) + BigInt(frac.padEnd(decimals, '0') || '0');
  return n > 0n ? n : null;
}
function parseHype(text){ return parseUnits(text, 18); }
async function hypeBalance(address){
  try { return formatWei(await rpc('eth_getBalance', [address, 'latest'])); } catch (e) { return null; }
}

// ERC-20 reads and the transfer call, encoded by hand (no libraries).
const pad = function(hexNo0x){ return hexNo0x.toLowerCase().padStart(64, '0'); };
async function tokenBalance(token, owner){ return BigInt(await rpc('eth_call', [{ to: token, data: '0x70a08231' + pad(owner.slice(2)) }, 'latest'])); }
async function tokenDecimals(token){
  const d = BigInt(await rpc('eth_call', [{ to: token, data: '0x313ce567' }, 'latest']));
  if (d > 36n) throw new Error('decimals');
  return Number(d);
}
function transferData(to, amount){ return '0xa9059cbb' + pad(to.slice(2)) + pad(amount.toString(16)); }

// The assets Montra pairs against. A wallet may hold these without having traded on Montra.
const PAIR_TOKENS = [['KNTQ','0xe45a355d9e9cad2ad85f2d03e3ee3102a036acf0'],['wQQQx','0x9039ebd84ee2a0e198eb265e692390762995872c'],['MONTRA','0x063f7cc5339f92a5fd7baf3d22233044fda1f327'],['wNVDAx','0x11265018bf2d5a99fb71efae73ad670203c1df44'],['wSPYx','0x437c847644ff22cbcf0ea56896aa25504aad93b4'],['EQTSLA','0x7559191f12413d122493fe43de6d0b4544c6579f'],['EQANT','0x529f5b123d6782f0a09f59587bc87d86adc65652'],['EQSPCX','0x8264c91cedfe6cc078116083d5a3e198c16b1898'],['ANT3L','0xc03449cd7633b2fbe33c3b9ab49e7420f32b0b83'],['NVDA3L','0xc4be5f25dfaa81ed188db01fee37e2ed4163c8d5']];
const MONTRA_API = 'https://api.montramarkets.xyz';

// Tokens the wallet holds: launches it holds according to Montra, plus any pair assets found on the network.
// Returns null when neither source answered.
async function tokenHoldings(address){
  const out = [], seen = {};
  let answered = false;
  try {
    const r = await fetch(MONTRA_API + '/api/wallets/' + address.toLowerCase() + '/holdings?limit=50');
    if (r.ok){
      const j = await r.json();
      answered = true;
      (Array.isArray(j.holdings) ? j.holdings : []).forEach(function(h){
        if (!h || !okAddress(h.address) || !/^\d+$/.test(String(h.balance)) || BigInt(h.balance) === 0n) return;
        const a = h.address.toLowerCase();
        if (seen[a]) return;
        seen[a] = 1;
        out.push({ address: a, symbol: String(h.symbol || '').slice(0, 24), name: String(h.name || '').slice(0, 60),
          image: typeof h.imageUrl === 'string' && /^https:\/\//.test(h.imageUrl) ? h.imageUrl.slice(0, 300) : null,
          decimals: 18, balance: formatUnits(h.balance, 18, 6), usd: typeof h.valueUsd === 'number' && isFinite(h.valueUsd) ? h.valueUsd : null });
      });
    }
  } catch (e) {}
  await Promise.all(PAIR_TOKENS.map(async function(p){
    if (seen[p[1]]) return;
    try {
      const bal = await tokenBalance(p[1], address);
      answered = true;
      if (bal === 0n) return;
      const dec = await tokenDecimals(p[1]);
      out.push({ address: p[1], symbol: p[0], name: p[0], image: null, decimals: dec, balance: formatUnits(bal, dec, 6), usd: null });
    } catch (e) {}
  }));
  return answered ? out : null;
}

module.exports = { CHAIN_ID, privyReady, privy, okAddress, externalIdFor, findWallet, rpc, formatUnits, formatWei, parseUnits, parseHype, hypeBalance, tokenBalance, tokenDecimals, transferData, tokenHoldings };
