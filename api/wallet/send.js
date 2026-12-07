// Sends HYPE, or a token the wallet holds, from the signed-in person's Montrabot wallet to another address on Elysium.
// The transaction is signed by Privy, the wallet provider that holds the key, then broadcast to Elysium by this function.
const s = require('../_lib/session');
const w = require('../_lib/wallet');
const kv = require('../_lib/kv');

// Guards on money leaving a wallet. A send worth this much or more must be confirmed a second time,
// and a wallet cannot send more than the daily limit in one UTC day. Both are in US dollars at Montra's price.
const CONFIRM_USD = Number(process.env.SEND_CONFIRM_USD) > 0 ? Number(process.env.SEND_CONFIRM_USD) : 100;
const LIMIT_USD = Number(process.env.SEND_LIMIT_USD) > 0 ? Number(process.env.SEND_LIMIT_USD) : 1000;
const money = function(n){ return '$' + (n >= 100 ? Math.round(n).toLocaleString('en-US') : n.toFixed(2)); };

function readBody(req){
  if (req.body && typeof req.body === 'object') return Promise.resolve(req.body);
  if (typeof req.body === 'string'){ try { return Promise.resolve(JSON.parse(req.body)); } catch (e) { return Promise.resolve(null); } }
  return new Promise(function(done){
    let text = '';
    req.on('data', function(c){ text += c; if (text.length > 4096) req.destroy(); });
    req.on('end', function(){ try { done(JSON.parse(text)); } catch (e) { done(null); } });
    req.on('error', function(){ done(null); });
  });
}
const hex = function(n){ return '0x' + n.toString(16); };

module.exports = async function handler(req, res){
  if (req.method !== 'POST'){ res.setHeader('Allow', 'POST'); return s.json(res, 405, { error: 'Use POST.' }); }
  if (!s.configured() || !w.privyReady()) return s.json(res, 503, { error: 'Wallets are not connected yet.' });

  // Only this site's own pages may ask for a send.
  let origin = '';
  try { origin = new URL(req.headers.origin || '').host; } catch (e) {}
  if (!origin || origin !== new URL(s.siteUrl(req)).host && origin !== req.headers.host) return s.json(res, 403, { error: 'This request did not come from the Montrabot site.' });

  const session = s.open(s.readCookies(req)[s.SESSION_COOKIE]);
  if (!session) return s.json(res, 401, { error: 'Sign in with X first.' });
  const externalId = w.externalIdFor(session);
  if (!externalId) return s.json(res, 400, { error: 'Unexpected account.' });

  const body = await readBody(req);
  const to = body && body.to, max = body && body.amount === 'max';
  const token = body && body.token ? String(body.token).toLowerCase() : null;   // empty means HYPE
  if (!w.okAddress(to)) return s.json(res, 400, { error: 'Enter a valid address: 0x followed by 40 characters.' });
  if (/^0x0{40}$/.test(to)) return s.json(res, 400, { error: 'That is the zero address. Funds sent there are lost.' });
  if (token && (!w.okAddress(token) || /^0x0{40}$/.test(token))) return s.json(res, 400, { error: 'Unknown token.' });
  if (token && token === to.toLowerCase()) return s.json(res, 400, { error: 'That is the token\'s own contract address. Tokens sent there are lost.' });
  if (!max && (typeof body.amount !== 'string' || !/^\d+(\.\d+)?$/.test(body.amount))) return s.json(res, 400, { error: 'Enter an amount greater than zero.' });

  let wallet, balance, nonce, gasPrice, gasLimit, value, tx, sent, decimals = 18;
  try {
    wallet = await w.findWallet(externalId);
    if (!wallet) return s.json(res, 404, { error: 'No wallet yet. Open the Wallet page first.' });
    if (wallet.address.toLowerCase() === to.toLowerCase()) return s.json(res, 400, { error: 'That is your own Montrabot address.' });
    const got = await Promise.all([
      w.rpc('eth_getBalance', [wallet.address, 'latest']),
      w.rpc('eth_getTransactionCount', [wallet.address, 'pending']),
      w.rpc('eth_gasPrice', [])
    ]);
    balance = BigInt(got[0]); nonce = BigInt(got[1]);
    gasPrice = BigInt(got[2]) * 12n / 10n + 1n;   // a little above the current price so it confirms
  } catch (e) {
    return s.json(res, 502, { error: 'The network did not answer. Nothing was sent. Please try again.' });
  }

  if (token){
    // A token transfer: the amount comes out of the token balance, the fee out of HYPE.
    let held;
    try {
      const code = await w.rpc('eth_getCode', [token, 'latest']);
      if (code === '0x') return s.json(res, 400, { error: 'That address is not a token on Elysium.' });
      const got = await Promise.all([w.tokenBalance(token, wallet.address), w.tokenDecimals(token)]);
      held = got[0]; decimals = got[1];
    } catch (e) {
      return s.json(res, 400, { error: 'That token could not be read on Elysium. Nothing was sent.' });
    }
    sent = max ? held : w.parseUnits(body.amount, decimals);
    if (sent == null || sent <= 0n) return s.json(res, 400, { error: max ? 'You do not hold any of this token.' : 'Enter an amount greater than zero, with at most ' + decimals + ' decimals.' });
    if (sent > held) return s.json(res, 400, { error: 'Not enough of this token. You hold ' + w.formatUnits(held, decimals, 6) + '.' });
    const data = w.transferData(to, sent);
    try { gasLimit = BigInt(await w.rpc('eth_estimateGas', [{ from: wallet.address, to: token, data: data }])) * 13n / 10n; }
    catch (e) { return s.json(res, 400, { error: 'The network says this transfer would fail, so nothing was sent. The token may not allow transfers right now.' }); }
    if (gasLimit > 1000000n) return s.json(res, 400, { error: 'This token needs too much gas to transfer.' });
    if (gasLimit * gasPrice * 2n > balance) return s.json(res, 400, { error: 'Not enough HYPE for the network fee. Add a little HYPE to this wallet first.' });
    value = 0n;
    tx = { to: token, value: '0x0', data: data };
  } else {
    try { gasLimit = BigInt(await w.rpc('eth_estimateGas', [{ from: wallet.address, to: to, value: '0x1' }])) * 12n / 10n; }
    catch (e) { gasLimit = 21000n; }
    if (gasLimit < 21000n) gasLimit = 21000n;
    if (gasLimit > 500000n) return s.json(res, 400, { error: 'That address needs too much gas to receive HYPE.' });
    // Keep twice the estimated fee aside, so the send cannot fail for lack of gas.
    const reserve = gasLimit * gasPrice * 2n;
    value = max ? balance - reserve : w.parseHype(body.amount);
    if (value == null || value <= 0n || value + reserve > balance)
      return s.json(res, 400, { error: 'Not enough HYPE. You can send up to ' + (balance > reserve ? w.formatWei(balance - reserve) : '0') + ' HYPE after the network fee.' });
    sent = value;
    tx = { to: to, value: hex(value) };
  }
  tx.chain_id = w.CHAIN_ID; tx.nonce = Number(nonce); tx.gas_limit = hex(gasLimit); tx.gas_price = hex(gasPrice); tx.type = 0;

  // What the send is worth, when Montra has a price for the asset.
  const price = await w.usdPrice(token);
  const usd = price == null ? null : price * Number(w.formatUnits(sent, decimals, 6));
  const dayKey = 'mb:sent:' + session.id + ':' + new Date().toISOString().slice(0, 10);
  if (usd != null && kv.ready()){
    let used = 0;
    try { used = await kv.total(dayKey); } catch (e) {}
    if (used + usd > LIMIT_USD)
      return s.json(res, 429, { error: 'This would pass your daily send limit of ' + money(LIMIT_USD) + '. You can send about ' + money(Math.max(0, LIMIT_USD - used)) + ' more today. The limit resets at 00:00 UTC.' });
  }
  if (usd != null && usd >= CONFIRM_USD && body.big !== true)
    return s.json(res, 409, { needConfirm: true, usd: usd, error: 'This send is worth about ' + money(usd) + '. Check the address once more, then confirm again to send.' });

  let signed;
  try {
    const r = await w.privy('/v1/wallets/' + encodeURIComponent(wallet.id) + '/rpc', { body: {
      method: 'eth_signTransaction',
      params: { transaction: tx }
    } });
    const j = await r.json().catch(function(){ return {}; });
    signed = r.ok && j.data && j.data.signed_transaction;
    if (typeof signed !== 'string' || !/^0x[0-9a-fA-F]+$/.test(signed))
      return s.json(res, 502, { error: 'The wallet service could not sign the transfer. Nothing was sent.' });
  } catch (e) {
    return s.json(res, 502, { error: 'The wallet service did not answer. Nothing was sent.' });
  }

  try {
    const hash = await w.rpc('eth_sendRawTransaction', [signed]);
    if (usd != null && kv.ready()){ try { await kv.add(dayKey, usd, 2 * 86400); } catch (e) {} }
    s.json(res, 200, { ok: true, hash: hash, to: to, token: token, amount: w.formatUnits(sent, decimals, 6), from: wallet.address });
  } catch (e) {
    const why = e.rpc && typeof e.rpc.message === 'string' ? e.rpc.message.slice(0, 140) : '';
    s.json(res, 502, { error: 'The network did not accept the transfer' + (why ? ' (' + why + ')' : '') + '. Check your balance before trying again.' });
  }
};
