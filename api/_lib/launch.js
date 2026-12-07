// Launching a token on Montra: reading the command, picking the launch row, uploading the image and
// building the call to Montra's LaunchFactory. Layout and steps follow Montra's "Build on Montra" docs.
const crypto = require('crypto');
const abi = require('./abi');
const w = require('./wallet');

const MONTRA_API = 'https://api.montramarkets.xyz';
const LAUNCH_SELECTOR = '0x579ba2d5';      // launch(LaunchParams)
const PREDICT_SELECTOR = '0x9944787d';     // predictTokenAddress(address,bytes32,uint256)
const FEES = { '1': 10000, '2': 20000, '3': 30000, '5': 50000, '10': 100000 };
const SNIPE = [0, 5, 10, 30, 60, 300, 900, 1800];

// Reads "@Montra_Bot launch / name: … / ticker: … / pair: … / fee: …" out of a post.
// Returns null when the post is not a launch command, { error } when it is one but is not usable.
function parseCommand(text){
  const clean = String(text || '').replace(/https?:\/\/\S+/g, ' ').replace(/\r/g, '');
  if (!/(^|\s)launch(\s|$)/i.test(clean.replace(/@\w+/g, ' '))) return null;
  const fields = {};
  const re = /(^|[\s,;|])(name|ticker|symbol|pair|fee|snipe|description|desc)\s*:\s*/gi;
  const marks = [];
  let m;
  while ((m = re.exec(clean))) marks.push({ key: m[2].toLowerCase(), start: m.index + m[1].length, end: re.lastIndex });
  marks.forEach(function(k, i){
    const raw = clean.slice(k.end, i + 1 < marks.length ? marks[i + 1].start : clean.length).split('\n')[0];
    const key = k.key === 'symbol' ? 'ticker' : k.key === 'desc' ? 'description' : k.key;
    if (!(key in fields)) fields[key] = raw.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim();
  });
  const name = fields.name || '', ticker = (fields.ticker || '').replace(/^\$/, '').toUpperCase();
  if (!name || !ticker) return { error: 'I need a name and a ticker.\n\nname: Your Token\nticker: TKN' };
  if (name.length > 32) return { error: 'The name is too long. Keep it to 32 characters.' };
  if (!/^[A-Z0-9]{2,10}$/.test(ticker)) return { error: 'The ticker must be 2 to 10 letters or numbers.' };
  const fee = String(fields.fee || '1').replace(/%$/, '').trim();
  if (!FEES[fee]) return { error: 'The fee must be 1, 2, 3, 5 or 10.' };
  const snipe = Number(String(fields.snipe || '0').replace(/s$/i, ''));
  if (SNIPE.indexOf(snipe) < 0) return { error: 'snipe must be one of: ' + SNIPE.join(', ') + ' (seconds).' };
  return { name: name, ticker: ticker, pair: (fields.pair || 'HYPE').replace(/^\$/, '').toUpperCase(), feePct: fee, feePips: FEES[fee], snipe: snipe, description: (fields.description || '').slice(0, 280) };
}

// Montra's published launch rows. One row is one pair asset, fee tier and anti-snipe window.
async function findRow(cmd){
  const r = await fetch(MONTRA_API + '/api/config');
  if (!r.ok) throw new Error('config ' + r.status);
  const j = await r.json();
  if (j.launchEnabled === false) return { error: 'Launches on Montra are paused right now. Try again later.' };
  const quotes = Array.isArray(j.quotes) ? j.quotes : [];
  const quote = quotes.filter(function(q){ const s = String(q.symbol || '').toUpperCase(); return s === cmd.pair || s.replace(/^XYZ:/, '') === cmd.pair; })[0];
  if (!quote) return { error: 'I do not know the pair ' + cmd.pair + '. Pairs: ' + quotes.map(function(q){ return String(q.symbol).replace(/^xyz:/i, ''); }).join(', ') + '.' };
  const row = (Array.isArray(j.configs) ? j.configs : []).filter(function(c){
    return c && c.enabled && String(c.quote).toLowerCase() === String(quote.address).toLowerCase() && Number(c.totalFeePips) === cmd.feePips && Number(c.earlyBuyFeeWindow) === cmd.snipe;
  })[0];
  if (!row || !/^\d+$/.test(String(row.id))) return { error: 'Montra has no open launch setting for ' + cmd.pair + ' at ' + cmd.feePct + '%' + (cmd.snipe ? ' with a ' + cmd.snipe + 's anti-snipe window' : '') + '.' };
  let fee;
  try { fee = BigInt(j.launchFee || '0'); } catch (e) { fee = 0n; }
  return { configId: Number(row.id), launchFee: fee, pairSymbol: String(quote.symbol).replace(/^xyz:/i, '') };
}

// Copies the post's photo to Montra's metadata service and writes the token's metadata document.
async function uploadMetadata(cmd, photoUrl, sourceUrl){
  const img = await fetch(photoUrl);
  if (!img.ok) throw new Error('photo ' + img.status);
  const type = String(img.headers.get('content-type') || '').split(';')[0].trim();
  if (['image/png', 'image/jpeg', 'image/webp', 'image/gif'].indexOf(type) < 0) return { error: 'The image must be a PNG, JPG, WebP or GIF.' };
  const bytes = Buffer.from(await img.arrayBuffer());
  if (bytes.length > 2 * 1024 * 1024) return { error: 'The image is over 2 MB. Use a smaller one.' };
  const up = await fetch(MONTRA_API + '/api/metadata/image', { method: 'POST', headers: { 'content-type': type }, body: bytes });
  const upJ = await up.json().catch(function(){ return {}; });
  if (!up.ok || typeof upJ.uri !== 'string') throw new Error('image upload ' + up.status);
  const doc = { name: cmd.name, symbol: cmd.ticker, description: cmd.description, image: upJ.uri, twitter: sourceUrl };
  const meta = await fetch(MONTRA_API + '/api/metadata', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(doc) });
  const metaJ = await meta.json().catch(function(){ return {}; });
  if (!meta.ok || typeof metaJ.uri !== 'string') throw new Error('metadata upload ' + meta.status);
  return { image: upJ.uri, metadata: metaJ.uri };
}

// One post launches at most one token: the salt comes from the post's ID, so repeating it lands on the same address.
function saltFor(postId){ return crypto.createHash('sha256').update('montrabot:' + postId).digest('hex'); }
async function factoryAddress(){
  const hex = await w.rpc('eth_call', [{ to: w.REGISTRY, data: '0x8eaa6ac0' + Buffer.from('factory', 'utf8').toString('hex').padEnd(64, '0') }, 'latest']);
  const a = '0x' + hex.replace(/^0x/, '').slice(24, 64);
  if (!w.okAddress(a) || a === w.ZERO) throw new Error('factory');
  return a;
}
async function predictToken(factory, sender, salt, configId){
  const hex = await w.rpc('eth_call', [{ to: factory, data: abi.callData(PREDICT_SELECTOR, ['address', 'bytes32', 'uint'], [sender, salt, configId]) }, 'latest']);
  return '0x' + hex.replace(/^0x/, '').slice(24, 64);
}

const STRING5 = { tuple: ['string', 'string', 'string', 'string', 'string'] };            // Socials
const PROFILE = { tuple: ['string', 'string', STRING5] };                                 // logo, description, socials
const PERMIT = { tuple: ['uint', 'uint', 'bytes32', 'bytes32'] };                         // deadline, v, r, s
const PARAMS = { tuple: ['string', 'string', 'string', PROFILE, 'uint', 'uint', 'bytes32', { array: 'address' }, { array: 'uint' }, 'uint', 'uint', PERMIT] };
// Calldata for LaunchFactory.launch: no first buy, creator fees to the sender, the row's own supply.
function launchData(cmd, uris, sourceUrl, configId, salt, builderCode){
  const zero32 = '0'.repeat(64);
  let data = abi.callData(LAUNCH_SELECTOR, [PARAMS], [[
    cmd.name, cmd.ticker, uris.metadata,
    [uris.image, cmd.description, ['', sourceUrl, '', '', '']],
    configId, 0, salt, [], [], 0, 0, [0, 0, zero32, zero32]
  ]]);
  // Montra's builder attribution: the code, its length, a schema byte and the ERC-8021 marker, after the call.
  if (builderCode && /^[a-z0-9][a-z0-9-]{2,31}$/.test(builderCode))
    data += Buffer.from(builderCode, 'ascii').toString('hex') + builderCode.length.toString(16).padStart(2, '0') + '00' + '8021'.repeat(8);
  return data;
}

module.exports = { parseCommand, findRow, uploadMetadata, saltFor, factoryAddress, predictToken, launchData };
