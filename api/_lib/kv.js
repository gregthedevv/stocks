// A tiny key-value store (Upstash Redis over HTTPS), used to keep the bot's X token between runs.
// Connected from the host's Storage page, which sets KV_REST_API_URL and KV_REST_API_TOKEN (or the UPSTASH_ names).
function url(){ return (process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL || '').replace(/\/+$/, ''); }
function token(){ return process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN || ''; }
function ready(){ return /^https:\/\//.test(url()) && token().length > 0; }
async function command(parts){
  const r = await fetch(url(), { method: 'POST', headers: { Authorization: 'Bearer ' + token(), 'Content-Type': 'application/json' }, body: JSON.stringify(parts) });
  const j = await r.json().catch(function(){ return {}; });
  if (!r.ok || j.error) throw new Error('kv ' + r.status);
  return j.result == null ? null : j.result;
}
async function get(key){ const v = await command(['GET', key]); if (v == null) return null; try { return JSON.parse(v); } catch (e) { return null; } }
async function set(key, value){ await command(['SET', key, JSON.stringify(value)]); }
// Takes a short lock. Returns true when this caller got it.
async function lock(key, seconds){ return (await command(['SET', key, '1', 'EX', String(seconds), 'NX'])) === 'OK'; }
async function unlock(key){ try { await command(['DEL', key]); } catch (e) {} }

// A running total that clears itself after `seconds`.
async function total(key){ const v = await command(['GET', key]); const n = Number(v); return isFinite(n) ? n : 0; }
async function add(key, amount, seconds){ await command(['INCRBYFLOAT', key, String(amount)]); await command(['EXPIRE', key, String(seconds)]); }

// A short list, newest first, trimmed to `keep` entries.
async function push(key, value, keep){ await command(['LPUSH', key, String(value)]); await command(['LTRIM', key, '0', String(keep - 1)]); }
async function range(key, n){ const v = await command(['LRANGE', key, '0', String(n - 1)]); return Array.isArray(v) ? v : []; }

module.exports = { ready, get, set, lock, unlock, total, add, push, range };
