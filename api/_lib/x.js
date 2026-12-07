// The bot's own X account: reading its mentions and posting replies.
// Two ways to hold the account's keys, whichever the X console offers:
//   OAuth 2.0: X_BOT_ACCESS_TOKEN and X_BOT_REFRESH_TOKEN (made in the console with tweet.read, users.read, tweet.write
//              and "Include refresh token"). The access token lasts two hours; the bot renews it and keeps the
//              current pair in the key-value store, because each refresh token works once.
//   OAuth 1.0a: X_API_KEY, X_API_SECRET, X_ACCESS_TOKEN, X_ACCESS_SECRET (these do not expire).
const crypto = require('crypto');
const kv = require('./kv');
const API = 'https://api.x.com';
const STATE_KEY = 'mb:xbot', LOCK_KEY = 'mb:xbot:lock';

function oauth1Ready(){ return Boolean(process.env.X_API_KEY && process.env.X_API_SECRET && process.env.X_ACCESS_TOKEN && process.env.X_ACCESS_SECRET && /^\d{1,32}-/.test(process.env.X_ACCESS_TOKEN)); }
function oauth2Ready(){ return Boolean(process.env.X_BOT_ACCESS_TOKEN || process.env.X_BOT_REFRESH_TOKEN); }
function ready(){ return oauth1Ready() || oauth2Ready(); }
function mode(){ return oauth1Ready() ? 'oauth1' : oauth2Ready() ? (kv.ready() && process.env.X_BOT_REFRESH_TOKEN ? 'oauth2' : 'oauth2-no-refresh') : 'none'; }

const enc = function(v){ return encodeURIComponent(v).replace(/[!*'()]/g, function(c){ return '%' + c.charCodeAt(0).toString(16).toUpperCase(); }); };
const sleep = function(ms){ return new Promise(function(r){ setTimeout(r, ms); }); };
function oauth1Header(method, url, query){
  const o = {
    oauth_consumer_key: process.env.X_API_KEY, oauth_nonce: crypto.randomBytes(16).toString('hex'), oauth_signature_method: 'HMAC-SHA1',
    oauth_timestamp: String(Math.floor(Date.now() / 1000)), oauth_token: process.env.X_ACCESS_TOKEN, oauth_version: '1.0'
  };
  const all = Object.assign({}, query || {}, o);
  const base = [method, enc(url), enc(Object.keys(all).sort().map(function(k){ return enc(k) + '=' + enc(all[k]); }).join('&'))].join('&');
  o.oauth_signature = crypto.createHmac('sha1', enc(process.env.X_API_SECRET) + '&' + enc(process.env.X_ACCESS_SECRET)).update(base).digest('base64');
  return 'OAuth ' + Object.keys(o).sort().map(function(k){ return enc(k) + '="' + enc(o[k]) + '"'; }).join(', ');
}

function fail(code, detail){ const e = new Error(code); e.code = code; e.detail = detail || ''; return e; }
// Swaps a refresh token for a new access token and a new refresh token.
async function refresh(refreshToken){
  if (!process.env.X_CLIENT_ID || !process.env.X_CLIENT_SECRET) throw fail('reconnect', 'X_CLIENT_ID and X_CLIENT_SECRET are needed to renew the token.');
  const r = await fetch(API + '/2/oauth2/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', Authorization: 'Basic ' + Buffer.from(process.env.X_CLIENT_ID + ':' + process.env.X_CLIENT_SECRET).toString('base64') },
    body: new URLSearchParams({ grant_type: 'refresh_token', refresh_token: refreshToken, client_id: process.env.X_CLIENT_ID }).toString()
  });
  const j = await r.json().catch(function(){ return {}; });
  if (!r.ok || !j.access_token) throw fail('reconnect', 'X refused the refresh token (' + r.status + ' ' + String(j.error_description || j.error || '').slice(0, 120) + '). Generate a new Access Token and Refresh Token in the X console and update X_BOT_ACCESS_TOKEN and X_BOT_REFRESH_TOKEN.');
  return { access: j.access_token, refresh: j.refresh_token || refreshToken, exp: Date.now() + (Number(j.expires_in) || 7200) * 1000 };
}
// The current OAuth 2.0 access token, renewed when it is close to running out.
async function accessToken(){
  const seedRefresh = process.env.X_BOT_REFRESH_TOKEN || '', seedAccess = process.env.X_BOT_ACCESS_TOKEN || '';
  // Without the store, or without a refresh token, only the access token from the console can be used: it stops after two hours.
  if (!kv.ready() || !seedRefresh){
    if (!seedAccess) throw fail('reconnect', 'Connect storage (Upstash Redis) so the bot can renew its X token, or set X_BOT_ACCESS_TOKEN.');
    return seedAccess;
  }
  const seed = crypto.createHash('sha256').update(seedRefresh).digest('hex').slice(0, 16);
  for (let attempt = 0; attempt < 6; attempt++){
    let st = await kv.get(STATE_KEY);
    if (!st || st.seed !== seed) st = { access: seedAccess, refresh: seedRefresh, exp: 0, seed: seed };   // first run, or new tokens were put in the environment
    if (st.access && st.exp - Date.now() > 5 * 60000) return st.access;
    // Only one run may renew at a time: a refresh token works once.
    if (!(await kv.lock(LOCK_KEY, 20))){ await sleep(1500); continue; }
    try {
      const next = await refresh(st.refresh);
      next.seed = seed; next.id = st.id || null;
      await kv.set(STATE_KEY, next);
      return next.access;
    } finally { await kv.unlock(LOCK_KEY); }
  }
  throw fail('busy', 'Another run is renewing the X token. Try again in a moment.');
}

// Opens a session as the bot: works out which keys to use and which account they belong to.
let knownId = null;
async function connect(){
  if (oauth1Ready()){
    const id = /^(\d{1,32})-/.exec(process.env.X_ACCESS_TOKEN)[1];
    return { id: id, mode: 'oauth1', header: oauth1Header };
  }
  if (!oauth2Ready()) throw fail('reconnect', 'The bot\'s X keys are not set.');
  const token = await accessToken();
  const ctx = { id: knownId || (/^\d{1,32}$/.test(process.env.X_BOT_ID || '') ? process.env.X_BOT_ID : null), mode: mode(), header: function(){ return 'Bearer ' + token; } };
  if (!ctx.id){
    const me = await get(ctx, '/2/users/me', {});
    ctx.id = knownId = String((me.data || {}).id || '');
    ctx.username = String((me.data || {}).username || '');
    if (!/^\d{1,32}$/.test(ctx.id)) throw fail('reconnect', 'X did not say which account the token belongs to.');
  }
  return ctx;
}
async function get(ctx, path, query){
  const url = API + path, qs = Object.keys(query).map(function(k){ return enc(k) + '=' + enc(query[k]); }).join('&');
  const r = await fetch(url + (qs ? '?' + qs : ''), { headers: { Authorization: ctx.header('GET', url, query) } });
  const j = await r.json().catch(function(){ return {}; });
  if (!r.ok){ const e = fail('x', (j.detail || j.title || '').slice(0, 200)); e.status = r.status; throw e; }
  return j;
}

// Recent posts that mention the bot, oldest first, each with its author and any attached photo.
async function mentions(ctx, sinceIso){
  const j = await get(ctx, '/2/users/' + ctx.id + '/mentions', {
    max_results: '20', start_time: sinceIso, expansions: 'author_id,attachments.media_keys',
    'tweet.fields': 'created_at,referenced_tweets,note_tweet', 'media.fields': 'url,type', 'user.fields': 'username'
  });
  const users = {}, media = {};
  ((j.includes || {}).users || []).forEach(function(u){ users[u.id] = u; });
  ((j.includes || {}).media || []).forEach(function(m){ media[m.media_key] = m; });
  return (j.data || []).map(function(t){
    const keys = (t.attachments || {}).media_keys || [];
    const photo = keys.map(function(k){ return media[k]; }).filter(function(m){ return m && m.type === 'photo' && /^https:\/\/pbs\.twimg\.com\//.test(m.url || ''); })[0];
    return {
      id: t.id, authorId: t.author_id, username: (users[t.author_id] || {}).username || '',
      text: (t.note_tweet && t.note_tweet.text) || t.text || '', hasMedia: keys.length > 0, photo: photo ? photo.url : null,
      repost: (t.referenced_tweets || []).some(function(r){ return r.type === 'retweeted'; })
    };
  }).filter(function(t){ return /^\d{1,32}$/.test(t.id) && /^\d{1,32}$/.test(t.authorId || ''); }).reverse();
}
// IDs of the posts the bot has already replied to recently.
async function repliedTo(ctx, sinceIso){
  const j = await get(ctx, '/2/users/' + ctx.id + '/tweets', { max_results: '50', start_time: sinceIso, 'tweet.fields': 'referenced_tweets' });
  const done = {};
  (j.data || []).forEach(function(t){ (t.referenced_tweets || []).forEach(function(r){ if (r.type === 'replied_to') done[r.id] = true; }); });
  return done;
}
async function reply(ctx, toId, text){
  const url = API + '/2/tweets';
  const r = await fetch(url, { method: 'POST', headers: { Authorization: ctx.header('POST', url), 'Content-Type': 'application/json' },
    body: JSON.stringify({ text: text.slice(0, 400), reply: { in_reply_to_tweet_id: toId } }) });   // X counts a link as 23 characters, so the longest launch reply still fits its 280 limit
  const j = await r.json().catch(function(){ return {}; });
  if (!r.ok){ const e = fail('x', (j.detail || j.title || '').slice(0, 200)); e.status = r.status; throw e; }
  return (j.data || {}).id || null;
}

module.exports = { ready, mode, connect, mentions, repliedTo, reply };
