// Setup check for sign-in with X. Shows the exact callback address this site sends to X,
// and whether the keys look right. It never shows the keys themselves.
const s = require('../_lib/session');

module.exports = function handler(req, res){
  const id = process.env.X_CLIENT_ID || '';
  const secret = process.env.X_CLIENT_SECRET || '';
  const sess = process.env.SESSION_SECRET || '';
  const trimmed = id.trim() === id && secret.trim() === secret;
  s.json(res, 200, {
    callback_to_register_in_x: s.callbackUrl(req),
    client_id_set: Boolean(id),
    // An OAuth 2.0 Client ID is longer than an API Key (about 34 characters against 25).
    client_id_length: id.length,
    client_id_looks_like_oauth2_client_id: id.length >= 30,
    client_secret_set: Boolean(secret),
    client_secret_length: secret.length,
    keys_have_no_stray_spaces: trimmed,
    session_secret_ok: sess.length >= 24,
    site_url_override: process.env.SITE_URL || null,
    privy_app_id_set: Boolean(process.env.PRIVY_APP_ID),
    privy_app_secret_set: Boolean(process.env.PRIVY_APP_SECRET)
  });
};
