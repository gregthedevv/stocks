// Daily limits on launches, counted per X account in the key-value store. A day is a UTC day.
// Without the store there is nothing to count with, so the limits are off.
const kv = require('./kv');

const num = function(name, fallback){ const n = Number(process.env[name]); return n > 0 ? Math.floor(n) : fallback; };
const LAUNCHES_PER_DAY = num('LAUNCH_LIMIT_PER_DAY', 2);        // launches one account may make in a day, from X or the Terminal
const REPLIES_PER_DAY = num('REPLY_LIMIT_PER_DAY', 5);          // "fix this" replies the bot sends one account in a day, then it stays quiet
const BOT_LAUNCHES_PER_DAY = num('BOT_LAUNCH_CAP_PER_DAY', 200); // launches through the X bot in a day, all accounts together

const day = function(){ return new Date().toISOString().slice(0, 10); };
const key = function(kind, id){ return 'mb:' + kind + ':' + id + ':' + day(); };
async function count(kind, id){ if (!kv.ready()) return 0; try { return await kv.total(key(kind, id)); } catch (e) { return 0; } }
async function note(kind, id){ if (!kv.ready()) return; try { await kv.add(key(kind, id), 1, 2 * 86400); } catch (e) {} }

// Tokens launched through Montrabot, newest first, for the Launches list on the home page.
const LAUNCHES_KEY = 'mb:launches';
async function recordLaunch(token){ if (!kv.ready() || !/^0x[0-9a-fA-F]{40}$/.test(token || '')) return; try { await kv.push(LAUNCHES_KEY, token.toLowerCase(), 500); } catch (e) {} }
async function launches(){ if (!kv.ready()) return []; try { return await kv.range(LAUNCHES_KEY, 500); } catch (e) { return []; } }

module.exports = { LAUNCHES_PER_DAY, REPLIES_PER_DAY, BOT_LAUNCHES_PER_DAY, count, note, recordLaunch, launches };
