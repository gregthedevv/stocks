// Shows whether the bot has what it needs, without revealing any secret. Open with the bot key:  /api/bot/check?key=BOT_KEY
const crypto = require('crypto');
const s = require('../_lib/session');
const w = require('../_lib/wallet');
const x = require('../_lib/x');

module.exports = async function handler(req, res){
  let q;
  try { q = new URL(req.url, 'http://x').searchParams; } catch (e) { return s.json(res, 400, { error: 'Bad request.' }); }
  const key = String(q.get('key') || ''), want = String(process.env.BOT_KEY || '');
  if (want.length < 16) return s.json(res, 503, { error: 'BOT_KEY is not set (at least 16 characters).' });
  if (key.length !== want.length || !crypto.timingSafeEqual(Buffer.from(key), Buffer.from(want))) return s.json(res, 401, { error: 'Wrong key.' });
  const out = {
    bot_key_set: true,
    x_api_key_set: Boolean(process.env.X_API_KEY), x_api_secret_set: Boolean(process.env.X_API_SECRET),
    x_access_token_set: Boolean(process.env.X_ACCESS_TOKEN), x_access_secret_set: Boolean(process.env.X_ACCESS_SECRET),
    bot_account_id: x.botId(), wallets_connected: w.privyReady(),
    builder_code: process.env.MONTRA_BUILDER_CODE || null
  };
  // One read from X proves the keys work.
  if (x.ready() && x.botId()){
    try { const list = await x.mentions(new Date(Date.now() - 20 * 60000).toISOString().replace(/\.\d+Z$/, 'Z')); out.x_read_ok = true; out.mentions_last_20_min = list.length; }
    catch (e) { out.x_read_ok = false; out.x_error = (e.status || '') + ' ' + (e.detail || ''); }
  }
  s.json(res, 200, out);
};
