// A small ABI encoder: just enough to build contract calls by hand, with no libraries.
// A type is 'uint', 'bytes32', 'address', 'string', { array: type } or { tuple: [types] }.
function isDynamic(t){
  if (t === 'string') return true;
  if (typeof t === 'object' && t.array) return true;
  if (typeof t === 'object' && t.tuple) return t.tuple.some(isDynamic);
  return false;
}
const word = function(n){ return BigInt.asUintN(256, BigInt(n)).toString(16).padStart(64, '0'); };
function encode(t, v){
  if (t === 'uint') return word(v);
  if (t === 'bytes32'){ const h = String(v).replace(/^0x/, ''); if (!/^[0-9a-fA-F]{64}$/.test(h)) throw new Error('bytes32'); return h.toLowerCase(); }
  if (t === 'address'){ const h = String(v).replace(/^0x/, ''); if (!/^[0-9a-fA-F]{40}$/.test(h)) throw new Error('address'); return h.toLowerCase().padStart(64, '0'); }
  if (t === 'string'){ const b = Buffer.from(String(v), 'utf8'); return word(b.length) + b.toString('hex').padEnd(Math.ceil(b.length / 32) * 64, '0'); }
  if (t.array) return word(v.length) + encodeTuple(v.map(function(){ return t.array; }), v);
  if (t.tuple) return encodeTuple(t.tuple, v);
  throw new Error('type');
}
// Head/tail layout: fixed-size parts in place, variable-size parts after the head with their offsets in the head.
function encodeTuple(types, values){
  if (types.length !== values.length) throw new Error('arity');
  const parts = types.map(function(t, i){ return encode(t, values[i]); });
  let headSize = 0;
  types.forEach(function(t, i){ headSize += isDynamic(t) ? 32 : parts[i].length / 2; });
  let head = '', tail = '';
  types.forEach(function(t, i){
    if (isDynamic(t)){ head += word(headSize + tail.length / 2); tail += parts[i]; }
    else head += parts[i];
  });
  return head + tail;
}
// Calldata for a function: selector plus its arguments encoded as one tuple.
function callData(selector, types, values){ return selector + encodeTuple(types, values); }

module.exports = { encode, encodeTuple, callData, isDynamic };
