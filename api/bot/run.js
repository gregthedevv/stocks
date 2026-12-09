// One pass of the Montrabot X bot: read new mentions of @Montra_Bot, launch the tokens they ask for, and reply.
// Something has to call this address about once a minute (a scheduler), with the secret key:  /api/bot/run?key=BOT_KEY
// Each launch is sent from the Montrabot wallet of the person who posted, so they are the token's creator and pay its gas.
// Needs in the host's environment: BOT_KEY, the bot's X keys (see _lib/x.js), PRIVY_APP_ID, PRIVY_APP_SECRET, and storage for the X token.
// Optional: MONTRA_BUILDER_CODE (Montra builder programme code).
const crypto = require('crypto');
const s = require('../_lib/session');
const w = require('../_lib/wallet');
const x = require('../_lib/x');
const L = require('../_lib/launch');
const lim = require('../_lib/limits');

const WINDOW_MIN = 20;           // how far back to look for mentions
const MAX_REPLIES = 4;           // per pass
const MAX_LAUNCH_FEE = 5n * 10n ** 16n;   // 0.05 HYPE: above this the bot does not launch on someone's behalf
const sameKey = function(a, b){ const A = Buffer.from(String(a)), B = Buffer.from(String(b)); return A.length === B.length && crypto.timingSafeEqual(A, B); };

// The reply for a finished launch. It carries the token's Montra link, which X bills at its higher rate for posts with a link.
// Replies about something to fix stay free of links.
function liveText(cmd, token, pairSymbol, username){
  // X allows one cashtag per post: only the first line carries the $.
  return '$' + cmd.ticker + ' is live on Elysium\n\nName: ' + String(cmd.name).replace(/\$/g, '') + '\nTicker: ' + cmd.ticker + '\nPair: ' + pairSymbol + '\nCA: ' + token
    + '\n\nTrade on Montra: https://montramarkets.xyz/token/' + token.toLowerCase()
    + '\nLaunched by ' + (/^[A-Za-z0-9_]{1,15}$/.test(username || '') ? '@' + username : 'the poster') + ' via Montrabot';
}

// Works out what to do with one mention. Returns { say } to reply, or null to leave the post alone.
async function handle(m, dry, state){
  const cmd = L.parseCommand(m.text);
  if (!cmd) return null;
  if (cmd.error) return { say: cmd.error };
  if (!m.photo) return { say: m.hasMedia ? 'Attach a still image (PNG or JPG) for the token logo, not a video or GIF, then tag me again.' : 'Attach an image for the token logo, then tag me again.' };

  const wallet = await w.findWallet('x_' + m.authorId);
  if (!wallet) return { say: 'You do not have a Montrabot wallet yet. Sign in with X on the Montrabot site (link in my bio), add a little HYPE for gas, then tag me again.' };

  const row = await L.findRow(cmd);
  if (row.error) return { say: row.error };
  if (row.launchFee > MAX_LAUNCH_FEE) return { say: 'Montra\'s launch fee is ' + w.formatWei(row.launchFee) + ' HYPE right now, which is more than I launch with. Try again later.' };

  const salt = L.saltFor(m.id), prep = await L.prepare(wallet, row, salt), token = prep.token;
  // Already launched from this post (an earlier pass got as far as the launch but not the reply).
  if (prep.exists) return { say: liveText(cmd, token, row.pairSymbol, m.username), token: token };
  // Daily limits: per account, and for the bot as a whole.
  if (await lim.count('launch', m.authorId) >= lim.LAUNCHES_PER_DAY)
    return { say: 'You have reached today\'s limit of ' + lim.LAUNCHES_PER_DAY + ' launches per account. Try again after 00:00 UTC.' };
  if (await lim.count('launch', 'bot') >= lim.BOT_LAUNCHES_PER_DAY)
    return { say: 'Montrabot has reached today\'s launch capacity. Try again after 00:00 UTC.' };
  // Only one launch per pass, and none while this wallet has a transaction still confirming.
  if (state.launched || prep.busy) return { later: true };

  const source = 'https://x.com/' + (m.username || 'i') + '/status/' + m.id;
  if (dry) return { say: '(dry run) would launch $' + cmd.ticker + ' at ' + token, token: token };
  const sent = await L.sendLaunch(wallet, cmd, row, prep, salt, { url: m.photo }, source, process.env.MONTRA_BUILDER_CODE || '');
  if (sent.error) return { say: sent.error };
  if (sent.needGas != null) return { say: 'Your Montrabot wallet needs a little HYPE for gas (about ' + w.formatWei(sent.needGas) + ' HYPE).\n\nDeposit to ' + wallet.address + ' on Elysium, then tag me again.' };
  if (sent.rejected != null){
    state.notes.push('estimate failed for ' + m.id + ': ' + sent.rejected);
    return { say: 'Montra did not accept this launch, so nothing was sent. Check the name, ticker and image, then tag me again.' };
  }
  if (sent.tooMuchGas) return { say: 'This launch needs more gas than I allow. Nothing was sent.' };
  state.launched = true;
  if (sent.sendFailed){
    state.notes.push('send failed for ' + m.id + ': ' + sent.why);
    return { say: 'I could not send the launch. Nothing was spent. Tag me again in a minute.' };
  }
  await lim.note('launch', m.authorId); await lim.note('launch', 'bot');
  if (sent.status !== 'failed') await lim.recordLaunch(token);
  if (sent.status === 'live') return { say: liveText(cmd, token, row.pairSymbol, m.username), token: token, hash: sent.hash };
  if (sent.status === 'failed') return { say: 'The launch was sent but failed on the network. Only the gas was spent. Tag me again to retry.', hash: sent.hash };
  return { later: true, hash: sent.hash };   // not confirmed yet: the next pass finds the token and replies
}

module.exports = async function handler(req, res){
  let q;
  try { q = new URL(req.url, 'http://x').searchParams; } catch (e) { return s.json(res, 400, { error: 'Bad request.' }); }
  const key = q.get('key') || req.headers['x-bot-key'] || '';
  if (!process.env.BOT_KEY || process.env.BOT_KEY.length < 16) return s.json(res, 503, { error: 'BOT_KEY is not set (at least 16 characters).' });
  if (!sameKey(key, process.env.BOT_KEY)) return s.json(res, 401, { error: 'Wrong key.' });
  // The launch bot is switched off. Set BOT_ON=1 in the environment to run it again.
  if (process.env.BOT_ON !== '1') return s.json(res, 200, { ok: true, off: true, note: 'The launch bot is switched off. Nothing was read or posted.' });
  if (!x.ready()) return s.json(res, 503, { error: 'The bot\'s X keys are not set.' });
  if (!w.privyReady()) return s.json(res, 503, { error: 'Wallets are not connected.' });

  const dry = q.get('dry') === '1';
  const since = new Date(Date.now() - WINDOW_MIN * 60000).toISOString().replace(/\.\d+Z$/, 'Z');
  const state = { launched: false, notes: [] }, out = { ok: true, dry: dry, seen: 0, replied: 0, launched: [], waiting: 0 };
  let list, done, bot;
  try {
    bot = await x.connect();
    const got = await Promise.all([x.mentions(bot, since), x.repliedTo(bot, since)]);
    list = got[0]; done = got[1];
  } catch (e) {
    if (e.code === 'reconnect' || e.code === 'busy') return s.json(res, 503, { error: e.detail });
    return s.json(res, 502, { error: 'X did not answer: ' + (e.status || '') + ' ' + (e.detail || '') });
  }
  out.seen = list.length;
  for (const m of list){
    if (out.replied >= MAX_REPLIES) break;
    if (done[m.id] || m.repost || m.authorId === bot.id) continue;
    let act;
    try { act = await handle(m, dry, state); }
    catch (e) { state.notes.push('error on ' + m.id + ': ' + String(e && e.message).slice(0, 120)); continue; }   // a passing fault: try again next pass
    if (!act) continue;
    if (act.later){ out.waiting++; if (act.hash) out.launched.push({ post: m.id, hash: act.hash, pending: true }); continue; }
    if (act.token && act.hash) out.launched.push({ post: m.id, token: act.token, hash: act.hash });
    if (dry){ state.notes.push(m.id + ' -> ' + act.say.split('\n')[0]); continue; }
    // Replies about something to fix are capped per account, so one account cannot run up the bot's X bill.
    const fixIt = !act.token;
    if (fixIt && await lim.count('reply', m.authorId) >= lim.REPLIES_PER_DAY){ out.quiet = (out.quiet || 0) + 1; continue; }
    try { await x.reply(bot, m.id, act.say); out.replied++; if (fixIt) await lim.note('reply', m.authorId); }
    catch (e) { state.notes.push('reply failed for ' + m.id + ': ' + (e.status || '') + ' ' + (e.detail || '')); }
  }
  out.notes = state.notes;
  s.json(res, 200, out);
};
