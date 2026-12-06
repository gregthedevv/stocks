// Tells the page who is signed in. Also reports whether sign-in is set up at all.
const s = require('../_lib/session');

module.exports = function handler(req, res){
  if (!s.configured()) return s.json(res, 200, { ready: false, user: null });
  const session = s.open(s.readCookies(req)[s.SESSION_COOKIE]);
  if (!session) return s.json(res, 200, { ready: true, user: null });
  s.json(res, 200, { ready: true, user: { id: session.id, username: session.username, name: session.name, avatar: session.avatar } });
};
