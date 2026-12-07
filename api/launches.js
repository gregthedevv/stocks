// The tokens launched through Montrabot, newest first. Public: the list is only contract addresses.
const s = require('./_lib/session');
const lim = require('./_lib/limits');

// Launched before the list was kept, and the project's own token (added by hand).
const EARLIER = ['0x730dd210d90bfa8fb83c1215662ce6384e9ed12d', '0x129b809789c9f21a38585339477f040826b12534'];

module.exports = async function handler(req, res){
  const seen = {}, tokens = [];
  (await lim.launches()).concat(EARLIER).forEach(function(a){
    a = String(a).toLowerCase();
    if (/^0x[0-9a-f]{40}$/.test(a) && !seen[a]){ seen[a] = 1; tokens.push(a); }
  });
  res.setHeader('Cache-Control', 'public, s-maxage=20, stale-while-revalidate=60');
  s.json(res, 200, { tokens: tokens.slice(0, 200) });
};
