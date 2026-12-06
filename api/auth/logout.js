// Signs out by clearing the session cookie. POST only, so a link on another site cannot trigger it.
const s = require('../_lib/session');

module.exports = function handler(req, res){
  if (req.method !== 'POST') return s.json(res, 405, { error: 'Use POST' });
  res.setHeader('Set-Cookie', [s.cookie(s.SESSION_COOKIE, '', 0)]);
  s.json(res, 200, { ok: true });
};
