// Shared helpers for X sign-in. No dependencies: Node's built-in crypto and fetch only.
// Needs three environment variables in the hosting settings:
//   X_CLIENT_ID, X_CLIENT_SECRET  from the X developer portal (OAuth 2.0 keys)
//   SESSION_SECRET                any long random string, used to sign the session cookie
// Optional: SITE_URL (for example https://montrabot.xyz) to force the callback address.
const crypto = require('crypto');

const SESSION_COOKIE = 'mb_session';
const FLOW_COOKIE = 'mb_oauth';
const SESSION_DAYS = 7;

function b64url(buf){ return Buffer.from(buf).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); }

function configured(){
  return Boolean(process.env.X_CLIENT_ID && process.env.X_CLIENT_SECRET && process.env.SESSION_SECRET && process.env.SESSION_SECRET.length >= 24);
}

// Sign a small JSON payload: base64url(json).base64url(hmac)
function seal(obj){
  const body = b64url(JSON.stringify(obj));
  const mac = b64url(crypto.createHmac('sha256', process.env.SESSION_SECRET).update(body).digest());
  return body + '.' + mac;
}
function open(token){
  if (typeof token !== 'string' || token.indexOf('.') < 0) return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const want = b64url(crypto.createHmac('sha256', process.env.SESSION_SECRET).update(parts[0]).digest());
  const a = Buffer.from(parts[1]), b = Buffer.from(want);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const obj = JSON.parse(Buffer.from(parts[0].replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8'));
    if (!obj || typeof obj.exp !== 'number' || obj.exp < Date.now()) return null;
    return obj;
  } catch (e) { return null; }
}

function readCookies(req){
  const out = {};
  String(req.headers.cookie || '').split(';').forEach(function(p){
    const i = p.indexOf('=');
    if (i > 0) out[p.slice(0, i).trim()] = decodeURIComponent(p.slice(i + 1).trim());
  });
  return out;
}
function cookie(name, value, maxAgeSeconds){
  return name + '=' + encodeURIComponent(value) + '; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=' + maxAgeSeconds;
}

function siteUrl(req){
  if (process.env.SITE_URL) return process.env.SITE_URL.replace(/\/+$/, '');
  const host = req.headers['x-forwarded-host'] || req.headers.host;
  const proto = req.headers['x-forwarded-proto'] || 'https';
  return proto + '://' + host;
}
function callbackUrl(req){ return siteUrl(req) + '/api/auth/x/callback'; }

function redirect(res, to, cookies){
  if (cookies && cookies.length) res.setHeader('Set-Cookie', cookies);
  res.statusCode = 302;
  res.setHeader('Location', to);
  res.setHeader('Cache-Control', 'no-store');
  res.end();
}
function json(res, status, obj){
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(obj));
}

module.exports = { SESSION_COOKIE, FLOW_COOKIE, SESSION_DAYS, b64url, configured, seal, open, readCookies, cookie, siteUrl, callbackUrl, redirect, json };
