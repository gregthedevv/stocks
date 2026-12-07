// Recent activity of the signed-in person's Montrabot wallet, read from the Elysium block explorer.
const s = require('../_lib/session');
const w = require('../_lib/wallet');

const EXPLORER_API = 'https://elysium.kinetiq.xyz/api';
const KIND = { '0x9bfaf204': 'Swap', '0x579ba2d5': 'Launch', '0xa9059cbb': 'Send', '0x095ea7b3': 'Approve' };
async function list(action, address){
  const r = await fetch(EXPLORER_API + '?module=account&action=' + action + '&address=' + address + '&page=1&offset=40&sort=desc');
  if (!r.ok) throw new Error('explorer ' + r.status);
  const j = await r.json();
  return Array.isArray(j.result) ? j.result : [];
}
const amount = function(value, decimals){ try { return w.formatUnits(value, decimals, 6); } catch (e) { return null; } };

module.exports = async function handler(req, res){
  if (!s.configured() || !w.privyReady()) return s.json(res, 503, { error: 'Wallets are not connected yet.' });
  const session = s.open(s.readCookies(req)[s.SESSION_COOKIE]);
  if (!session) return s.json(res, 401, { error: 'Sign in with X first.' });
  const externalId = w.externalIdFor(session);
  if (!externalId) return s.json(res, 400, { error: 'Unexpected account.' });
  try {
    const wallet = await w.findWallet(externalId);
    if (!wallet) return s.json(res, 200, { items: [] });
    const me = wallet.address.toLowerCase();
    // Ordinary transactions, token movements, and HYPE paid in by contracts (the proceeds of a sale, for one).
    const got = await Promise.all([list('txlist', me), list('tokentx', me), list('txlistinternal', me).catch(function(){ return []; })]);
    const byHash = {}, order = [];
    const entry = function(hash, time){
      if (!/^0x[0-9a-fA-F]{64}$/.test(hash || '')) return null;
      if (!byHash[hash]){ byHash[hash] = { hash: hash, time: Number(time) || 0, kind: null, failed: false, moves: [] }; order.push(byHash[hash]); }
      return byHash[hash];
    };
    got[0].forEach(function(t){
      const e = entry(t.hash, t.timeStamp); if (!e) return;
      const from = String(t.from || '').toLowerCase(), to = String(t.to || '').toLowerCase(), sel = String(t.input || '0x').slice(0, 10);
      e.failed = t.isError === '1' || t.txreceipt_status === '0';
      e.kind = from !== me ? 'Receive' : KIND[sel] || (sel === '0x' ? 'Send' : 'Contract call');
      const v = amount(t.value || '0', 18);
      if (v && v !== '0' && !e.failed) e.moves.push({ symbol: 'HYPE', amount: v, dir: from === me ? 'out' : 'in' });
    });
    got[1].forEach(function(t){
      const e = entry(t.hash, t.timeStamp); if (!e) return;
      const from = String(t.from || '').toLowerCase(), dec = Number(t.tokenDecimal);
      const v = amount(t.value || '0', dec >= 0 && dec <= 36 ? dec : 18);
      if (!e.kind) e.kind = from === me ? 'Send' : 'Receive';
      if (v && v !== '0') e.moves.push({ symbol: String(t.tokenSymbol || '?').replace(/[^\x20-\x7e]/g, '').slice(0, 16), amount: v, dir: from === me ? 'out' : 'in' });
    });
    got[2].forEach(function(t){
      if (String(t.to || '').toLowerCase() !== me || t.isError === '1') return;
      const e = entry(t.transactionHash || t.hash, t.timeStamp); if (!e) return;
      const v = amount(t.value || '0', 18);
      if (!e.kind) e.kind = 'Receive';
      if (v && v !== '0') e.moves.push({ symbol: 'HYPE', amount: v, dir: 'in' });
    });
    order.forEach(function(e){
      if (e.kind !== 'Swap') return;
      const out = e.moves.filter(function(m){ return m.dir === 'out'; })[0], inn = e.moves.filter(function(m){ return m.dir === 'in'; })[0];
      if (out && out.symbol === 'HYPE') e.kind = 'Buy'; else if (inn && inn.symbol === 'HYPE') e.kind = 'Sell';
    });
    order.sort(function(a, b){ return b.time - a.time; });
    s.json(res, 200, { items: order.slice(0, 25) });
  } catch (e) {
    s.json(res, 502, { error: 'The explorer did not answer. Try again in a moment.' });
  }
};
