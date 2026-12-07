// One function for the wallet's actions, so the site stays within the host's limit on functions:
// /api/wallet/send, /api/wallet/swap, /api/wallet/launch, /api/wallet/history and /api/wallet/export.
const s = require('../_lib/session');
const routes = {
  send: require('../_lib/routes/send'),
  swap: require('../_lib/routes/swap'),
  launch: require('../_lib/routes/launch'),
  history: require('../_lib/routes/history'),
  export: require('../_lib/routes/export')
};

module.exports = function handler(req, res){
  let action = req.query && req.query.action;
  if (!action){ try { action = new URL(req.url, 'http://x').pathname.split('/').filter(Boolean).pop(); } catch (e) {} }
  const run = Object.prototype.hasOwnProperty.call(routes, action) ? routes[action] : null;
  if (!run) return s.json(res, 404, { error: 'Unknown wallet action.' });
  return run(req, res);
};
