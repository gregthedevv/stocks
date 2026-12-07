// The bot's own X account: reading its mentions and posting replies.
// Uses OAuth 1.0a keys for the app and the @Montra_Bot account, kept in the host's environment:
// X_API_KEY, X_API_SECRET, X_ACCESS_TOKEN, X_ACCESS_SECRET.
const crypto = require('crypto');
const API = 'https://api.x.com';

function ready(){ return Boolean(process.env.X_API_KEY && process.env.X_API_SECRET && process.env.X_ACCESS_TOKEN && process.env.X_ACCESS_SECRET); }
// An access token starts with the numeric ID of the account it belongs to.
function botId(){ const m = /^(\d{1,32})-/.exec(process.env.X_ACCESS_TOKEN || ''); return m ? m[1] : null; }

const enc = function(v){ return encodeURIComponent(v).replace(/[!*'()]/g, function(c){ return '%' + c.charCodeAt(0).toString(16).toUpperCase(); }); };
function authHeader(method, url, query){
  const o = {
    oauth_consumer_key: process.env.X_API_KEY, oauth_nonce: crypto.randomBytes(16).toString('hex'), oauth_signature_method: 'HMAC-SHA1',
    oauth_timestamp: String(Math.floor(Date.now() / 1000)), oauth_token: process.env.X_ACCESS_TOKEN, oauth_version: '1.0'
  };
  const all = Object.assign({}, query || {}, o);
  const base = [method, enc(url), enc(Object.keys(all).sort().map(function(k){ return enc(k) + '=' + enc(all[k]); }).join('&'))].join('&');
  o.oauth_signature = crypto.createHmac('sha1', enc(process.env.X_API_SECRET) + '&' + enc(process.env.X_ACCESS_SECRET)).update(base).digest('base64');
  return 'OAuth ' + Object.keys(o).sort().map(function(k){ return enc(k) + '="' + enc(o[k]) + '"'; }).join(', ');
}
async function get(path, query){
  const url = API + path, qs = Object.keys(query).map(function(k){ return enc(k) + '=' + enc(query[k]); }).join('&');
  const r = await fetch(url + '?' + qs, { headers: { Authorization: authHeader('GET', url, query) } });
  const j = await r.json().catch(function(){ return {}; });
  if (!r.ok){ const e = new Error('x ' + r.status); e.status = r.status; e.detail = (j.detail || j.title || '').slice(0, 200); throw e; }
  return j;
}

// Recent posts that mention the bot, oldest first, each with its author and any attached photo.
async function mentions(sinceIso){
  const j = await get('/2/users/' + botId() + '/mentions', {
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
async function repliedTo(sinceIso){
  const j = await get('/2/users/' + botId() + '/tweets', { max_results: '50', start_time: sinceIso, 'tweet.fields': 'referenced_tweets' });
  const done = {};
  (j.data || []).forEach(function(t){ (t.referenced_tweets || []).forEach(function(r){ if (r.type === 'replied_to') done[r.id] = true; }); });
  return done;
}
async function reply(toId, text){
  const url = API + '/2/tweets';
  const r = await fetch(url, { method: 'POST', headers: { Authorization: authHeader('POST', url), 'Content-Type': 'application/json' },
    body: JSON.stringify({ text: text.slice(0, 275), reply: { in_reply_to_tweet_id: toId } }) });
  const j = await r.json().catch(function(){ return {}; });
  if (!r.ok){ const e = new Error('x ' + r.status); e.status = r.status; e.detail = (j.detail || j.title || '').slice(0, 200); throw e; }
  return (j.data || {}).id || null;
}

module.exports = { ready, botId, mentions, repliedTo, reply };
