// Sends HYPE from the signed-in person's Montrabot wallet to another address on Elysium.
// The transaction is signed by Privy, the wallet provider that holds the key, then broadcast to Elysium by this function.
const s = require('../_lib/session');
const w = require('../_lib/wallet');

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
  if (!w.okAddress(to)) return s.json(res, 400, { error: 'Enter a valid address: 0x followed by 40 characters.' });
  if (/^0x0{40}$/.test(to)) return s.json(res, 400, { error: 'That is the zero address. Funds sent there are lost.' });
  let value = max ? null : w.parseHype(body && body.amount);
  if (!max && value == null) return s.json(res, 400, { error: 'Enter an amount of HYPE greater than zero.' });

  let wallet, balance, nonce, gasPrice, gasLimit;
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
    try { gasLimit = BigInt(await w.rpc('eth_estimateGas', [{ from: wallet.address, to: to, value: '0x1' }])) * 12n / 10n; }
    catch (e) { gasLimit = 21000n; }
    if (gasLimit < 21000n) gasLimit = 21000n;
    if (gasLimit > 500000n) return s.json(res, 400, { error: 'That address needs too much gas to receive HYPE.' });
  } catch (e) {
    return s.json(res, 502, { error: 'The network did not answer. Nothing was sent. Please try again.' });
  }

  // Keep twice the estimated fee aside, so the send cannot fail for lack of gas.
  const reserve = gasLimit * gasPrice * 2n;
  if (max) value = balance - reserve;
  if (value == null || value <= 0n || value + reserve > balance)
    return s.json(res, 400, { error: 'Not enough HYPE. You can send up to ' + (balance > reserve ? w.formatWei(balance - reserve) : '0') + ' HYPE after the network fee.' });

  let signed;
  try {
    const r = await w.privy('/v1/wallets/' + encodeURIComponent(wallet.id) + '/rpc', { body: {
      method: 'eth_signTransaction',
      params: { transaction: { to: to, value: hex(value), chain_id: w.CHAIN_ID, nonce: Number(nonce), gas_limit: hex(gasLimit), gas_price: hex(gasPrice), type: 0 } }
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
    s.json(res, 200, { ok: true, hash: hash, to: to, amount: w.formatWei(value), from: wallet.address });
  } catch (e) {
    const why = e.rpc && typeof e.rpc.message === 'string' ? e.rpc.message.slice(0, 140) : '';
    s.json(res, 502, { error: 'The network did not accept the transfer' + (why ? ' (' + why + ')' : '') + '. Check your balance before trying again.' });
  }
};
