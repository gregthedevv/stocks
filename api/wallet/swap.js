// Buys or sells a Montra token from the signed-in person's Montrabot wallet.
// Two steps: a preview with a live quote, then a confirmed order. The swap goes through Montra's router on Elysium.
// Transactions are signed by Privy, the wallet provider that holds the key, then broadcast by this function.
const s = require('../_lib/session');
const w = require('../_lib/wallet');

const SLIPPAGE_BPS = 300n;   // the order is cancelled by the network if it would return over 3% less than the previewed quote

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

  // Only this site's own pages may place an order.
  let origin = '';
  try { origin = new URL(req.headers.origin || '').host; } catch (e) {}
  if (!origin || origin !== new URL(s.siteUrl(req)).host && origin !== req.headers.host) return s.json(res, 403, { error: 'This request did not come from the Montrabot site.' });

  const session = s.open(s.readCookies(req)[s.SESSION_COOKIE]);
  if (!session) return s.json(res, 401, { error: 'Sign in with X first.' });
  const externalId = w.externalIdFor(session);
  if (!externalId) return s.json(res, 400, { error: 'Unexpected account.' });

  const body = await readBody(req) || {};
  const token = typeof body.token === 'string' ? body.token.toLowerCase() : '';
  const side = body.side, max = body.amount === 'max', confirm = body.confirm === true;
  if (!w.okAddress(token) || token === w.ZERO) return s.json(res, 400, { error: 'Unknown token.' });
  if (side !== 'buy' && side !== 'sell') return s.json(res, 400, { error: 'Choose buy or sell.' });
  if (!max && (typeof body.amount !== 'string' || !/^\d+(\.\d+)?$/.test(body.amount))) return s.json(res, 400, { error: 'Enter an amount greater than zero.' });
  if (confirm && (typeof body.expect !== 'string' || !/^\d{1,78}$/.test(body.expect))) return s.json(res, 400, { error: 'Preview the order first.' });

  let wallet, pool, balance, latest, pending, gasPrice, tokDec, quoteDec, held;
  try {
    wallet = await w.findWallet(externalId);
    if (!wallet) return s.json(res, 404, { error: 'No wallet yet. Open the Wallet page first.' });
    pool = await w.poolFor(token);
    if (!pool) return s.json(res, 400, { error: 'That token has no Montra pool, so it cannot be traded here.' });
    const got = await Promise.all([
      w.rpc('eth_getBalance', [wallet.address, 'latest']),
      w.rpc('eth_getTransactionCount', [wallet.address, 'latest']),
      w.rpc('eth_getTransactionCount', [wallet.address, 'pending']),
      w.rpc('eth_gasPrice', []),
      w.tokenDecimals(token),
      pool.quoteNative ? 18 : w.tokenDecimals(pool.quote),
      side === 'sell' ? w.tokenBalance(token, wallet.address) : pool.quoteNative ? 0n : w.tokenBalance(pool.quote, wallet.address)
    ]);
    balance = BigInt(got[0]); latest = BigInt(got[1]); pending = BigInt(got[2]);
    gasPrice = BigInt(got[3]) * 12n / 10n + 1n;
    tokDec = got[4]; quoteDec = got[5]; held = got[6];
  } catch (e) {
    return s.json(res, 502, { error: 'The network did not answer. Nothing was traded. Please try again.' });
  }

  // What goes in and what comes out.
  const buying = side === 'buy';
  const inAsset = buying ? pool.quote : token, inDec = buying ? quoteDec : tokDec, outDec = buying ? tokDec : quoteDec;
  const inNative = buying && pool.quoteNative;
  const feeReserve = 600000n * gasPrice * 2n;   // HYPE kept aside for the network fee
  if (inNative) held = balance > feeReserve ? balance - feeReserve : 0n;
  const amountIn = max ? held : w.parseUnits(body.amount, inDec);
  const inSymbol = buying ? pool.quoteSymbol : 'tokens';
  if (amountIn == null || amountIn <= 0n) return s.json(res, 400, { error: max ? 'Nothing to ' + side + ': the balance is empty.' : 'Enter an amount greater than zero, with at most ' + inDec + ' decimals.' });
  if (amountIn > held) return s.json(res, 400, { error: 'Not enough ' + inSymbol + '. You can use up to ' + w.formatUnits(held, inDec, 6) + (inNative ? ' after the network fee.' : '.') });
  if (balance < feeReserve / 4n) return s.json(res, 400, { error: 'Not enough HYPE for the network fee. Add a little HYPE to this wallet first.' });

  const zeroForOne = pool.key.currency0 === inAsset;
  let out;
  try { out = await w.poolQuote(pool, zeroForOne, amountIn, wallet.address); }
  catch (e) { return s.json(res, 400, { error: 'Montra gave no quote for this order. The amount may be too large or too small for the pool.' }); }
  if (out <= 0n) return s.json(res, 400, { error: 'This order would return nothing.' });

  const summary = {
    side: side, token: token, quote: pool.quote, quoteSymbol: pool.quoteSymbol,
    amountIn: w.formatUnits(amountIn, inDec, 6), amountOut: w.formatUnits(out, outDec, 6), expect: out.toString(),
    slippagePct: Number(SLIPPAGE_BPS) / 100
  };
  if (!confirm) return s.json(res, 200, Object.assign({ ok: true, preview: true }, summary));

  // Confirmed. Hold the price the person saw: refuse if the quote has since dropped past the limit.
  const minOut = BigInt(body.expect) * (10000n - SLIPPAGE_BPS) / 10000n;
  if (out < minOut) return s.json(res, 409, Object.assign({ error: 'The price moved since the preview. Here is the new quote.', preview: true }, summary));
  if (pending > latest) return s.json(res, 200, { ok: true, waiting: true });   // an earlier transaction from this wallet is still confirming

  const base = { chain_id: w.CHAIN_ID, nonce: Number(pending), gas_price: hex(gasPrice), type: 0 };
  try {
    // Tokens must first be approved for Montra's router, for exactly the amount being traded.
    if (!inNative && await w.allowance(inAsset, wallet.address, pool.router) < amountIn){
      const data = w.approveData(pool.router, amountIn);
      const gas = BigInt(await w.rpc('eth_estimateGas', [{ from: wallet.address, to: inAsset, data: data }])) * 13n / 10n;
      const hash = await w.signAndSend(wallet.id, Object.assign({ to: inAsset, value: '0x0', data: data, gas_limit: hex(gas) }, base));
      return s.json(res, 200, { ok: true, waiting: true, approving: true, hash: hash });
    }
    const deadline = BigInt(Math.floor(Date.now() / 1000) + 300);
    const data = w.swapData(pool, zeroForOne, amountIn, minOut, wallet.address, deadline);
    const call = { from: wallet.address, to: pool.router, data: data };
    if (inNative) call.value = hex(amountIn);
    let gas;
    try { gas = BigInt(await w.rpc('eth_estimateGas', [call])) * 13n / 10n; }
    catch (e) {
      // Nothing was sent. Work out why, so the message says what actually went wrong.
      const why = e.rpc || {};
      const detail = [typeof why.message === 'string' ? why.message : '', typeof why.data === 'string' ? why.data.slice(0, 74) : ''].filter(Boolean).join(' ').slice(0, 220);
      let loose = false;
      try { await w.rpc('eth_estimateGas', [Object.assign({}, call, { data: w.swapData(pool, zeroForOne, amountIn, 1n, wallet.address, deadline) })]); loose = true; } catch (e2) {}
      return s.json(res, 400, { error: (loose
        ? 'Nothing was traded: right now this order would return over ' + Number(SLIPPAGE_BPS) / 100 + '% less than the quote. Try again, or use a smaller amount.'
        : 'Nothing was traded: the network rejected this swap before it was sent.') + (detail ? ' Network said: ' + detail : ''), detail: detail, priceOnly: loose });
    }
    if (gas > 3000000n) return s.json(res, 400, { error: 'This swap needs too much gas.' });
    if ((inNative ? amountIn : 0n) + gas * gasPrice > balance) return s.json(res, 400, { error: 'Not enough HYPE for the swap and its network fee.' });
    const hash = await w.signAndSend(wallet.id, Object.assign({ to: pool.router, value: inNative ? hex(amountIn) : '0x0', data: data, gas_limit: hex(gas) }, base));
    s.json(res, 200, Object.assign({ ok: true, hash: hash, minOut: w.formatUnits(minOut, outDec, 6) }, summary));
  } catch (e) {
    if (e.stage === 'sign') return s.json(res, 502, { error: 'The wallet service could not sign the order. Nothing was traded.' });
    if (e.stage === 'send') return s.json(res, 502, { error: 'The network did not accept the order' + (e.why ? ' (' + e.why + ')' : '') + '. Check your balance before trying again.' });
    s.json(res, 502, { error: 'The network did not answer. Check your balance before trying again.' });
  }
};
