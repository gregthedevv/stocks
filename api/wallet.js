// Returns the signed-in person's Montrabot wallet on Elysium, creating it on first use.
// Wallet keys are held by Privy, a wallet provider. This site never sees or stores a private key.
// Needs PRIVY_APP_ID and PRIVY_APP_SECRET in the host's environment.
const s = require('./_lib/session');

const w = require('./_lib/wallet');
const privyReady = w.privyReady, privy = w.privy, okAddress = w.okAddress, findWallet = w.findWallet, hypeBalance = w.hypeBalance;

module.exports = async function handler(req, res){
  if (!s.configured()) return s.json(res, 200, { ready: false, reason: 'signin' });
  const session = s.open(s.readCookies(req)[s.SESSION_COOKIE]);
  if (!session) return s.json(res, 401, { ready: privyReady(), error: 'Sign in with X first.' });
  if (!privyReady()) return s.json(res, 200, { ready: false, reason: 'wallets' });
  const externalId = w.externalIdFor(session);
  if (!externalId) return s.json(res, 400, { ready: true, error: 'Unexpected account.' });
  try {
    let wallet = await findWallet(externalId);
    if (!wallet){
      const r = await privy('/v1/wallets', {
        body: { chain_type: 'ethereum', external_id: externalId, display_name: ('@' + session.username).slice(0, 100) },
        idempotency: 'montrabot_' + externalId
      });
      if (r.ok){
        const w = await r.json();
        if (okAddress(w.address)) wallet = w;
      }
      // If two requests raced, the other one created it: look again.
      if (!wallet) wallet = await findWallet(externalId);
    }
    if (!wallet) return s.json(res, 502, { ready: true, error: 'The wallet could not be created right now. Please try again.' });
    // Tokens this browser has just traded, to check on the network even if Montra does not list them yet.
    let extra = [];
    try { extra = (new URL(req.url, 'http://x').searchParams.get('extra') || '').split(',').filter(w.okAddress).slice(0, 20); } catch (e) {}
    const got = await Promise.all([hypeBalance(wallet.address), w.tokenHoldings(wallet.address, extra)]);
    s.json(res, 200, { ready: true, address: wallet.address, network: 'Elysium', chain_id: w.CHAIN_ID, hype: got[0], tokens: got[1] });
  } catch (e) {
    s.json(res, 502, { ready: true, error: 'The wallet service did not answer. Please try again.' });
  }
};
