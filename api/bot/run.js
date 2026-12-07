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

const WINDOW_MIN = 20;           // how far back to look for mentions
const MAX_REPLIES = 4;           // per pass
const MAX_LAUNCH_FEE = 5n * 10n ** 16n;   // 0.05 HYPE: above this the bot does not launch on someone's behalf
const hex = function(n){ return '0x' + BigInt(n).toString(16); };
const sleep = function(ms){ return new Promise(function(r){ setTimeout(r, ms); }); };
const sameKey = function(a, b){ const A = Buffer.from(String(a)), B = Buffer.from(String(b)); return A.length === B.length && crypto.timingSafeEqual(A, B); };

// The reply for a finished launch. It carries the token's Montra link, which X bills at its higher rate for posts with a link.
// Replies about something to fix stay free of links.
function liveText(cmd, token, pairSymbol, username){
  return '$' + cmd.ticker + ' is live on Elysium\n\nName: ' + cmd.name + '\nTicker: $' + cmd.ticker + '\nPair: ' + pairSymbol + '\nCA: ' + token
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

  const factory = await L.factoryAddress(), salt = L.saltFor(m.id);
  const token = await L.predictToken(factory, wallet.address, salt, row.configId);
  if (!w.okAddress(token) || token === w.ZERO) throw new Error('predict');
  // Already launched from this post (an earlier pass got as far as the launch but not the reply).
  if (await w.rpc('eth_getCode', [token, 'latest']) !== '0x') return { say: liveText(cmd, token, row.pairSymbol, m.username), token: token };
  // Only one launch per pass, and none while this wallet has a transaction still confirming.
  if (state.launched) return { later: true };
  const counts = await Promise.all([w.rpc('eth_getTransactionCount', [wallet.address, 'latest']), w.rpc('eth_getTransactionCount', [wallet.address, 'pending'])]);
  if (BigInt(counts[1]) > BigInt(counts[0])) return { later: true };

  const source = 'https://x.com/' + (m.username || 'i') + '/status/' + m.id;
  if (dry) return { say: '(dry run) would launch $' + cmd.ticker + ' at ' + token, token: token };
  const uris = await L.uploadMetadata(cmd, m.photo, source);
  if (uris.error) return { say: uris.error };

  const data = L.launchData(cmd, uris, source, row.configId, salt, process.env.MONTRA_BUILDER_CODE || '');
  const call = { from: wallet.address, to: factory, data: data, value: hex(row.launchFee) };
  const got = await Promise.all([w.rpc('eth_getBalance', [wallet.address, 'latest']), w.rpc('eth_gasPrice', [])]);
  const balance = BigInt(got[0]), gasPrice = BigInt(got[1]) * 12n / 10n + 1n;
  let gas;
  try { gas = BigInt(await w.rpc('eth_estimateGas', [call])) * 13n / 10n; }
  catch (e) {
    const why = e.rpc && typeof e.rpc.message === 'string' ? e.rpc.message : '';
    if (/insufficient funds|exceeds allowance|balance/i.test(why) || balance < 1500000n * gasPrice)
      return { say: 'Your Montrabot wallet needs a little HYPE for gas (about ' + w.formatWei(2000000n * gasPrice + row.launchFee) + ' HYPE).\n\nDeposit to ' + wallet.address + ' on Elysium, then tag me again.' };
    state.notes.push('estimate failed for ' + m.id + ': ' + why.slice(0, 160));
    return { say: 'Montra did not accept this launch, so nothing was sent. Check the name, ticker and image, then tag me again.' };
  }
  if (gas > 6000000n) return { say: 'This launch needs more gas than I allow. Nothing was sent.' };
  if (balance < row.launchFee + gas * gasPrice)
    return { say: 'Your Montrabot wallet needs a little HYPE for gas (about ' + w.formatWei(row.launchFee + gas * gasPrice) + ' HYPE).\n\nDeposit to ' + wallet.address + ' on Elysium, then tag me again.' };

  state.launched = true;
  let hash;
  try {
    hash = await w.signAndSend(wallet.id, { to: factory, value: hex(row.launchFee), data: data, chain_id: w.CHAIN_ID, nonce: Number(BigInt(counts[1])), gas_limit: hex(gas), gas_price: hex(gasPrice), type: 0 });
  } catch (e) {
    state.notes.push('send failed for ' + m.id + ': ' + (e.stage || '') + ' ' + (e.why || ''));
    return { say: 'I could not send the launch. Nothing was spent. Tag me again in a minute.' };
  }
  // Wait for the network to confirm, then answer with the token's address.
  for (let i = 0; i < 20; i++){
    await sleep(1500);
    let rc = null;
    try { rc = await w.rpcAny('eth_getTransactionReceipt', [hash]); } catch (e) {}
    if (rc && rc.status === '0x1') return { say: liveText(cmd, token, row.pairSymbol, m.username), token: token, hash: hash };
    if (rc && rc.status === '0x0') return { say: 'The launch was sent but failed on the network. Only the gas was spent. Tag me again to retry.', hash: hash };
  }
  return { later: true, hash: hash };   // not confirmed yet: the next pass finds the token and replies
}

module.exports = async function handler(req, res){
  let q;
  try { q = new URL(req.url, 'http://x').searchParams; } catch (e) { return s.json(res, 400, { error: 'Bad request.' }); }
  const key = q.get('key') || req.headers['x-bot-key'] || '';
  if (!process.env.BOT_KEY || process.env.BOT_KEY.length < 16) return s.json(res, 503, { error: 'BOT_KEY is not set (at least 16 characters).' });
  if (!sameKey(key, process.env.BOT_KEY)) return s.json(res, 401, { error: 'Wrong key.' });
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
    try { await x.reply(bot, m.id, act.say); out.replied++; }
    catch (e) { state.notes.push('reply failed for ' + m.id + ': ' + (e.status || '') + ' ' + (e.detail || '')); }
  }
  out.notes = state.notes;
  s.json(res, 200, out);
};
