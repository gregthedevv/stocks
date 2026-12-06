// Starts sign-in with X (OAuth 2.0 authorization code flow with PKCE).
const crypto = require('crypto');
const s = require('../../_lib/session');

module.exports = function handler(req, res){
  if (!s.configured()) return s.redirect(res, '/?signin=unavailable');
  const state = s.b64url(crypto.randomBytes(24));
  const verifier = s.b64url(crypto.randomBytes(48));
  const challenge = s.b64url(crypto.createHash('sha256').update(verifier).digest());
  // Where to send the person afterwards. Only same-site paths are accepted.
  let next = '/';
  try {
    const q = new URL(req.url, 'https://x.invalid').searchParams.get('next') || '/';
    if (/^\/[A-Za-z0-9._\-\/#?=&]*$/.test(q) && q.indexOf('//') < 0) next = q;
  } catch (e) {}
  const flow = s.seal({ state: state, verifier: verifier, next: next, exp: Date.now() + 10 * 60 * 1000 });
  const url = 'https://x.com/i/oauth2/authorize?' + new URLSearchParams({
    response_type: 'code',
    client_id: process.env.X_CLIENT_ID,
    redirect_uri: s.callbackUrl(req),
    scope: 'users.read tweet.read',
    state: state,
    code_challenge: challenge,
    code_challenge_method: 'S256'
  }).toString();
  s.redirect(res, url, [s.cookie(s.FLOW_COOKIE, flow, 600)]);
};
