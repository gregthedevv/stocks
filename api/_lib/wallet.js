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

// Like rpc, for calls whose answer may be an object or nothing yet (a receipt, for one).
async function rpcAny(method, params){
  const r = await fetch(ELYSIUM_RPC, { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: method, params: params }) });
  if (!r.ok) throw new Error('rpc ' + r.status);
  const j = await r.json();
  if (j.error){ const e = new Error('rpc error'); e.rpc = j.error; throw e; }
  return j.result == null ? null : j.result;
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
const ZERO_ADDRESS = '0x0000000000000000000000000000000000000000';

// Tokens the wallet holds: launches it holds according to Montra, plus any pair assets found on the network.
// Returns null when neither source answered.
// Reads a token's symbol or name from its contract. Returns '' when the contract does not answer with text.
async function tokenText(token, selector){
  try {
    const hex = (await rpc('eth_call', [{ to: token, data: selector }, 'latest'])).replace(/^0x/, '');
    if (hex.length < 128) return '';
    const len = Number(BigInt('0x' + hex.slice(64, 128)));
    if (!(len > 0) || len > 64) return '';
    return Buffer.from(hex.slice(128, 128 + len * 2), 'hex').toString('utf8').replace(/[^\x20-\x7e]/g, '').trim();
  } catch (e) { return ''; }
}

// Tokens the wallet holds. Montra's list says which launches to look at and what they are worth;
// the balances themselves are read from the network, so a trade shows up straight away.
// `extra` is a list of further token addresses to check (tokens just bought, which Montra may not list yet).
// Returns null when neither source answered.
async function tokenHoldings(address, extra){
  const found = [], seen = {};
  let answered = false;
  try {
    const r = await fetch(MONTRA_API + '/api/wallets/' + address.toLowerCase() + '/holdings?limit=50');
    if (r.ok){
      const j = await r.json();
      answered = true;
      (Array.isArray(j.holdings) ? j.holdings : []).forEach(function(h){
        if (!h || !okAddress(h.address) || !/^\d+$/.test(String(h.balance))) return;
        const a = h.address.toLowerCase();
        if (seen[a]) return;
        seen[a] = 1;
        found.push({ address: a, symbol: String(h.symbol || '').slice(0, 24), name: String(h.name || '').slice(0, 60),
          image: typeof h.imageUrl === 'string' && /^https:\/\//.test(h.imageUrl) ? h.imageUrl.slice(0, 300) : null,
          listed: BigInt(h.balance), listedUsd: typeof h.valueUsd === 'number' && isFinite(h.valueUsd) ? h.valueUsd : null });
      });
    }
  } catch (e) {}
  PAIR_TOKENS.forEach(function(p){ if (!seen[p[1]]){ seen[p[1]] = 1; found.push({ address: p[1], symbol: p[0], name: p[0], image: null, pair: true }); } });
  (Array.isArray(extra) ? extra : []).slice(0, 20).forEach(function(a){
    if (!okAddress(a)) return;
    a = a.toLowerCase();
    if (a === ZERO_ADDRESS || seen[a]) return;
    seen[a] = 1;
    found.push({ address: a, symbol: '', name: '', image: null, lookup: true });
  });

  const out = [];
  await Promise.all(found.map(async function(t){
    let bal;
    try { bal = await tokenBalance(t.address, address); answered = true; }
    catch (e) {
      // The network did not answer for this token: fall back to Montra's figure if there is one.
      if (t.listed == null) return;
      bal = t.listed;
    }
    if (bal === 0n) return;
    let dec = 18;
    if (t.pair || t.lookup){ try { dec = await tokenDecimals(t.address); } catch (e) { return; } }
    if (t.lookup){
      const got = await Promise.all([tokenText(t.address, '0x95d89b41'), tokenText(t.address, '0x06fdde03')]);
      t.symbol = got[0].slice(0, 24); t.name = got[1].slice(0, 60);
      if (!t.symbol) return;
    }
    // Montra's dollar value, scaled to the balance the network reports.
    let usd = null;
    if (t.listedUsd != null && t.listed > 0n) usd = t.listedUsd * Number(bal * 1000000n / t.listed) / 1e6;
    out.push({ address: t.address, symbol: t.symbol, name: t.name, image: t.image, decimals: dec, balance: formatUnits(bal, dec, 6), usd: usd });
  }));
  out.sort(function(x, y){ return (y.usd || 0) - (x.usd || 0) || (x.symbol < y.symbol ? -1 : 1); });
  return answered ? out : null;
}

// Montra's dollar price for HYPE (pass nothing) or for a token. Returns null when Montra has no price.
const priceCache = {};
async function usdPrice(asset){
  const a = asset ? String(asset).toLowerCase() : ZERO_ADDRESS, hit = priceCache[a];
  if (hit && Date.now() - hit.at < 60000) return hit.usd;
  let usd = null;
  try {
    if (a !== ZERO_ADDRESS){
      const r = await fetch(MONTRA_API + '/api/tokens/' + a);
      if (r.ok){ const j = await r.json(), t = j.token || j; if (typeof t.priceUsd === 'number' && isFinite(t.priceUsd)) usd = t.priceUsd; }
    }
    if (usd == null){
      // A pair asset: read its price from any token that trades against it.
      const r = await fetch(MONTRA_API + '/api/tokens?limit=1&quote=' + a);
      if (r.ok){ const j = await r.json(), q = ((j.tokens || [])[0] || {}).quote || {}; if (typeof q.usd === 'number' && isFinite(q.usd)) usd = q.usd; }
    }
  } catch (e) {}
  priceCache[a] = { usd: usd, at: Date.now() };
  return usd;
}

// Has the wallet provider sign a transaction, then broadcasts it to Elysium. Returns the transaction hash.
// Throws an Error whose `stage` is 'sign' (nothing was sent) or 'send' (the network refused it).
async function signAndSend(walletId, tx){
  let signed;
  try {
    const r = await privy('/v1/wallets/' + encodeURIComponent(walletId) + '/rpc', { body: { method: 'eth_signTransaction', params: { transaction: tx } } });
    const j = await r.json().catch(function(){ return {}; });
    signed = r.ok && j.data && j.data.signed_transaction;
  } catch (e) { signed = null; }
  if (typeof signed !== 'string' || !/^0x[0-9a-fA-F]+$/.test(signed)){ const e = new Error('sign'); e.stage = 'sign'; throw e; }
  try { return await rpc('eth_sendRawTransaction', [signed]); }
  catch (e) { const x = new Error('send'); x.stage = 'send'; x.why = e.rpc && typeof e.rpc.message === 'string' ? e.rpc.message.slice(0, 140) : ''; throw x; }
}

// Montra's contracts, found through its on-chain registry.
const REGISTRY = '0xf1e2fa75422f889e565f3142bdbf60b28dce2aa7';
const ZERO = '0x0000000000000000000000000000000000000000';
const SEL = { get: '0x8eaa6ac0', isKnownHook: '0xfc40113f', tokenView: '0x72d9d212', quote: '0x9efe7d00', swap: '0x9bfaf204', approve: '0x095ea7b3', allowance: '0xdd62ed3e' };
const h32 = function(x){ return BigInt.asUintN(256, BigInt(x)).toString(16).padStart(64, '0'); };
const word = function(hex, i){ return hex.replace(/^0x/, '').slice(i * 64, i * 64 + 64); };
const wAddr = function(hex, i){ return '0x' + word(hex, i).slice(24); };
const wInt = function(hex, i, bits, signed){ const m = BigInt.asUintN(bits || 256, BigInt('0x' + (word(hex, i) || '0'))); return signed ? BigInt.asIntN(bits || 256, m) : m; };
const strKey = function(text){ return Buffer.from(text, 'utf8').toString('hex').padEnd(64, '0'); };
const call = function(to, data, from){ const c = { to: to, data: data }; if (from) c.from = from; return rpc('eth_call', [c, 'latest']); };
const keyEnc = function(k){ return pad(k.currency0.slice(2)) + pad(k.currency1.slice(2)) + h32(k.fee) + h32(k.tickSpacing) + pad(k.hooks.slice(2)); };

let montra = null;
async function montraContracts(){
  if (montra) return montra;
  const got = await Promise.all([call(REGISTRY, SEL.get + strKey('router')), call(REGISTRY, SEL.get + strKey('lens'))]);
  const router = wAddr(got[0], 0), lens = wAddr(got[1], 0);
  if (router === ZERO || lens === ZERO) throw new Error('registry');
  montra = { router: router, lens: lens };
  return montra;
}
// The Montra pool for a launched token. Returns null when the token has no pool Montra recognises.
async function poolFor(token){
  const m = await montraContracts();
  let view;
  try { view = await call(m.lens, SEL.tokenView + pad(token.slice(2))); } catch (e) { return null; }
  if (view.replace(/^0x/, '').length < 64 * 5) return null;
  const key = { currency0: wAddr(view, 0), currency1: wAddr(view, 1), fee: wInt(view, 2, 24), tickSpacing: wInt(view, 3, 24, true), hooks: wAddr(view, 4) };
  token = token.toLowerCase();
  if (key.currency0 !== token && key.currency1 !== token) return null;
  if (key.hooks === ZERO || wInt(await call(REGISTRY, SEL.isKnownHook + pad(key.hooks.slice(2))), 0) !== 1n) return null;
  const quote = key.currency0 === token ? key.currency1 : key.currency0;
  const known = PAIR_TOKENS.filter(function(p){ return p[1] === quote; })[0];
  return { router: m.router, key: key, token: token, quote: quote, quoteNative: quote === ZERO, quoteSymbol: quote === ZERO ? 'HYPE' : known ? known[0] : quote.slice(0, 6) + '…' + quote.slice(-4) };
}
async function poolQuote(pool, zeroForOne, amountIn, from){ return wInt(await call(pool.router, SEL.quote + keyEnc(pool.key) + h32(zeroForOne ? 1 : 0) + h32(amountIn), from), 0); }
function swapData(pool, zeroForOne, amountIn, minOut, recipient, deadline){ return SEL.swap + keyEnc(pool.key) + h32(zeroForOne ? 1 : 0) + h32(amountIn) + h32(minOut) + pad(recipient.slice(2)) + h32(deadline); }
async function allowance(token, owner, spender){ return wInt(await call(token, SEL.allowance + pad(owner.slice(2)) + pad(spender.slice(2))), 0); }
function approveData(spender, amount){ return SEL.approve + pad(spender.slice(2)) + h32(amount); }

module.exports = { CHAIN_ID, privyReady, privy, okAddress, externalIdFor, findWallet, rpc, formatUnits, formatWei, parseUnits, parseHype, hypeBalance, tokenBalance, tokenDecimals, transferData, tokenHoldings, signAndSend, poolFor, poolQuote, swapData, allowance, approveData, ZERO, REGISTRY, rpcAny, usdPrice };
