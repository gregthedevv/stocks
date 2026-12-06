// X sends the person back here. Checks the state, swaps the code for a token,
// reads the X profile once, and stores a signed session cookie. The X token itself is not kept.
const s = require('../../_lib/session');

module.exports = async function handler(req, res){
  const clear = s.cookie(s.FLOW_COOKIE, '', 0);
  if (!s.configured()) return s.redirect(res, '/?signin=unavailable', [clear]);
  try {
    const q = new URL(req.url, 'https://x.invalid').searchParams;
    const flow = s.open(s.readCookies(req)[s.FLOW_COOKIE]);
    if (q.get('error')) return s.redirect(res, '/?signin=cancelled', [clear]);
    if (!flow || !q.get('code') || q.get('state') !== flow.state) return s.redirect(res, '/?signin=failed', [clear]);

    const basic = Buffer.from(process.env.X_CLIENT_ID + ':' + process.env.X_CLIENT_SECRET).toString('base64');
    const tokenRes = await fetch('https://api.x.com/2/oauth2/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'Authorization': 'Basic ' + basic },
      body: new URLSearchParams({
        grant_type: 'authorization_code',
        code: q.get('code'),
        redirect_uri: s.callbackUrl(req),
        code_verifier: flow.verifier
      }).toString()
    });
    if (!tokenRes.ok) return s.redirect(res, '/?signin=failed', [clear]);
    const token = await tokenRes.json();
    if (!token.access_token) return s.redirect(res, '/?signin=failed', [clear]);

    const meRes = await fetch('https://api.x.com/2/users/me?user.fields=profile_image_url', {
      headers: { 'Authorization': 'Bearer ' + token.access_token }
    });
    if (!meRes.ok) return s.redirect(res, '/?signin=failed', [clear]);
    const me = (await meRes.json()).data || {};
    if (!me.id || !me.username) return s.redirect(res, '/?signin=failed', [clear]);

    const avatar = typeof me.profile_image_url === 'string' && /^https:\/\/pbs\.twimg\.com\//.test(me.profile_image_url) ? me.profile_image_url : '';
    const session = s.seal({
      id: String(me.id), username: String(me.username).slice(0, 30), name: String(me.name || '').slice(0, 60), avatar: avatar,
      exp: Date.now() + s.SESSION_DAYS * 24 * 60 * 60 * 1000
    });
    s.redirect(res, flow.next || '/', [clear, s.cookie(s.SESSION_COOKIE, session, s.SESSION_DAYS * 24 * 60 * 60)]);
  } catch (e) {
    s.redirect(res, '/?signin=failed', [clear]);
  }
};
