// Launches a token on Montra from the signed-in person's Montrabot wallet, without a post on X.
// Two steps: a preview that checks the settings, then a confirmed launch that carries the image.
const s = require('../_lib/session');
const w = require('../_lib/wallet');
const L = require('../_lib/launch');
const lim = require('../_lib/limits');

const MAX_LAUNCH_FEE = 5n * 10n ** 16n;   // 0.05 HYPE
function readBody(req){
  if (req.body && typeof req.body === 'object') return Promise.resolve(req.body);
  if (typeof req.body === 'string'){ try { return Promise.resolve(JSON.parse(req.body)); } catch (e) { return Promise.resolve(null); } }
  return new Promise(function(done){
    let text = '';
    req.on('data', function(c){ text += c; if (text.length > 4 * 1024 * 1024) req.destroy(); });
    req.on('end', function(){ try { done(JSON.parse(text)); } catch (e) { done(null); } });
    req.on('error', function(){ done(null); });
  });
}

module.exports = async function handler(req, res){
  if (req.method !== 'POST'){ res.setHeader('Allow', 'POST'); return s.json(res, 405, { error: 'Use POST.' }); }
  if (!s.configured() || !w.privyReady()) return s.json(res, 503, { error: 'Wallets are not connected yet.' });
  let origin = '';
  try { origin = new URL(req.headers.origin || '').host; } catch (e) {}
  if (!origin || origin !== new URL(s.siteUrl(req)).host && origin !== req.headers.host) return s.json(res, 403, { error: 'This request did not come from the Montrabot site.' });
  const session = s.open(s.readCookies(req)[s.SESSION_COOKIE]);
  if (!session) return s.json(res, 401, { error: 'Sign in with X first.' });
  const externalId = w.externalIdFor(session);
  if (!externalId) return s.json(res, 400, { error: 'Unexpected account.' });

  const body = await readBody(req) || {};
  const cmd = L.parseCommand('launch ' + String(body.text || '').replace(/^\s*launch\b/i, '').slice(0, 600));
  if (!cmd) return s.json(res, 400, { error: 'I need a name and a ticker.' });
  if (cmd.error) return s.json(res, 400, { error: cmd.error.split('\n')[0] });
  if (typeof body.nonce !== 'string' || !/^[a-f0-9]{16,64}$/.test(body.nonce)) return s.json(res, 400, { error: 'Start the launch again.' });

  try {
    const wallet = await w.findWallet(externalId);
    if (!wallet) return s.json(res, 404, { error: 'No wallet yet. Open the Wallet page first.' });
    const row = await L.findRow(cmd);
    if (row.error) return s.json(res, 400, { error: row.error });
    if (row.launchFee > MAX_LAUNCH_FEE) return s.json(res, 400, { error: 'Montra\'s launch fee is ' + w.formatWei(row.launchFee) + ' HYPE right now, which is more than Montrabot launches with.' });
    // The launch's address comes from this attempt's ID, so sending the same attempt twice cannot make two tokens.
    const salt = L.saltFor('term:' + session.id + ':' + body.nonce);
    const prep = await L.prepare(wallet, row, salt);
    const summary = { name: cmd.name, ticker: cmd.ticker, pair: row.pairSymbol, feePct: cmd.feePct, snipe: cmd.snipe, token: prep.token, launchFee: w.formatWei(row.launchFee) };
    if (prep.exists) return s.json(res, 200, Object.assign({ ok: true, status: 'live' }, summary));
    if (await lim.count('launch', session.id) >= lim.LAUNCHES_PER_DAY)
      return s.json(res, 429, { error: 'You have reached today\'s limit of ' + lim.LAUNCHES_PER_DAY + ' launches per account. Try again after 00:00 UTC.' });
    if (body.confirm !== true) return s.json(res, 200, Object.assign({ ok: true, preview: true }, summary));

    if (prep.busy) return s.json(res, 409, { error: 'An earlier transaction from your wallet is still confirming. Try again in a moment.' });
    const img = body.image || {};
    if (typeof img.data !== 'string' || typeof img.type !== 'string' || !/^[A-Za-z0-9+/=]+$/.test(img.data)) return s.json(res, 400, { error: 'Choose an image for the token logo.' });
    const sent = await L.sendLaunch(wallet, cmd, row, prep, salt, { bytes: Buffer.from(img.data, 'base64'), type: img.type },
      'https://x.com/' + String(session.username || '').replace(/[^A-Za-z0-9_]/g, ''), process.env.MONTRA_BUILDER_CODE || '');
    if (sent.error) return s.json(res, 400, { error: sent.error });
    if (sent.needGas != null) return s.json(res, 400, { error: 'Your wallet needs about ' + w.formatWei(sent.needGas) + ' HYPE for gas. Nothing was sent.' });
    if (sent.rejected != null) return s.json(res, 400, { error: 'Montra did not accept this launch, so nothing was sent.' + (sent.rejected ? ' Network said: ' + sent.rejected : '') });
    if (sent.tooMuchGas) return s.json(res, 400, { error: 'This launch needs more gas than Montrabot allows. Nothing was sent.' });
    if (sent.sendFailed) return s.json(res, 502, { error: 'The launch could not be sent. Nothing was spent. Try again in a minute.' });
    await lim.note('launch', session.id);
    if (sent.status !== 'failed') await lim.recordLaunch(prep.token);
    if (sent.status === 'failed') return s.json(res, 200, Object.assign({ ok: false, status: 'failed', hash: sent.hash, error: 'The launch was sent but failed on the network. Only the gas was spent.' }, summary));
    s.json(res, 200, Object.assign({ ok: true, status: sent.status, hash: sent.hash }, summary));
  } catch (e) {
    s.json(res, 502, { error: 'The network or Montra did not answer. Check your wallet before trying again.' });
  }
};
