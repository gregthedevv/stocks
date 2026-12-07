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
  const kv = require('../_lib/kv'), lim = require('../_lib/limits');
  const out = {
    bot_key_set: true, x_keys: x.mode(), storage_connected: kv.ready(),
    x_bot_access_token_set: Boolean(process.env.X_BOT_ACCESS_TOKEN), x_bot_refresh_token_set: Boolean(process.env.X_BOT_REFRESH_TOKEN),
    x_client_id_set: Boolean(process.env.X_CLIENT_ID), x_client_secret_set: Boolean(process.env.X_CLIENT_SECRET),
    wallets_connected: w.privyReady(), builder_code: process.env.MONTRA_BUILDER_CODE || null,
    launches_per_account_per_day: lim.LAUNCHES_PER_DAY, fix_replies_per_account_per_day: lim.REPLIES_PER_DAY, bot_launches_per_day: lim.BOT_LAUNCHES_PER_DAY, launches_by_bot_today: await lim.count('launch', 'bot')
  };
  if (out.x_keys === 'oauth2-no-refresh') out.warning = 'The bot can only use the access token from the X console, which stops working two hours after it was made. Connect storage (Upstash Redis) and set X_BOT_REFRESH_TOKEN so it can renew the token.';
  // One read from X proves the keys work.
  if (x.ready()){
    try {
      const bot = await x.connect();
      out.bot_account_id = bot.id; if (bot.username) out.bot_account = '@' + bot.username;
      const list = await x.mentions(bot, new Date(Date.now() - 20 * 60000).toISOString().replace(/\.\d+Z$/, 'Z'));
      out.x_read_ok = true; out.mentions_last_20_min = list.length;
    } catch (e) { out.x_read_ok = false; out.x_error = ((e.status || '') + ' ' + (e.detail || e.message || '')).trim(); }
  }
  s.json(res, 200, out);
};
