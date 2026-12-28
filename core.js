/*
 * ReSauce — core
 * Reads the game's Unity WebGL data package, swaps rider meshes/textures, writes it back.
 * Pure browser JS, no dependencies. Exposes window.SSModCore.
 */
(function ssmCore(window) {   // (named: the worker further down is started with this same code)
'use strict';
  if (window.__ssRiderMods) return;   // (ReSauce Pro is on too: main.js says so)
if (window.SSModCore) return;
const TD = new TextDecoder(), TE = new TextEncoder();

/* =========================================================== math */
const V = {
  sub: (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]],
  add: (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]],
  scale: (a, s) => [a[0] * s, a[1] * s, a[2] * s],
  dot: (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2],
  cross: (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]],
  len: a => Math.hypot(a[0], a[1], a[2]),
  norm: a => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; },
};
// 4x4 matrices: column-major Float64Array(16), m[col*4+row]
const M = {
  ident() { const m = new Float64Array(16); m[0] = m[5] = m[10] = m[15] = 1; return m; },
  mul(a, b) {
    const r = new Float64Array(16);
    for (let c = 0; c < 4; c++) for (let rr = 0; rr < 4; rr++) {
      let s = 0; for (let k = 0; k < 4; k++) s += a[k * 4 + rr] * b[c * 4 + k]; r[c * 4 + rr] = s;
    }
    return r;
  },
  inv(a) {
    const [a00, a01, a02, a03, a10, a11, a12, a13, a20, a21, a22, a23, a30, a31, a32, a33] = a;
    const b00 = a00 * a11 - a01 * a10, b01 = a00 * a12 - a02 * a10, b02 = a00 * a13 - a03 * a10, b03 = a01 * a12 - a02 * a11;
    const b04 = a01 * a13 - a03 * a11, b05 = a02 * a13 - a03 * a12, b06 = a20 * a31 - a21 * a30, b07 = a20 * a32 - a22 * a30;
    const b08 = a20 * a33 - a23 * a30, b09 = a21 * a32 - a22 * a31, b10 = a21 * a33 - a23 * a31, b11 = a22 * a33 - a23 * a32;
    let det = b00 * b11 - b01 * b10 + b02 * b09 + b03 * b08 - b04 * b07 + b05 * b06;
    if (!det) return M.ident(); det = 1 / det;
    const o = new Float64Array(16);
    o[0] = (a11 * b11 - a12 * b10 + a13 * b09) * det; o[1] = (a02 * b10 - a01 * b11 - a03 * b09) * det;
    o[2] = (a31 * b05 - a32 * b04 + a33 * b03) * det; o[3] = (a22 * b04 - a21 * b05 - a23 * b03) * det;
    o[4] = (a12 * b08 - a10 * b11 - a13 * b07) * det; o[5] = (a00 * b11 - a02 * b08 + a03 * b07) * det;
    o[6] = (a32 * b02 - a30 * b05 - a33 * b01) * det; o[7] = (a20 * b05 - a22 * b02 + a23 * b01) * det;
    o[8] = (a10 * b10 - a11 * b08 + a13 * b06) * det; o[9] = (a01 * b08 - a00 * b10 - a03 * b06) * det;
    o[10] = (a30 * b04 - a31 * b02 + a33 * b00) * det; o[11] = (a21 * b02 - a20 * b04 - a23 * b00) * det;
    o[12] = (a11 * b07 - a10 * b09 - a12 * b06) * det; o[13] = (a00 * b09 - a01 * b07 + a02 * b06) * det;
    o[14] = (a31 * b01 - a30 * b03 - a32 * b00) * det; o[15] = (a20 * b03 - a21 * b01 + a22 * b00) * det;
    return o;
  },
  fromTRS(t = [0, 0, 0], q = [0, 0, 0, 1], s = [1, 1, 1]) {
    const [x, y, z, w] = q, x2 = x + x, y2 = y + y, z2 = z + z;
    const xx = x * x2, xy = x * y2, xz = x * z2, yy = y * y2, yz = y * z2, zz = z * z2, wx = w * x2, wy = w * y2, wz = w * z2;
    const o = new Float64Array(16);
    o[0] = (1 - (yy + zz)) * s[0]; o[1] = (xy + wz) * s[0]; o[2] = (xz - wy) * s[0];
    o[4] = (xy - wz) * s[1]; o[5] = (1 - (xx + zz)) * s[1]; o[6] = (yz + wx) * s[1];
    o[8] = (xz + wy) * s[2]; o[9] = (yz - wx) * s[2]; o[10] = (1 - (xx + yy)) * s[2];
    o[12] = t[0]; o[13] = t[1]; o[14] = t[2]; o[15] = 1;
    return o;
  },
  pt: (m, x, y, z) => [m[0] * x + m[4] * y + m[8] * z + m[12], m[1] * x + m[5] * y + m[9] * z + m[13], m[2] * x + m[6] * y + m[10] * z + m[14]],
  dir: (m, x, y, z) => [m[0] * x + m[4] * y + m[8] * z, m[1] * x + m[5] * y + m[9] * z, m[2] * x + m[6] * y + m[10] * z],
  // C*M*C with C = diag(-1,1,1,1): converts between glTF (right-handed) and Unity (left-handed) spaces
  flipX(m) { const r = Float64Array.from(m); for (const i of [1, 2, 3, 4, 8, 12]) r[i] = -r[i]; return r; },
  fromRowMajor(a, off = 0) { const m = new Float64Array(16); for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++) m[c * 4 + r] = a[off + r * 4 + c]; return m; },
};
// 3x3 rotations, row-major arrays of 9
const R3 = {
  I: () => [1, 0, 0, 0, 1, 0, 0, 0, 1],
  mul(a, b) { const r = new Array(9); for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) r[i * 3 + j] = a[i * 3] * b[j] + a[i * 3 + 1] * b[3 + j] + a[i * 3 + 2] * b[6 + j]; return r; },
  apply: (m, v) => [m[0] * v[0] + m[1] * v[1] + m[2] * v[2], m[3] * v[0] + m[4] * v[1] + m[5] * v[2], m[6] * v[0] + m[7] * v[1] + m[8] * v[2]],
  axisAngle(ax, t) {
    const [x, y, z] = V.norm(ax), c = Math.cos(t), s = Math.sin(t), C = 1 - c;
    return [c + x * x * C, x * y * C - z * s, x * z * C + y * s, y * x * C + z * s, c + y * y * C, y * z * C - x * s, z * x * C - y * s, z * y * C + x * s, c + z * z * C];
  },
  fromTo(a, b) {
    a = V.norm(a); b = V.norm(b);
    const v = V.cross(a, b), c = V.dot(a, b);
    if (c < -0.9999) { let ax = V.cross(a, [1, 0, 0]); if (V.len(ax) < 1e-3) ax = V.cross(a, [0, 1, 0]); return R3.axisAngle(ax, Math.PI); }
    const k = 1 / (1 + c);
    return [v[0] * v[0] * k + c, v[0] * v[1] * k - v[2], v[0] * v[2] * k + v[1],
      v[1] * v[0] * k + v[2], v[1] * v[1] * k + c, v[1] * v[2] * k - v[0],
      v[2] * v[0] * k - v[1], v[2] * v[1] * k + v[0], v[2] * v[2] * k + c];
  },
  // columns -> matrix
  fromCols: (a, b, c) => [a[0], b[0], c[0], a[1], b[1], c[1], a[2], b[2], c[2]],
  T: m => [m[0], m[3], m[6], m[1], m[4], m[7], m[2], m[5], m[8]],
};

/* =========================================================== binary io */
class Reader {
  constructor(u8, le = true) { this.b = u8; this.dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength); this.p = 0; this.le = le; }
  u8() { return this.b[this.p++]; }
  bool() { return this.b[this.p++] !== 0; }
  u16() { const v = this.dv.getUint16(this.p, this.le); this.p += 2; return v; }
  i16() { const v = this.dv.getInt16(this.p, this.le); this.p += 2; return v; }
  u32() { const v = this.dv.getUint32(this.p, this.le); this.p += 4; return v; }
  i32() { const v = this.dv.getInt32(this.p, this.le); this.p += 4; return v; }
  f32() { const v = this.dv.getFloat32(this.p, this.le); this.p += 4; return v; }
  i64() { const v = Number(this.dv.getBigInt64(this.p, this.le)); this.p += 8; return v; }
  big64() { const v = this.dv.getBigInt64(this.p, this.le); this.p += 8; return v; }
  align(n = 4) { this.p = Math.ceil(this.p / n) * n; }
  bytes(n) { const v = this.b.subarray(this.p, this.p + n); this.p += n; return v; }
  cstr() { let e = this.p; while (this.b[e]) e++; const s = TD.decode(this.b.subarray(this.p, e)); this.p = e + 1; return s; }
  str() { const l = this.i32(); const s = TD.decode(this.b.subarray(this.p, this.p + l)); this.p += l; this.align(4); return s; }
  pptr() { const fileId = this.i32(); const pathId = this.big64(); return { fileId, pathId }; }
}
class Writer {
  constructor(n = 1 << 16) { this.buf = new Uint8Array(n); this.dv = new DataView(this.buf.buffer); this.p = 0; }
  ensure(n) {
    if (this.p + n <= this.buf.length) return;
    let m = this.buf.length * 2; while (m < this.p + n) m *= 2;
    const nb = new Uint8Array(m); nb.set(this.buf); this.buf = nb; this.dv = new DataView(nb.buffer);
  }
  u8(v) { this.ensure(1); this.buf[this.p++] = v; }
  u16(v, le = true) { this.ensure(2); this.dv.setUint16(this.p, v, le); this.p += 2; }
  u32(v, le = true) { this.ensure(4); this.dv.setUint32(this.p, v >>> 0, le); this.p += 4; }
  i32(v, le = true) { this.ensure(4); this.dv.setInt32(this.p, v, le); this.p += 4; }
  f32(v, le = true) { this.ensure(4); this.dv.setFloat32(this.p, v, le); this.p += 4; }
  i64(v, le = true) { this.ensure(8); this.dv.setBigInt64(this.p, BigInt(v), le); this.p += 8; }
  bytes(a) { this.ensure(a.length); this.buf.set(a, this.p); this.p += a.length; }
  align(n = 4) { while (this.p % n) this.u8(0); }
  cstr(s) { this.bytes(TE.encode(s)); this.u8(0); }
  str(s) { const b = TE.encode(s); this.i32(b.length); this.bytes(b); this.align(4); }
  out() { return this.buf.slice(0, this.p); }
}

/* =========================================================== LZ4 */
function lz4(src, outLen) {
  const out = new Uint8Array(outLen); const n = src.length; let i = 0, o = 0;
  while (i < n) {
    const t = src[i++]; let l = t >> 4;
    if (l === 15) { let x; do { x = src[i++]; l += x; } while (x === 255); }
    out.set(src.subarray(i, i + l), o); i += l; o += l;
    if (i >= n) break;
    const off = src[i] | (src[i + 1] << 8); i += 2;
    let m = t & 15; if (m === 15) { let x; do { x = src[i++]; m += x; } while (x === 255); }
    m += 4; let s = o - off;
    if (off >= m) { out.copyWithin(o, s, s + m); o += m; } else { for (let k = 0; k < m; k++) out[o++] = out[s++]; }
  }
  return out;
}
function decompress(kind, src, outLen) {
  if (kind === 0) return src;
  if (kind === 2 || kind === 3) return lz4(src, outLen);
  throw new Error('Unsupported Unity compression type ' + kind + ' (LZMA)');
}

/* =========================================================== UnityWebData */
function readWebData(u8) {
  if (!TD.decode(u8.subarray(0, 15)).startsWith('UnityWebData1.0')) throw new Error('Not a Unity WebGL data file');
  const r = new Reader(u8); r.p = 16; const hs = r.u32(); const files = [];
  while (r.p < hs) { const off = r.u32(), size = r.u32(), nl = r.u32(); files.push({ name: TD.decode(r.bytes(nl)), data: u8.subarray(off, off + size) }); }
  return files;
}
function writeWebData(files) {
  const names = files.map(f => TE.encode(f.name));
  let hs = 20; for (const n of names) hs += 12 + n.length;
  const total = hs + files.reduce((a, f) => a + f.data.length, 0);
  const out = new Uint8Array(total), dv = new DataView(out.buffer);
  out.set(TE.encode('UnityWebData1.0\0'), 0); dv.setUint32(16, hs, true);
  let p = 20, off = hs;
  files.forEach((f, i) => {
    dv.setUint32(p, off, true); dv.setUint32(p + 4, f.data.length, true); dv.setUint32(p + 8, names[i].length, true);
    out.set(names[i], p + 12); p += 12 + names[i].length; out.set(f.data, off); off += f.data.length;
  });
  return out;
}

/* =========================================================== UnityFS bundle */
function readBundle(u8) {
  const r = new Reader(u8, false);
  if (r.cstr() !== 'UnityFS') throw new Error('data.unity3d is not a UnityFS bundle');
  const version = r.u32(), uv = r.cstr(), rev = r.cstr(); r.i64();
  const cbi = r.u32(), ubi = r.u32(), flags = r.u32();
  if (version >= 7) r.align(16);
  const biRaw = (flags & 0x80) ? u8.subarray(u8.length - cbi) : r.bytes(cbi);
  const bi = decompress(flags & 0x3f, biRaw, ubi);
  if (flags & 0x200) r.align(16);
  const br = new Reader(bi, false); br.p = 16;
  const blocks = []; for (let n = br.i32(); n > 0; n--) blocks.push({ u: br.u32(), c: br.u32(), f: br.u16() });
  const nodes = []; for (let n = br.i32(); n > 0; n--) nodes.push({ off: br.i64(), size: br.i64(), flags: br.u32(), name: br.cstr() });
  const data = new Uint8Array(blocks.reduce((a, b) => a + b.u, 0)); let o = 0;
  for (const b of blocks) { data.set(decompress(b.f & 0x3f, r.bytes(b.c), b.u), o); o += b.u; }
  return { version, uv, rev, nodes: nodes.map(n => ({ name: n.name, flags: n.flags, data: data.subarray(n.off, n.off + n.size) })) };
}
function writeBundle(b) {
  const total = b.nodes.reduce((a, n) => a + n.data.length, 0), CH = 0x20000;
  const bi = new Writer(); bi.bytes(new Uint8Array(16));
  const nb = Math.max(1, Math.ceil(total / CH)); bi.i32(nb, false);
  for (let k = 0; k < nb; k++) { const u = Math.max(0, Math.min(CH, total - k * CH)); bi.u32(u, false); bi.u32(u, false); bi.u16(0, false); }
  bi.i32(b.nodes.length, false);
  let off = 0; for (const n of b.nodes) { bi.i64(off, false); bi.i64(n.data.length, false); bi.u32(n.flags, false); bi.cstr(n.name); off += n.data.length; }
  const biBytes = bi.out();
  const h = new Writer(); h.cstr('UnityFS'); h.u32(b.version, false); h.cstr(b.uv); h.cstr(b.rev);
  const sizePos = h.p; h.i64(0, false); h.u32(biBytes.length, false); h.u32(biBytes.length, false); h.u32(0x40 | 0x200, false);
  h.align(16); h.bytes(biBytes); h.align(16);
  const head = h.out(), out = new Uint8Array(head.length + total);
  out.set(head, 0); let p = head.length; for (const n of b.nodes) { out.set(n.data, p); p += n.data.length; }
  new DataView(out.buffer).setBigInt64(sizePos, BigInt(out.length), false);
  return out;
}

/* =========================================================== SerializedFile */
function readSF(u8, name) {
  const hr = new Reader(u8, false); hr.p = 8; const version = hr.u32();
  if (version < 22) throw new Error('Unsupported serialized file version ' + version);
  hr.p = 16; const bigEndian = hr.u8(); hr.p = 20; hr.u32(); hr.i64(); const dataOffset = hr.i64();
  const r = new Reader(u8, !bigEndian); r.p = 48;
  const unity = r.cstr(), u6 = parseInt(unity, 10) >= 6000;   // (Unity 6 lays several things out differently from 2022)
  r.i32(); const tt = r.bool(); const types = [];
  for (let n = r.i32(); n > 0; n--) {
    const cid = r.i32(); r.u8(); r.i16(); if (cid === 114 || cid < 0) r.p += 16; r.p += 16;
    if (tt) { const nn = r.i32(), sb = r.i32(); r.p += nn * 32 + sb; const dc = r.i32(); r.p += dc * 4; }
    types.push(cid);
  }
  const objs = []; const byPid = new Map(); const tableCountPos = r.p;
  for (let n = r.i32(); n > 0; n--) {
    r.align(4); const entryPos = r.p; const pathId = r.big64(); const bs = r.i64(); const size = r.u32(); const ti = r.i32();
    const o = { pathId, entryPos, start: dataOffset + bs, size, classId: types[ti], typeIndex: ti }; objs.push(o); byPid.set(pathId, o);
  }
  const tableEnd = r.p;
  const metaSize = new DataView(u8.buffer, u8.byteOffset, u8.byteLength).getUint32(20, false);
  return { name, u8, version, unity, u6, le: !bigEndian, dataOffset, objs, byPid, typeTree: tt, types, tableCountPos, tableEnd, metaSize, adds: [] };
}
// New object id for an object added to this file (ids are 1..N, kept sorted)
function newPathId(sf) {
  if (sf._next === undefined) sf._next = sf.objs.reduce((m, o) => o.pathId > m ? o.pathId : m, 0n) + 1n;
  return sf._next++;
}
// Rewrites the file: every object in its original order (Unity expects a compact, ordered layout),
// replaced objects swapped in, and new objects (sf.adds: {pathId, classId, bytes}) appended.
function writeSF(sf, repl, adds = sf.adds || []) {
  const le = sf.le, u8 = sf.u8;
  adds = adds.slice().sort((a, b) => (a.pathId < b.pathId ? -1 : a.pathId > b.pathId ? 1 : 0));   // Unity finds objects by a binary search over pathIds
  // metadata: [48 .. tableCountPos) + new object table + [tableEnd .. 48+metaSize)
  const nObj = sf.objs.length + adds.length;
  let tablePos = sf.tableCountPos + 4; tablePos = Math.ceil(tablePos / 4) * 4;
  const tableBytes = nObj * 24;
  const restStart = sf.tableEnd, restEnd = 48 + sf.metaSize, rest = u8.subarray(restStart, restEnd);
  let restPos = tablePos + tableBytes; const restShift = restPos - restStart;
  if (restShift % 8) throw new Error('unexpected metadata alignment');
  const metaEnd = restPos + rest.length, metaSize = metaEnd - 48;
  const dataOffset = Math.ceil(metaEnd / 16) * 16;
  // data
  const order = sf.objs.slice().sort((a, b) => a.start - b.start);
  let total = dataOffset; const place = [];
  for (const o of order) { total = Math.ceil(total / 8) * 8; const bytes = repl.get(o) || u8.subarray(o.start, o.start + o.size); place.push([o, total, bytes]); total += bytes.length; }
  const addPlace = [];
  for (const a of adds) { total = Math.ceil(total / 8) * 8; addPlace.push([a, total]); total += a.bytes.length; }
  const out = new Uint8Array(total), dv = new DataView(out.buffer);
  out.set(u8.subarray(0, sf.tableCountPos));
  dv.setInt32(sf.tableCountPos, nObj, le);
  out.set(rest, restPos);
  // object table (existing objects in their original order, then the new ones)
  let e = tablePos;
  const placeOf = new Map(place.map(([o, p, b]) => [o, [p, b.length]]));
  for (const o of sf.objs) {
    const [p, len] = placeOf.get(o);
    dv.setBigInt64(e, o.pathId, le); dv.setBigInt64(e + 8, BigInt(p - dataOffset), le); dv.setUint32(e + 16, len, le); dv.setInt32(e + 20, o.typeIndex, le); e += 24;
  }
  for (const [a, p] of addPlace) {
    const ti = a.typeIndex !== undefined ? a.typeIndex : sf.types.indexOf(a.classId); if (ti < 0) throw new Error('type ' + a.classId + ' not in ' + sf.name);
    dv.setBigInt64(e, a.pathId, le); dv.setBigInt64(e + 8, BigInt(p - dataOffset), le); dv.setUint32(e + 16, a.bytes.length, le); dv.setInt32(e + 20, ti, le); e += 24;
  }
  for (const [o, p, bytes] of place) out.set(bytes, p);
  for (const [a, p] of addPlace) out.set(a.bytes, p);
  // header (big-endian)
  dv.setUint32(20, metaSize, false); dv.setBigInt64(24, BigInt(total), false); dv.setBigInt64(32, BigInt(dataOffset), false);
  return out;
}
const rd = (sf, o) => { const r = new Reader(sf.u8, sf.le); r.p = o.start; return r; };
function objName(sf, o) { const r = rd(sf, o); const l = r.i32(); return (l >= 0 && l < 1024) ? TD.decode(r.bytes(l)) : ''; }

/* --- GameObject / Transform / SkinnedMeshRenderer (Unity 2022.3 and Unity 6 layouts) ---
   Unity 6 (6000.3): renderers have 12 more bytes before the materials and one more number after the sorting order; meshes
   end with their levels of detail; textures and cubemaps lost the fallback format. */
const smrMats = sf => sf.u6 ? 80 : 68;   // where a renderer's material count is
function gameObjectName(sf, pid) {
  const o = sf.byPid.get(pid); if (!o || o.classId !== 1) return null;
  const r = rd(sf, o); const n = r.i32(); r.p += n * 12; r.u32(); return r.str();
}
function readTransform(sf, pid) {
  const o = sf.byPid.get(pid); if (!o || (o.classId !== 4 && o.classId !== 224)) return null;
  const r = rd(sf, o); const go = r.pptr(); r.p += 16 + 12 + 12; const nc = r.i32(); r.p += nc * 12; const father = r.pptr();
  return { name: gameObjectName(sf, go.pathId) || ('bone_' + pid), father: father.pathId };
}
function readSMR(sf, o) {
  const r = rd(sf, o); r.p += smrMats(sf); const nMat = r.i32(); r.p += nMat * 12 + 4 + 36 + 4 + 4 + (sf.u6 ? 4 : 0); r.i32(); r.p += 4;
  const mesh = r.pptr(); const bones = []; for (let n = r.i32(); n > 0; n--) bones.push(r.pptr());
  if (nMat < 0 || nMat > 64) throw new Error('bad renderer');
  const nbw = r.i32(); r.p += nbw * 4; r.pptr(); // blend shape weights, root bone
  const aabbPos = r.p; r.p += 24; r.u8(); r.align(4);
  if (r.p !== o.start + o.size) throw new Error('renderer layout mismatch');
  return { mesh, bones, aabbPos };
}

/* --- Mesh --- */
const FMT_SIZE = [4, 2, 1, 1, 2, 2, 1, 1, 2, 2, 4, 4];
function readMesh(sf, o) {
  const r = rd(sf, o); const m = { obj: o };
  m.name = r.str();
  m.subMeshes = []; for (let n = r.i32(); n > 0; n--) { m.subMeshes.push({ firstByte: r.u32(), indexCount: r.u32(), topology: r.i32(), baseVertex: r.u32(), firstVertex: r.u32(), vertexCount: r.u32() }); r.p += 24; }
  let n = r.i32(); r.p += n * 40; n = r.i32(); r.p += n * 12; n = r.i32(); for (let i = 0; i < n; i++) { r.str(); r.p += 12; } n = r.i32(); r.p += n * 4;
  n = r.i32(); m.bindPoses = new Float32Array(n * 16); for (let k = 0; k < n * 16; k++) m.bindPoses[k] = r.f32();
  n = r.i32(); m.boneHashes = new Uint32Array(n); for (let k = 0; k < n; k++) m.boneHashes[k] = r.u32();
  m.rootHash = r.u32();
  n = r.i32(); m.bonesAABBCount = n; m.bonesAABB = r.bytes(n * 24).slice();
  n = r.i32(); r.p += n * 4;
  m.flags = r.bytes(4).slice(); r.align(4);
  m.indexFormat = r.i32(); n = r.i32(); m.indexBuffer = r.bytes(n).slice(); r.align(4);
  m.vertexCount = r.u32(); m.channels = [];
  for (n = r.i32(); n > 0; n--) { const c = { stream: r.u8(), offset: r.u8(), format: r.u8(), dimRaw: r.u8() }; c.dimension = c.dimRaw & 0xF; m.channels.push(c); }
  n = r.i32(); m.vertexData = r.bytes(n).slice(); r.align(4);
  const pf = () => { r.p += 12; const k = r.i32(); r.p += k; r.align(4); r.p += 1; r.align(4); };
  const pi = () => { r.p += 4; const k = r.i32(); r.p += k; r.align(4); r.p += 1; r.align(4); };
  pf(); pf(); pf(); pf(); pi(); pi(); pi(); pf(); pi(); pi(); r.p += 4;
  m.localAABB = [r.f32(), r.f32(), r.f32(), r.f32(), r.f32(), r.f32()];
  m.usageFlags = r.i32(); m.cookingOptions = r.i32();
  n = r.i32(); m.bakedConvex = r.bytes(n).slice(); r.align(4);
  n = r.i32(); m.bakedTriangle = r.bytes(n).slice(); r.align(4);
  m.metrics = [r.f32(), r.f32()];
  r.i64(); m.streamSize = r.u32(); r.str();
  m.lod = null;   // Unity 6: levels of detail (curve, number of levels, a list of ranges for each submesh)
  if (sf.u6) { const at = r.p; r.p += 8; m.lodLevels = r.i32(); for (let k = r.i32(); k > 0; k--) { const l = r.i32(); r.p += l * 8; } m.lod = sf.u8.slice(at, r.p); }
  if (r.p !== o.start + o.size) throw new Error('Mesh layout mismatch for ' + m.name);
  if (!m.vertexData.length && m.streamSize) throw new Error('Streamed mesh data is not supported (' + m.name + ')');
  return m;
}
function streamLayout(channels, vcount) {
  const strides = [];
  for (const c of channels) if (c.dimension) strides[c.stream] = Math.max(strides[c.stream] || 0, c.offset + FMT_SIZE[c.format] * c.dimension);
  const offs = []; let off = 0;
  for (let s = 0; s < strides.length; s++) { if (!strides[s]) { offs[s] = off; continue; } off = Math.ceil(off / 16) * 16; offs[s] = off; off += strides[s] * vcount; }
  return { strides, offs, size: off };
}
function half2f(h) {
  const s = (h & 0x8000) ? -1 : 1, e = (h >> 10) & 0x1f, f = h & 0x3ff;
  if (e === 0) return s * Math.pow(2, -14) * (f / 1024);
  if (e === 31) return f ? NaN : s * Infinity;
  return s * Math.pow(2, e - 15) * (1 + f / 1024);
}
const _f32 = new Float32Array(1), _u32 = new Uint32Array(_f32.buffer);
function f2half(v) {
  _f32[0] = v; const x = _u32[0], s = (x >> 16) & 0x8000; let e = ((x >> 23) & 0xff) - 112, m = x & 0x7fffff;
  if (e <= 0) return s; if (e >= 31) return s | 0x7c00; return s | (e << 10) | (m >> 13);
}
function getAttr(dv, off, fmt) {
  switch (fmt) {
    case 0: return dv.getFloat32(off, true); case 1: return half2f(dv.getUint16(off, true));
    case 2: return dv.getUint8(off) / 255; case 3: return Math.max(dv.getInt8(off) / 127, -1);
    case 4: return dv.getUint16(off, true) / 65535; case 5: return Math.max(dv.getInt16(off, true) / 32767, -1);
    case 6: return dv.getUint8(off); case 7: return dv.getInt8(off); case 8: return dv.getUint16(off, true);
    case 9: return dv.getInt16(off, true); case 10: return dv.getUint32(off, true); case 11: return dv.getInt32(off, true);
  }
  return 0;
}
function setAttr(dv, off, fmt, v) {
  const cl = (x, a, b) => Math.min(b, Math.max(a, x));
  switch (fmt) {
    case 0: dv.setFloat32(off, v, true); break; case 1: dv.setUint16(off, f2half(v), true); break;
    case 2: dv.setUint8(off, Math.round(cl(v, 0, 1) * 255)); break; case 3: dv.setInt8(off, Math.round(cl(v, -1, 1) * 127)); break;
    case 4: dv.setUint16(off, Math.round(cl(v, 0, 1) * 65535), true); break; case 5: dv.setInt16(off, Math.round(cl(v, -1, 1) * 32767), true); break;
    case 6: dv.setUint8(off, v); break; case 7: dv.setInt8(off, v); break; case 8: dv.setUint16(off, v, true); break;
    case 9: dv.setInt16(off, v, true); break; case 10: dv.setUint32(off, v, true); break; case 11: dv.setInt32(off, v, true); break;
  }
}
// Decode a Unity mesh into plain arrays (Unity space)
function decodeMesh(m) {
  const n = m.vertexCount, L = streamLayout(m.channels, n), dv = new DataView(m.vertexData.buffer, m.vertexData.byteOffset, m.vertexData.byteLength);
  const get = (ci, dim) => {
    const c = m.channels[ci]; if (!c || !c.dimension) return null;
    const out = new Float32Array(n * dim), fs = FMT_SIZE[c.format], st = L.strides[c.stream], base = L.offs[c.stream] + c.offset;
    for (let i = 0; i < n; i++) for (let k = 0; k < Math.min(dim, c.dimension); k++) out[i * dim + k] = getAttr(dv, base + i * st + k * fs, c.format);
    return out;
  };
  const positions = get(0, 3), normals = get(1, 3), uvs = get(4, 2);
  const nb = m.bindPoses.length / 16;
  let joints = get(13, 4), weights = get(12, 4);
  if (joints && !weights) { weights = new Float32Array(n * 4); for (let i = 0; i < n; i++) weights[i * 4] = 1; }
  if (!joints && nb) { joints = new Float32Array(n * 4); weights = new Float32Array(n * 4); for (let i = 0; i < n; i++) weights[i * 4] = 1; }
  const idx = m.indexFormat === 0 ? new Uint16Array(m.indexBuffer.buffer, m.indexBuffer.byteOffset, m.indexBuffer.byteLength >> 1)
    : new Uint32Array(m.indexBuffer.buffer, m.indexBuffer.byteOffset, m.indexBuffer.byteLength >> 2);
  const groups = m.subMeshes.map(s => {
    const st = s.firstByte / (m.indexFormat === 0 ? 2 : 4), g = new Uint32Array(s.indexCount);
    for (let i = 0; i < s.indexCount; i++) g[i] = idx[st + i] + s.baseVertex; return g;
  });
  return { positions, normals, uvs, joints, weights, groups, count: n };
}
// geo: {positions, normals, uvs, joints(4n, slot bone index), weights(4n), groups:[Uint32Array]} in Unity space
function writeMesh(m, geo) {
  const nV = geo.positions.length / 3, nb = m.bindPoses.length / 16, P = geo.positions;
  for (const a of [P, geo.normals, geo.uvs, geo.weights]) for (let i = 0; i < a.length; i++) if (!Number.isFinite(a[i])) a[i] = 0;   // (last line of defence: nothing broken gets into the game's data)
  for (let i = 0; i < geo.joints.length; i++) if (!(geo.joints[i] >= 0 && geo.joints[i] < nb)) geo.joints[i] = 0;
  const groups = geo.groups.filter(g => g.length).slice();
  const subCount = Math.max(1, m.subMeshes.length);
  while (groups.length > subCount) { const b = groups.pop(), a = groups.pop(); const c = new Uint32Array(a.length + b.length); c.set(a); c.set(b, a.length); groups.push(c); }
  const is32 = nV > 65535, isz = is32 ? 4 : 2, totalIdx = groups.reduce((a, g) => a + g.length, 0);
  const ib = new Uint8Array(totalIdx * isz), ibv = new DataView(ib.buffer);
  const w = new Writer(Math.max(1 << 16, nV * 80 + totalIdx * 4 + 4096));
  w.str(m.name);
  w.i32(subCount);
  let first = 0;
  const bounds = (list) => {
    const mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity];
    for (const i of list) for (let k = 0; k < 3; k++) { const v = P[i * 3 + k]; if (v < mn[k]) mn[k] = v; if (v > mx[k]) mx[k] = v; }
    if (mn[0] === Infinity) return [0, 0, 0, 0, 0, 0];
    return [(mn[0] + mx[0]) / 2, (mn[1] + mx[1]) / 2, (mn[2] + mx[2]) / 2, (mx[0] - mn[0]) / 2, (mx[1] - mn[1]) / 2, (mx[2] - mn[2]) / 2];
  };
  for (let s = 0; s < subCount; s++) {
    const g = groups[s] || new Uint32Array(0);
    let mn = Infinity, mx = -Infinity;
    for (let i = 0; i < g.length; i++) { const v = g[i]; if (v < mn) mn = v; if (v > mx) mx = v; if (is32) ibv.setUint32((first + i) * 4, v, true); else ibv.setUint16((first + i) * 2, v, true); }
    w.u32(first * isz); w.u32(g.length); w.i32(0); w.u32(0); w.u32(g.length ? mn : 0); w.u32(g.length ? mx - mn + 1 : 0);
    for (const v of bounds(g.length ? (function* () { for (let i = mn; i <= mx; i++) yield i; })() : [])) w.f32(v);
    first += g.length;
  }
  w.i32(0); w.i32(0); w.i32(0); w.i32(0); // blend shapes: none
  w.i32(nb); for (const v of m.bindPoses) w.f32(v);
  w.i32(m.boneHashes.length); for (const h of m.boneHashes) w.u32(h);
  w.u32(m.rootHash);
  // bones AABB in bind space
  if (m.bonesAABBCount === nb && nb) {
    const mn = new Float64Array(nb * 3).fill(Infinity), mx = new Float64Array(nb * 3).fill(-Infinity);
    for (let i = 0; i < nV; i++) for (let k = 0; k < 4; k++) {
      if (geo.weights[i * 4 + k] <= 0) continue; const j = geo.joints[i * 4 + k], o = j * 16, bp = m.bindPoses;
      const x = P[i * 3], y = P[i * 3 + 1], z = P[i * 3 + 2];
      const q = [bp[o] * x + bp[o + 1] * y + bp[o + 2] * z + bp[o + 3], bp[o + 4] * x + bp[o + 5] * y + bp[o + 6] * z + bp[o + 7], bp[o + 8] * x + bp[o + 9] * y + bp[o + 10] * z + bp[o + 11]];
      for (let a = 0; a < 3; a++) { if (q[a] < mn[j * 3 + a]) mn[j * 3 + a] = q[a]; if (q[a] > mx[j * 3 + a]) mx[j * 3 + a] = q[a]; }
    }
    w.i32(nb);
    const orig = new DataView(m.bonesAABB.buffer, m.bonesAABB.byteOffset);
    for (let j = 0; j < nb; j++) {
      if (mn[j * 3] === Infinity) { for (let a = 0; a < 6; a++) w.f32(orig.getFloat32(j * 24 + a * 4, true)); }
      else { for (let a = 0; a < 3; a++) w.f32(mn[j * 3 + a]); for (let a = 0; a < 3; a++) w.f32(mx[j * 3 + a]); }
    }
  } else { w.i32(m.bonesAABBCount); w.bytes(m.bonesAABB); }
  w.i32(0); // variable bone count weights
  w.u8(0); w.u8(m.flags[1]); w.u8(m.flags[2]); w.u8(m.flags[3]);
  w.i32(is32 ? 1 : 0); w.i32(ib.length); w.bytes(ib); w.align(4);
  // vertex data, same channel layout as the original
  const L = streamLayout(m.channels, nV), vd = new Uint8Array(L.size), vdv = new DataView(vd.buffer);
  w.u32(nV); w.i32(m.channels.length); for (const c of m.channels) { w.u8(c.stream); w.u8(c.offset); w.u8(c.format); w.u8(c.dimRaw); }
  const N = geo.normals, UV = geo.uvs, J = geo.joints, Wt = geo.weights;
  for (let ci = 0; ci < m.channels.length; ci++) {
    const c = m.channels[ci]; if (!c.dimension) continue;
    const fs = FMT_SIZE[c.format], st = L.strides[c.stream], base = L.offs[c.stream] + c.offset;
    for (let i = 0; i < nV; i++) {
      for (let k = 0; k < c.dimension; k++) {
        let v = 0;
        if (ci === 0) v = k < 3 ? P[i * 3 + k] : 1;
        else if (ci === 1) v = k < 3 ? N[i * 3 + k] : 0;
        else if (ci === 2) { const n = [N[i * 3], N[i * 3 + 1], N[i * 3 + 2]]; let t = V.cross([0, 1, 0], n); if (V.len(t) < 1e-4) t = [1, 0, 0]; t = V.norm(t); v = k < 3 ? t[k] : 1; }
        else if (ci === 3) v = 1;
        else if (ci >= 4 && ci <= 11) v = k < 2 ? UV[i * 2 + k] : 0;
        else if (ci === 12) v = Wt[i * 4 + k];
        else if (ci === 13) v = J[i * 4 + k];
        setAttr(vdv, base + i * st + k * fs, c.format, v);
      }
    }
  }
  w.i32(vd.length); w.bytes(vd); w.align(4);
  // empty compressed mesh
  const pf = () => { w.u32(0); w.f32(0); w.f32(0); w.i32(0); w.u8(0); w.align(4); };
  const pi = () => { w.u32(0); w.i32(0); w.u8(0); w.align(4); };
  pf(); pf(); pf(); pf(); pi(); pi(); pi(); pf(); pi(); pi(); w.u32(0);
  for (const v of bounds((function* () { for (let i = 0; i < nV; i++) yield i; })())) w.f32(v);
  w.i32(m.usageFlags); w.i32(m.cookingOptions);
  w.i32(m.bakedConvex.length); w.bytes(m.bakedConvex); w.align(4);
  w.i32(m.bakedTriangle.length); w.bytes(m.bakedTriangle); w.align(4);
  w.f32(m.metrics[0]); w.f32(m.metrics[1]);
  w.i64(0); w.u32(0); w.str('');
  if (m.lod) {
    if (m.lodLevels <= 1) w.bytes(m.lod);   // (just the one level: same for any shape)
    else { w.f32(0); w.f32(0); w.i32(1); w.i32(subCount); for (let k = 0; k < subCount; k++) { w.i32(1); w.u32(0); w.u32(0); } }
  }
  return w.out();
}
function hiddenGeo() {
  return { positions: new Float32Array(9), normals: new Float32Array([0, 1, 0, 0, 1, 0, 0, 1, 0]), uvs: new Float32Array(6),
    joints: new Float32Array(12), weights: new Float32Array([1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0]), groups: [new Uint32Array([0, 1, 2])] };
}

/* --- Texture2D --- */
function readTex(sf, o) {
  const r = rd(sf, o), t = { obj: o, sf };
  t.name = r.str(); t.nameEnd = r.p; r.p += sf.u6 ? 1 : 6; r.align(4);
  t.wPos = r.p; t.width = r.i32(); t.height = r.i32(); r.i32(); r.i32(); t.format = r.i32(); t.mipCount = r.i32();
  // m_IsReadable, m_IsPreProcessed, m_IgnoreMipmapLimit, (align), m_MipmapLimitGroupName, m_StreamingMipmaps, (align), m_StreamingMipmapsPriority
  t.afterMip = r.p; r.p += 3; r.align(4); r.str(); r.p += 1; r.align(4); r.i32();
  t.imgCountPos = r.p; r.i32(); r.i32(); r.p += 24; r.p += 8; // imageCount, dimension, textureSettings, lightmapFormat, colorSpace
  t.blobPos = r.p; const pb = r.i32(); r.p += pb; r.align(4);
  const ds = r.i32(); t.data = sf.u8.subarray(r.p, r.p + ds); r.p += ds; r.align(4);
  r.i64(); t.streamSize = r.u32(); r.str();
  if (r.p !== o.start + o.size) throw new Error('Texture layout mismatch');
  return t;
}
// mips: [{w,h,data:Uint8Array RGBA, rows bottom-up}]
function writeTex(t, mips, newName) {
  const s = t.sf.u8, o = t.obj, total = mips.reduce((a, m) => a + m.data.length, 0);
  const w = new Writer(total + 1024);
  if (newName) { w.str(newName); w.bytes(s.subarray(t.nameEnd, t.wPos)); }
  else w.bytes(s.subarray(o.start, t.wPos));
  w.i32(mips[0].w); w.i32(mips[0].h); w.i32(total); w.i32(0); w.i32(4); w.i32(mips.length);
  w.bytes(s.subarray(t.afterMip, t.imgCountPos)); w.i32(1); w.bytes(s.subarray(t.imgCountPos + 4, t.blobPos));
  w.i32(0); w.i32(total); for (const m of mips) w.bytes(m.data); w.align(4);
  w.i64(0); w.u32(0); w.str('');
  return w.out();
}
/* --- Material (Unity 2022.3): we only need its texture slots --- */
function readMaterial(sf, o) {
  const r = rd(sf, o), m = { obj: o, sf, texEnvs: [] };
  m.name = r.str(); r.p += 12;
  let n = r.i32(); for (let i = 0; i < n; i++) r.str();          // valid keywords
  n = r.i32(); for (let i = 0; i < n; i++) r.str();              // invalid keywords
  r.p += 4; r.p += 2; r.align(4); r.i32();                        // lightmap flags, instancing, doubleSidedGI, render queue
  n = r.i32(); for (let i = 0; i < n; i++) { r.str(); r.str(); }  // tag map
  n = r.i32(); for (let i = 0; i < n; i++) r.str();              // disabled passes
  n = r.i32(); for (let i = 0; i < n; i++) { const key = r.str(); const ptrPos = r.p; const tex = r.pptr(); r.p += 16; m.texEnvs.push({ key, ptrPos, fileId: tex.fileId, pathId: tex.pathId }); }
  if (n < 0 || n > 64) throw new Error('bad material');
  return m;
}
// The material slots of a part's renderer
function partMaterials(part) {
  const sf = part.sf, dv = new DataView(sf.u8.buffer, sf.u8.byteOffset, sf.u8.byteLength), o = part.smrObj, out = [];
  const at = o.start + smrMats(sf), n = dv.getInt32(at, sf.le);
  for (let i = 0; i < n; i++) out.push({ slotPos: at + 4 + i * 12, fileId: dv.getInt32(at + 4 + i * 12, sf.le), pathId: dv.getBigInt64(at + 8 + i * 12, sf.le) });
  return out;
}
const MAIN_TEX_RE = /^_(MainTex|BaseMap|BaseColorMap|Albedo|Diffuse)$/i;
// The texture a part actually renders with (first material's main texture), or null
function partTexture(A, part) {
  if (!part.smrObj) return null;
  for (const slot of partMaterials(part)) {
    if (slot.fileId !== 0) continue;
    const mo = part.sf.byPid.get(slot.pathId); if (!mo || mo.classId !== 21) continue;
    let mat; try { mat = readMaterial(part.sf, mo); } catch (e) { continue; }
    const env = mat.texEnvs.find(e => MAIN_TEX_RE.test(e.key) && e.pathId) || mat.texEnvs.find(e => e.pathId && e.fileId === 0);
    if (!env || env.fileId !== 0) return { mat, tex: null };
    const to = part.sf.byPid.get(env.pathId);
    let tex = null; if (to && to.classId === 28) { try { tex = readTex(part.sf, to); } catch (e) { tex = null; } }
    return { mat, env, tex };
  }
  return null;
}
// Give a part its own texture + material copy, leaving the game's originals untouched.
// Returns replacement bytes for the renderer (material slots repointed).
function cloneLook(part, info, mips, smrBytes) {
  const sf = part.sf, texPid = newPathId(sf), matPid = newPathId(sf);
  sf.adds.push({ pathId: texPid, classId: 28, bytes: writeTex(info.tex, mips, info.tex.name + '_ssmod_' + part.name) });
  const mo = info.mat.obj, mb = sf.u8.slice(mo.start, mo.start + mo.size), mdv = new DataView(mb.buffer);
  for (const e of info.mat.texEnvs) if (e === info.env || (MAIN_TEX_RE.test(e.key) && e.fileId === 0 && e.pathId === info.env.pathId)) {
    mdv.setInt32(e.ptrPos - mo.start, 0, sf.le); mdv.setBigInt64(e.ptrPos - mo.start + 4, texPid, sf.le);
  }
  sf.adds.push({ pathId: matPid, classId: 21, bytes: mb });
  const o = part.smrObj, sdv = new DataView(smrBytes.buffer, smrBytes.byteOffset, smrBytes.byteLength);
  for (const slot of partMaterials(part)) { sdv.setInt32(slot.slotPos - o.start, 0, sf.le); sdv.setBigInt64(slot.slotPos - o.start + 4, matPid, sf.le); }
  return smrBytes;
}

// Decode a Unity texture to top-down RGBA (for previews/templates)
function decodeTex(t) {
  const { width: w, height: h, format: f } = t, d = t.data, out = new Uint8ClampedArray(w * h * 4);
  if (f === 4 || f === 3 || f === 5) {
    const bpp = f === 3 ? 3 : 4;
    for (let i = 0; i < w * h; i++) {
      const p = i * bpp; if (f === 5) { out[i * 4] = d[p + 1]; out[i * 4 + 1] = d[p + 2]; out[i * 4 + 2] = d[p + 3]; out[i * 4 + 3] = d[p]; }
      else { out[i * 4] = d[p]; out[i * 4 + 1] = d[p + 1]; out[i * 4 + 2] = d[p + 2]; out[i * 4 + 3] = bpp === 4 ? d[p + 3] : 255; }
    }
  } else if (f === 10 || f === 12) {
    const dxt5 = f === 12, bw = Math.max(1, (w + 3) >> 2), bh = Math.max(1, (h + 3) >> 2); let p = 0;
    for (let by = 0; by < bh; by++) for (let bx = 0; bx < bw; bx++) {
      let al = null;
      if (dxt5) {
        const a0 = d[p], a1 = d[p + 1], at = [a0, a1];
        if (a0 > a1) for (let i = 1; i < 7; i++) at.push(((7 - i) * a0 + i * a1) / 7 | 0);
        else { for (let i = 1; i < 5; i++) at.push(((5 - i) * a0 + i * a1) / 5 | 0); at.push(0, 255); }
        let bits = 0n; for (let i = 0; i < 6; i++) bits |= BigInt(d[p + 2 + i]) << BigInt(8 * i);
        al = []; for (let i = 0; i < 16; i++) al.push(at[Number((bits >> BigInt(3 * i)) & 7n)]); p += 8;
      }
      const c0 = d[p] | d[p + 1] << 8, c1 = d[p + 2] | d[p + 3] << 8, bits = (d[p + 4] | d[p + 5] << 8 | d[p + 6] << 16 | d[p + 7] << 24) >>> 0; p += 8;
      const rgb = c => [((c >> 11) & 31) * 255 / 31 | 0, ((c >> 5) & 63) * 255 / 63 | 0, (c & 31) * 255 / 31 | 0];
      const C0 = rgb(c0), C1 = rgb(c1), pal = [C0, C1];
      if (c0 > c1 || dxt5) { pal.push(C0.map((v, i) => (2 * v + C1[i]) / 3 | 0), C0.map((v, i) => (v + 2 * C1[i]) / 3 | 0)); }
      else { pal.push(C0.map((v, i) => (v + C1[i]) / 2 | 0), [0, 0, 0]); }
      for (let i = 0; i < 16; i++) {
        const x = bx * 4 + (i & 3), y = by * 4 + (i >> 2); if (x >= w || y >= h) continue;
        const ci = (bits >> (2 * i)) & 3, q = (y * w + x) * 4, c = pal[ci];
        out[q] = c[0]; out[q + 1] = c[1]; out[q + 2] = c[2];
        out[q + 3] = dxt5 ? al[i] : (!dxt5 && c0 <= c1 && ci === 3 ? 0 : 255);
      }
    }
  } else return null;
  // Unity stores rows bottom-up: flip to top-down
  const row = w * 4, tmp = new Uint8ClampedArray(row);
  for (let y = 0; y < h >> 1; y++) { const a = y * row, b = (h - 1 - y) * row; tmp.set(out.subarray(a, a + row)); out.copyWithin(a, b, b + row); out.set(tmp, b); }
  return { w, h, data: out };
}

/* =========================================================== analysis */
function analyze(webBytes) {
  const files = readWebData(webBytes);
  const df = files.find(f => f.name === 'data.unity3d'); if (!df) throw new Error('data.unity3d not found');
  const bundle = readBundle(df.data);
  const sfs = [], why = [];
  for (const n of bundle.nodes) {
    if (/\.(resS|resource)$/i.test(n.name)) continue;
    try { const sf = readSF(n.data, n.name); sf.node = n; sfs.push(sf); } catch (e) { why.push(n.name + ': ' + e.message); }
  }
  let skins = 0; const parts = [], skel = new Map(), textures = [];
  for (const sf of sfs) {
    for (const o of sf.objs) {
      if (o.classId === 137) {
        skins++;
        try {
          const smr = readSMR(sf, o); if (smr.mesh.fileId !== 0) continue;
          const mo = sf.byPid.get(smr.mesh.pathId); if (!mo || mo.classId !== 43) continue;
          const mesh = readMesh(sf, mo); const nb = mesh.bindPoses.length / 16;
          if (!nb || nb !== smr.bones.length) continue;
          const boneNames = [];
          smr.bones.forEach((b, i) => {
            const t = readTransform(sf, b.pathId); const name = t ? t.name : 'bone_' + i; boneNames.push(name);
            if (!skel.has(name)) {
              const world = M.inv(M.fromRowMajor(mesh.bindPoses, i * 16));
              let parent = null; if (t) { const ft = readTransform(sf, t.father); if (ft) parent = ft.name; }
              skel.set(name, { name, parent, world, pos: [world[12], world[13], world[14]] });
            }
          });
          if (parts.some(p => p.obj === mo)) continue;
          parts.push({ name: mesh.name, sf, obj: mo, mesh, boneNames, vertexCount: mesh.vertexCount, smrObj: o, smrAabb: smr.aabbPos });
        } catch (e) { why.push('part: ' + e.message); }
      } else if (o.classId === 28) {
        try { const t = readTex(sf, o); if (!t.streamSize) textures.push(t); } catch (e) { /* skip */ }
      }
    }
  }
  if (!parts.length) {   // say so, rather than an empty rider with no reason given
    const e = new Error('No rider was found in the game\'s files (Unity ' + (bundle.rev || '?') + ', ' + sfs.length + '/' + bundle.nodes.length + ' files read, ' + skins + ' skinned meshes, ' + Math.round(webBytes.length / 1e6) + ' MB' + (why.length ? ', ' + why[0] : '') + ').');
    e.noRider = true; modelsHealth('rider', true); throw e;
  }
  modelsHealth('rider', !KNOWN.some(id => parts.some(p => p.name === id)));   // (none of the names we know: the game renamed its rider's parts)
  if (!inside) setTimeout(() => { try { cheatsHealth(files); } catch (e) { /* no harm done */ } }, 0);
  // unique names for UI
  const seen = {}; for (const p of parts) { seen[p.name] = (seen[p.name] || 0) + 1; p.id = seen[p.name] > 1 ? p.name + '#' + seen[p.name] : p.name; }
  for (const s of skel.values()) if (s.parent && !skel.has(s.parent)) s.parent = null;
  return { files, bundle, sfs, parts, skel, textures };
}
const EQUIP_RE = /ski|snowboard$|binding|pole|snowskate|snowscoot|reference_mesh|reverse_sphere/i;
function riderParts(A) { return A.parts.filter(p => !EQUIP_RE.test(p.name)); }
function guessTexture(A, partName) {
  const cands = n => A.textures.filter(t => t.width >= 256 && t.name.toLowerCase() === n.toLowerCase()).sort((a, b) => b.width * b.height - a.width * a.height);
  let c = cands(partName); if (!c.length) c = cands(partName.split(/[_\s]/)[0]);
  return c.length ? c[0] : null;
}
// Bounds of the whole rider (all clothing/body parts) in Unity mesh space
function riderPositions(A) {
  if (A._riderPos) return A._riderPos;
  const arrs = riderParts(A).map(p => decodeMesh(p.mesh).positions);
  const out = new Float32Array(arrs.reduce((a, x) => a + x.length, 0)); let o = 0; for (const a of arrs) { out.set(a, o); o += a.length; }
  return (A._riderPos = out);
}

/* =========================================================== model import (glTF / GLB / OBJ) */
// extras: Map(lowercase file name -> {name, type, data}) for companion files (.bin, .mtl, textures)
const MODEL_EXT = /\.(glb|gltf|obj|fbx)$/i, IMAGE_EXT = /\.(png|jpe?g|webp|gif|bmp)$/i;
const baseName = s => { s = String(s); try { s = decodeURIComponent(s); } catch (e) { /* a plain % in the name */ } return s.split(/[\\/]/).pop().normalize('NFC').toLowerCase(); };
const mimeOf = n => /\.jpe?g$/i.test(n) ? 'image/jpeg' : /\.webp$/i.test(n) ? 'image/webp' : /\.gif$/i.test(n) ? 'image/gif' : /\.bmp$/i.test(n) ? 'image/bmp' : 'image/png';
async function loadModel(name, buf, extras = new Map()) {
  if (!inside && triangles(name, buf) > 20000) try {
    const data = new Uint8Array(buf).slice(), ex = new Map([...extras].map(([k, e]) => [k, { name: e.name, type: e.type, data: e.data }]));
    return await away('load', null, { name, data, extras: ex }, [data.buffer]);
  } catch (e) { if (e !== NOWORKER) throw e; }
  return loadHere(name, buf, extras);
}
async function loadHere(name, buf, extras) {
  const ext = (name.split('.').pop() || '').toLowerCase();
  const u8 = new Uint8Array(buf);
  extras = new Map([...extras.values()].map(e => [baseName(e.name), e]));   // (names matched the same way as the links in the model)
  let model;
  try { model = readModel(ext, u8, extras); }
  catch (e) {   // (a cut-off or broken file trips over itself while being read: say so, not "Offset is outside the bounds")
    if (!(e instanceof RangeError || e instanceof TypeError || e instanceof SyntaxError || (e && e.name === 'InvalidCharacterError')) || /alloc/i.test(e.message)) throw e;
    console.warn('[ReSauce] reading ' + name, e); throw new Error('"' + name + '" is damaged or incomplete. Export or download it again (.glb works best).');
  }
  applyLooseTexture(model, extras);
  return model;
}
function readModel(ext, u8, extras) {
  let model;
  if (ext === 'obj') model = parseOBJ(TD.decode(u8), extras);
  else if (ext === 'fbx') throw new Error('FBX isn\'t supported directly. In Blender: File → Import → FBX, then File → Export → glTF 2.0 (.glb), and drop the .glb here.');
  else if (TD.decode(u8.subarray(0, 4)) === 'glTF') model = parseGLTF(u8, false, extras);
  else if (ext === 'gltf' || u8[0] === 0x7b) model = parseGLTF(u8, true, extras);
  else throw new Error('Unsupported model format. Use .glb, .gltf or .obj');
  return model;
}
// A folder with a model + one texture image but no material link: use that image for the whole model
function applyLooseTexture(model, extras) {
  if (model.materials.some(m => m.image !== null && m.image !== undefined && model.images[m.image])) return;
  const imgs = [...extras.values()].filter(e => IMAGE_EXT.test(e.name));
  if (!imgs.length) return;
  const pick = imgs.find(e => /diff|albedo|base.?col|color|colour|_d\.|tex/i.test(e.name) && !/norm|rough|metal|spec|ao|occl|emis|height|bump/i.test(e.name))
    || imgs.find(e => !/norm|rough|metal|spec|ao|occl|emis|height|bump/i.test(e.name))
    || imgs.find(e => !(model.otherMaps && model.otherMaps.has(baseName(e.name))) && !/(^|[^a-z])(norm(al)?s?|nrm|rough(ness)?|metal(lic|ness)?|orm|ao|occlusion|emissive|height|bump)([^a-z]|$)/i.test(e.name));
  if (!pick) return;   // (only a bump or gloss map: not a picture to wear)
  model.images.push({ bytes: new Uint8Array(pick.data), mime: pick.type || mimeOf(pick.name) });
  const idx = model.images.length - 1;
  if (model.notes) model.notes = model.notes.filter(n => !/^its texture/.test(n));
  if (!model.materials.length) { model.materials.push({ image: idx, color: [1, 1, 1, 1] }); model.groups.forEach(g => { g.mat = 0; }); }
  else { model.materials.forEach(m => { m.image = idx; m.color = [1, 1, 1, 1]; }); model.groups.forEach(g => { if (g.mat < 0) g.mat = 0; }); }
}
function parseGLTF(u8, isJson, extras = new Map()) {
  let json, bin = null;
  if (isJson) json = JSON.parse(TD.decode(u8));
  else {
    const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength); let p = 12;
    if (dv.getUint32(4, true) < 2) throw new Error('This .glb is in the old glTF 1.0 format. Open it in Blender and export it again as glTF 2.0 (.glb).');
    while (p + 8 <= u8.length) {
      const len = dv.getUint32(p, true), type = dv.getUint32(p + 4, true), chunk = u8.subarray(p + 8, p + 8 + len);
      if (type === 0x4E4F534A) json = JSON.parse(TD.decode(chunk)); else if (type === 0x004E4942) bin = chunk;
      p += 8 + len;
    }
  }
  if (!json) throw new TypeError('no JSON in this .glb');
  const notes = [], packed = x => new Error('This model is compressed with ' + x + ', which can\'t be read here. Export it again without compression (in Blender: untick Compression in the glTF export).');
  const buffers = (json.buffers || []).map((b, i) => {
    if (b.uri === undefined) return i === 0 ? bin : null;
    const m = /^data:.*?;base64,(.*)$/.exec(b.uri);
    if (!m) {
      const ex = extras.get(baseName(b.uri));
      if (ex) return new Uint8Array(ex.data);
      throw new Error('This .gltf needs the file "' + baseName(b.uri) + '". Drop the whole folder (or select all its files), or export a single .glb.');
    }
    const s = atob(decodeURIComponent(m[1])), a = new Uint8Array(s.length); for (let k = 0; k < s.length; k++) a[k] = s.charCodeAt(k); return a;
  });
  const CS = { 5120: 1, 5121: 1, 5122: 2, 5123: 2, 5125: 4, 5126: 4 }, NC = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 };
  const acc = (i) => {
    const a = json.accessors[i], comps = NC[a.type], out = new Float32Array(a.count * comps);
    const fill = (bvi, off, ct, n, cn, nz, put) => {   // n rows of cn numbers from a buffer view
      const bv = json.bufferViews[bvi], buf = buffers[bv.buffer], cs = CS[ct], stride = bv.byteStride || cs * cn, base = (bv.byteOffset || 0) + (off || 0);
      if (bv.extensions && (bv.extensions.EXT_meshopt_compression || bv.extensions.KHR_meshopt_compression) && !(buf && json.buffers[bv.buffer].uri)) throw packed('meshopt');
      const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
      for (let i = 0; i < n; i++) for (let c = 0; c < cn; c++) {
        const o = base + i * stride + c * cs; let v;
        switch (ct) {
          case 5126: v = dv.getFloat32(o, true); break; case 5121: v = dv.getUint8(o); if (nz) v /= 255; break;
          case 5123: v = dv.getUint16(o, true); if (nz) v /= 65535; break; case 5125: v = dv.getUint32(o, true); break;
          case 5120: v = dv.getInt8(o); if (nz) v = Math.max(v / 127, -1); break; case 5122: v = dv.getInt16(o, true); if (nz) v = Math.max(v / 32767, -1); break;
        }
        put(i, c, v);
      }
    };
    if (a.bufferView !== undefined) fill(a.bufferView, a.byteOffset, a.componentType, a.count, comps, a.normalized, (i, c, v) => { out[i * comps + c] = v; });
    if (a.sparse) {   // a few rows stored apart, over the rest
      const S = a.sparse, at = new Uint32Array(S.count); fill(S.indices.bufferView, S.indices.byteOffset, S.indices.componentType, S.count, 1, false, (i, c, v) => { at[i] = v; });
      fill(S.values.bufferView, S.values.byteOffset, a.componentType, S.count, comps, a.normalized, (i, c, v) => { out[at[i] * comps + c] = v; });
    }
    return { data: out, comps };
  };
  const nodes = (json.nodes || []).map((n, i) => ({ i, name: n.name || ('node' + i), parent: -1, local: n.matrix ? Float64Array.from(n.matrix) : M.fromTRS(n.translation, n.rotation, n.scale), src: n }));
  nodes.forEach(n => (n.src.children || []).forEach(c => { nodes[c].parent = n.i; }));
  for (const n of nodes) { let p = n.parent, k = 0; while (p >= 0 && k++ <= nodes.length) p = nodes[p].parent; if (p >= 0) throw new TypeError('nodes in a circle'); }
  const world = new Array(nodes.length);
  const getW = i => world[i] || (world[i] = nodes[i].parent < 0 ? nodes[i].local : M.mul(getW(nodes[i].parent), nodes[i].local));
  nodes.forEach(n => getW(n.i));
  const jointNodes = new Set(); (json.skins || []).forEach(s => s.joints.forEach(j => jointNodes.add(j)));
  // several scenes in one file: just the one it opens with (when that has something in it)
  let shown = null;
  if ((json.scenes || []).length > 1) {
    const seen = new Set(), visit = i => { if (seen.has(i)) return; seen.add(i); (nodes[i].src.children || []).forEach(visit); };
    ((json.scenes[json.scene || 0] || {}).nodes || []).forEach(visit); if ([...seen].some(i => nodes[i].src.mesh !== undefined)) shown = seen;
  }
  // images & materials
  const images = (json.images || []).map(im => {
    if (im.bufferView !== undefined) { const bv = json.bufferViews[im.bufferView]; const b = buffers[bv.buffer]; return { bytes: b.subarray(bv.byteOffset || 0, (bv.byteOffset || 0) + bv.byteLength), mime: im.mimeType || 'image/png' }; }
    const m = im.uri && /^data:(.*?);base64,(.*)$/.exec(im.uri);
    if (m) { const s = atob(m[2]), a = new Uint8Array(s.length); for (let k = 0; k < s.length; k++) a[k] = s.charCodeAt(k); return { bytes: a, mime: m[1] }; }
    const ex = im.uri && extras.get(baseName(im.uri));
    if (ex) return { bytes: new Uint8Array(ex.data), mime: ex.type || mimeOf(ex.name) };
    return null;
  });
  const worn = new Set();   // images used as colour (the others are bump, gloss... maps)
  const materials = (json.materials || []).map(mt => {
    const pbr = mt.pbrMetallicRoughness || {}, sg = (mt.extensions || {}).KHR_materials_pbrSpecularGlossiness || {}, tex = pbr.baseColorTexture || sg.diffuseTexture; let image = null, uv = null;   // (specular/glossiness: older Sketchfab and Substance exports)
    if (tex) {
      const tx = (json.textures || [])[tex.index] || {}, src = tx.source !== undefined ? tx.source : (tx.extensions && Object.values(tx.extensions)[0] && Object.values(tx.extensions)[0].source); image = src !== undefined ? src : null;
      const tr = (tex.extensions || {}).KHR_texture_transform, set = tr && tr.texCoord !== undefined ? tr.texCoord : tex.texCoord || 0;
      if (tr || set) { const o = (tr && tr.offset) || [0, 0], sc = (tr && tr.scale) || [1, 1], r = (tr && tr.rotation) || 0, c = Math.cos(r), s = Math.sin(r); uv = { set, at: (u, v) => [o[0] + c * sc[0] * u + s * sc[1] * v, o[1] - s * sc[0] * u + c * sc[1] * v] }; }
      const im = image !== null && images[image], src0 = image !== null && (json.images || [])[image]; if (image !== null) worn.add(image);
      if (im && (/ktx2/i.test(im.mime) || (im.bytes[0] === 0xAB && im.bytes[1] === 0x4B && im.bytes[2] === 0x54 && im.bytes[3] === 0x58))) { images[image] = null; notes.push('its texture is KTX2 (Basis), which can\'t be read here: export it with PNG or JPG textures'); }
      else if (!im) notes.push(src0 && src0.uri && !/^data:/.test(src0.uri) ? (/\.ktx2$/i.test(src0.uri) ? 'its texture is KTX2 (Basis), which can\'t be read here: export it with PNG or JPG textures' : 'its texture "' + baseName(src0.uri) + '" wasn\'t with it: drop the whole folder') : 'its texture is missing from the file');
    }
    return { image, uv, color: pbr.baseColorFactor || sg.diffuseFactor || [1, 1, 1, 1] };
  });
  const otherMaps = new Set(); (json.images || []).forEach((im, i) => { if (!worn.has(i) && im.uri && !/^data:/.test(im.uri)) otherMaps.add(baseName(im.uri)); });
  const out = { verts: [], normals: [], uvs: [], jn: [], jw: [], groups: new Map(), skinned: false, images, materials, joints: [], notes, otherMaps };
  const det3 = m => m[0] * (m[5] * m[10] - m[6] * m[9]) - m[4] * (m[1] * m[10] - m[2] * m[9]) + m[8] * (m[1] * m[6] - m[2] * m[5]);
  const vbase = () => out.verts.length / 3;
  for (const n of nodes) {
    if (n.src.mesh === undefined || (shown && !shown.has(n.i))) continue;
    const mesh = json.meshes[n.src.mesh];
    const skin = n.src.skin !== undefined ? json.skins[n.src.skin] : null;
    let jointMats = null;
    if (skin) {
      const ibm = skin.inverseBindMatrices !== undefined ? acc(skin.inverseBindMatrices).data : null;
      jointMats = skin.joints.map((j, k) => M.mul(world[j], ibm ? Float64Array.from(ibm.subarray(k * 16, k * 16 + 16)) : M.ident()));
    }
    // rigid attachment to an ancestor joint (accessories parented to bones)
    let rigidJoint = -1; for (let p = n.parent; p >= 0; p = nodes[p].parent) if (jointNodes.has(p)) { rigidJoint = p; break; }
    if (jointNodes.has(n.i)) rigidJoint = n.i;
    const wI = M.inv(world[n.i]), nrm = (x, y, z) => [wI[0] * x + wI[1] * y + wI[2] * z, wI[4] * x + wI[5] * y + wI[6] * z, wI[8] * x + wI[9] * y + wI[10] * z];   // (normals: the other way round for a stretched or squashed object)
    for (const prim of mesh.primitives) {
      const mode = prim.mode === undefined ? 4 : prim.mode;
      if (mode < 4 || prim.attributes.POSITION === undefined) continue;
      if (prim.extensions && prim.extensions.KHR_draco_mesh_compression && json.accessors[prim.attributes.POSITION].bufferView === undefined) throw packed('Draco');
      const P = acc(prim.attributes.POSITION).data, cnt = P.length / 3;
      const Nn = prim.attributes.NORMAL !== undefined ? acc(prim.attributes.NORMAL).data : null;
      const tw = prim.material !== undefined && materials[prim.material] && materials[prim.material].uv, tset = tw && prim.attributes['TEXCOORD_' + tw.set] !== undefined ? 'TEXCOORD_' + tw.set : 'TEXCOORD_0';
      const T = prim.attributes[tset] !== undefined ? acc(prim.attributes[tset]).data : null;
      const isSkinned = skin && prim.attributes.JOINTS_0 !== undefined && prim.attributes.WEIGHTS_0 !== undefined;
      const Jd = isSkinned ? acc(prim.attributes.JOINTS_0).data : null, Wd = isSkinned ? acc(prim.attributes.WEIGHTS_0).data : null;
      const base = vbase();
      let idx = prim.indices !== undefined ? acc(prim.indices).data : Float32Array.from({ length: cnt }, (_, i) => i);
      if (mode > 4) { const t = []; for (let i = 0; i + 2 < idx.length; i++) { if (mode === 6) t.push(idx[0], idx[i + 1], idx[i + 2]); else if (i % 2) t.push(idx[i + 1], idx[i], idx[i + 2]); else t.push(idx[i], idx[i + 1], idx[i + 2]); } idx = t; }   // strips and fans
      // many small pieces that share one big list of points: take only the points this piece uses
      const used = new Uint8Array(cnt); let nu = 0; for (let i = 0; i < idx.length; i++) if (idx[i] < cnt && !used[idx[i]]) { used[idx[i]] = 1; nu++; }
      const some = nu * 2 < cnt, id = some ? new Int32Array(cnt).fill(-1) : null; let ni = 0;
      for (let i = 0; i < cnt; i++) {
        if (some) { if (!used[i]) continue; id[i] = ni++; }
        const x = P[i * 3], y = P[i * 3 + 1], z = P[i * 3 + 2];
        let p, nn = Nn ? [Nn[i * 3], Nn[i * 3 + 1], Nn[i * 3 + 2]] : [0, 0, 0];
        if (isSkinned) {
          p = [0, 0, 0]; let nq = [0, 0, 0], ws = 0;
          for (let k = 0; k < 4; k++) {
            const wgt = Wd[i * 4 + k]; if (wgt <= 0) continue; const jm = jointMats[Jd[i * 4 + k]]; if (!jm) continue; ws += wgt;
            p = V.add(p, V.scale(M.pt(jm, x, y, z), wgt)); nq = V.add(nq, V.scale(M.dir(jm, ...nn), wgt));
          }
          if (ws <= 0) p = M.pt(world[n.i], x, y, z); else p = V.scale(p, 1 / ws);
          nn = nq;
          for (let k = 0; k < 4; k++) { const wgt = Wd[i * 4 + k]; out.jn.push(wgt > 0 ? skin.joints[Jd[i * 4 + k]] : -1); out.jw.push(wgt > 0 ? wgt : 0); }
          out.skinned = true;
        } else {
          p = M.pt(world[n.i], x, y, z); nn = nrm(...nn);
          out.jn.push(rigidJoint, -1, -1, -1); out.jw.push(rigidJoint >= 0 ? 1 : 0, 0, 0, 0);
        }
        out.verts.push(p[0], p[1], p[2]); const nl = V.len(nn) > 1e-8 ? V.norm(nn) : [0, 0, 0]; out.normals.push(nl[0], nl[1], nl[2]);
        if (T && tw) out.uvs.push(...tw.at(T[i * 2], T[i * 2 + 1])); else out.uvs.push(T ? T[i * 2] : 0, T ? T[i * 2 + 1] : 0);
      }
      const mat = prim.material !== undefined ? prim.material : -1;
      if (prim.attributes.COLOR_0 !== undefined && !(materials[mat] && materials[mat].image !== null) && acc(prim.attributes.COLOR_0).data.some(v => v < 0.99)) notes.push('its colours are painted on its points (vertex colours), which can\'t be shown here: bake them to a texture');
      if (!out.groups.has(mat)) out.groups.set(mat, []);
      const flip = det3(isSkinned && jointMats[0] ? jointMats[0] : world[n.i]) < 0;   // a mirrored object: its triangles turn the other way
      const g = out.groups.get(mat), to = i => id ? (idx[i] < cnt ? id[idx[i]] : -1) + base : idx[i] < cnt ? idx[i] + base : -1;
      for (let i = 0; i + 2 < idx.length; i += 3) g.push(to(i), to(flip ? i + 2 : i + 1), to(flip ? i + 1 : i + 2));
    }
  }
  if (!out.verts.length) throw new Error('There\'s no solid shape in this model (only lines, points or empty objects).');
  out.joints = nodes.map(n => ({ name: n.name, parent: n.parent, pos: [world[n.i][12], world[n.i][13], world[n.i][14]], isJoint: jointNodes.has(n.i) }));
  return finishModel(out);
}
function parseMTL(text, extras, out) {
  const mats = new Map(); let cur = null;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim(); if (!line || line[0] === '#') continue;
    const sp = line.split(/\s+/), k = sp[0].toLowerCase();
    if (k === 'newmtl') { cur = { image: null, color: [1, 1, 1, 1] }; mats.set(line.slice(7).trim(), cur); }
    else if (!cur) continue;
    else if (k === 'kd') { const c = sp.slice(1, 4).map(Number); if (cur.image === null && c.length === 3 && c.every(isFinite)) cur.color = [...c, 1]; }
    else if (k === 'map_kd') {
      const raw2 = line.replace(/^map_kd\s+/i, '').trim(), rest = raw2.replace(/(^|\s)-\w+(\s+(-?[\d.]+|on|off)(?=\s))*/gi, ' ').trim();   // (options like "-s 1 1 1" go; names may have spaces)
      const ex = extras.get(baseName(raw2)) || extras.get(baseName(rest)) || extras.get(baseName(rest.split(/\s+/).pop()));
      if (ex) { out.images.push({ bytes: new Uint8Array(ex.data), mime: ex.type || mimeOf(ex.name) }); cur.image = out.images.length - 1; cur.color = [1, 1, 1, 1]; }
      else out.notes.push('its texture "' + baseName(rest) + '" wasn\'t with it: drop the whole folder');
    }
  }
  return mats;
}
function parseOBJ(text, extras = new Map()) {
  const v = [], vt = [], vn = [], out = { verts: [], normals: [], uvs: [], jn: [], jw: [], groups: new Map(), skinned: false, images: [], materials: [], joints: [], notes: [] };
  const matIdx = new Map(); let cur = -1, cache = new Map(); const caches = new Map([[-1, cache]]);   // (each material gets its own points: their texture spots move apart when textures are packed)
  let mtl = new Map();
  const lib = /^\s*mtllib\s+(.+)$/m.exec(text);
  const mtlFile = (lib && extras.get(baseName(lib[1].trim()))) || [...extras.values()].find(e => /\.mtl$/i.test(e.name));
  if (mtlFile) mtl = parseMTL(TD.decode(new Uint8Array(mtlFile.data)), extras, out);
  const vid = (tok) => {
    if (tok.indexOf('-') >= 0) tok = tok.split('/').map((s, i) => s && +s < 0 ? (i === 1 ? vt.length / 2 : (i ? vn : v).length / 3) + (+s) + 1 : s).join('/');   // (counted back from here: a different point each time)
    if (cache.has(tok)) return cache.get(tok);
    const [a, b, c] = tok.split('/'); const ix = (s, arr) => { const k = parseInt(s, 10); return k < 0 ? arr.length / (arr === vt ? 2 : 3) + k : k - 1; };
    const pi = ix(a, v); out.verts.push(v[pi * 3], v[pi * 3 + 1], v[pi * 3 + 2]);
    if (b) { const ti = ix(b, vt); out.uvs.push(vt[ti * 2], 1 - vt[ti * 2 + 1]); } else out.uvs.push(0, 0);
    if (c) { const ni = ix(c, vn); out.normals.push(vn[ni * 3], vn[ni * 3 + 1], vn[ni * 3 + 2]); } else out.normals.push(0, 0, 0);
    out.jn.push(-1, -1, -1, -1); out.jw.push(0, 0, 0, 0);
    const id = out.verts.length / 3 - 1; cache.set(tok, id); return id;
  };
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim(); if (!line || line[0] === '#') continue;
    const parts = line.split(/\s+/), k = parts[0];
    if (k === 'v') v.push(+parts[1], +parts[2], +parts[3]);
    else if (k === 'vt') vt.push(+parts[1], +(parts[2] || 0));
    else if (k === 'vn') vn.push(+parts[1], +parts[2], +parts[3]);
    else if (k === 'usemtl') { const nm = line.slice(7).trim(); if (!matIdx.has(nm)) { matIdx.set(nm, out.materials.length); out.materials.push(mtl.get(nm) || { image: null, color: [1, 1, 1, 1] }); } cur = matIdx.get(nm); if (!caches.has(cur)) caches.set(cur, new Map()); cache = caches.get(cur); }
    else if (k === 'f') {
      const ids = parts.slice(1).map(vid); if (!out.groups.has(cur)) out.groups.set(cur, []);
      const g = out.groups.get(cur); for (let i = 1; i + 1 < ids.length; i++) g.push(ids[0], ids[i], ids[i + 1]);
    }
  }
  if (!out.verts.length) throw new Error('There\'s no solid shape in this .obj (no faces).');
  return finishModel(out);
}
function finishModel(o) {
  const m = {
    positions: Float32Array.from(o.verts), normals: Float32Array.from(o.normals), uvs: Float32Array.from(o.uvs),
    jn: Int32Array.from(o.jn), jw: Float32Array.from(o.jw), groups: [],
    skinned: o.skinned, images: o.images, materials: o.materials, joints: o.joints, notes: [...new Set(o.notes || [])], otherMaps: o.otherMaps,
  };
  // broken numbers would end up in the game's own data: triangles that use one (or a point that isn't there) are left out
  const nV = m.positions.length / 3, badV = new Uint8Array(nV); let good = -1, nBad = 0, lost = 0;
  for (let i = 0; i < nV; i++) { let ok = true; for (let k = 0; k < 3; k++) if (!(Math.abs(m.positions[i * 3 + k]) < 1e9)) ok = false; if (ok) { if (good < 0) good = i; } else { badV[i] = 1; nBad++; } }
  if (nBad && good >= 0) for (let i = 0; i < nV; i++) if (badV[i]) for (let k = 0; k < 3; k++) m.positions[i * 3 + k] = m.positions[good * 3 + k];
  for (const a of [m.normals, m.uvs, m.jw]) for (let i = 0; i < a.length; i++) if (!Number.isFinite(a[i])) a[i] = 0;
  for (const [mat, idx] of o.groups) {
    const out = new Uint32Array(idx.length - idx.length % 3); let n = 0;
    for (let t = 0; t < out.length; t += 3) { const a = idx[t], b = idx[t + 1], c = idx[t + 2]; if (a >= 0 && b >= 0 && c >= 0 && a < nV && b < nV && c < nV && !badV[a] && !badV[b] && !badV[c]) { out[n++] = a; out[n++] = b; out[n++] = c; } else lost++; }
    if (n) m.groups.push({ mat, indices: n < out.length ? out.slice(0, n) : out });
  }
  if (!m.groups.length) throw new Error('There\'s no solid shape in this model (it has no usable triangles).');
  if (lost) m.notes.push(lost + ' broken triangle' + (lost > 1 ? 's' : '') + ' left out');
  // compute missing normals
  let missing = false; for (let i = 0; i < m.normals.length; i += 3) if (!m.normals[i] && !m.normals[i + 1] && !m.normals[i + 2]) { missing = true; break; }
  if (missing) {
    const acc = new Float32Array(m.positions.length), P = m.positions;
    for (const g of m.groups) for (let t = 0; t + 2 < g.indices.length; t += 3) {
      const [a, b, c] = [g.indices[t], g.indices[t + 1], g.indices[t + 2]];
      const n = V.cross(V.sub([P[b * 3], P[b * 3 + 1], P[b * 3 + 2]], [P[a * 3], P[a * 3 + 1], P[a * 3 + 2]]), V.sub([P[c * 3], P[c * 3 + 1], P[c * 3 + 2]], [P[a * 3], P[a * 3 + 1], P[a * 3 + 2]]));
      for (const i of [a, b, c]) { acc[i * 3] += n[0]; acc[i * 3 + 1] += n[1]; acc[i * 3 + 2] += n[2]; }
    }
    for (let i = 0; i < m.normals.length; i += 3) if (!m.normals[i] && !m.normals[i + 1] && !m.normals[i + 2]) { let n = V.norm([acc[i], acc[i + 1], acc[i + 2]]); if (!n[0] && !n[1] && !n[2]) n = [0, 1, 0]; m.normals[i] = n[0]; m.normals[i + 1] = n[1]; m.normals[i + 2] = n[2]; }
  }
  return m;
}

/* =========================================================== bone mapping */
function mapJointName(raw, names) {
  let n = String(raw || '').toLowerCase().replace(/^.*[:|]/, '');
  if (names.has(n)) return n;
  let side = null;
  if (/left/.test(n)) side = 'left'; else if (/right/.test(n)) side = 'right';
  else if (/(^|[^a-z])l([^a-z]|$)/.test(n)) side = 'left'; else if (/(^|[^a-z])r([^a-z]|$)/.test(n)) side = 'right';
  let c = n.replace(/^(mixamorig\d*_?|j_bip_[clr]_|bip0?\d*_?|def[-_]|org[-_]|mch[-_])/, '')
    .replace(/left|right/g, '').replace(/(^|[^a-z])[lrc](?=[^a-z]|$)/g, '$1').replace(/^[^a-z0-9]+|[^a-z0-9]+$/g, '');
  const num = (c.match(/(\d+)/) || [])[1]; const k = num !== undefined ? parseInt(num, 10) : null;
  const ok = s => names.has(s) ? s : null;
  const f = /thumb/.test(c) ? 'thumb' : /index/.test(c) ? 'index' : /middle/.test(c) ? 'middle' : /ring/.test(c) ? 'ring' : /pinky|little|pinkie/.test(c) ? 'pinky' : null;
  if (f && side) {
    let seg = k; if (/proximal/.test(c)) seg = 1; else if (/intermediate/.test(c)) seg = 2; else if (/distal/.test(c)) seg = 3; else if (/end|tip|nub/.test(c)) seg = 4;
    if (!seg) seg = 1; seg = Math.min(seg, 4);
    if (f === 'thumb') return ok(side + '_' + ['', 'thumbroot', 'thumbbend', 'thumbtip', 'thumbtip'][seg]);
    return ok(side + '_' + f + 'finger' + ['', 'root', 'bend1', 'bend2', 'tip'][seg]);
  }
  if (side) {
    if (/upleg|upperleg|upper_leg|thigh/.test(c)) return ok(side + '_hip');
    if (/lowerleg|lower_leg|calf|shin|knee/.test(c) || /^leg\d*$/.test(c)) return ok(side + '_knee');
    if (/toe/.test(c)) return ok(side + '_toe');
    if (/heel/.test(c)) return ok(side + '_heel');
    if (/foot|ankle/.test(c)) return ok(side + '_ankle');
    if (/forearm|fore_arm|lowerarm|lower_arm|elbow/.test(c)) return ok(side + '_elbow');
    if (/upperarm|upper_arm/.test(c) || /^arm\d*$/.test(c)) return ok(side + '_shoulder');
    if (/shoulder|clavicle|collar/.test(c)) return ok('shoulder_root');
    if (/wrist/.test(c)) return ok(side + '_wrist');
    if (/hand|palm/.test(c)) return ok(side + '_hand');
    if (/hip/.test(c)) return ok(side + '_hip');
  }
  if (/head/.test(c)) return ok('head');
  if (/neck/.test(c)) return ok('neck');
  if (/upperchest|upper_chest/.test(c)) return ok('upper_back');
  if (/chest/.test(c)) return ok('mid_back');
  if (/spine/.test(c)) return ok(k === null || k === 0 ? 'lower_back' : k === 1 ? 'mid_back' : 'upper_back');
  if (/hips|pelvis|torso|^root$|^cog$/.test(c)) return ok('root');
  return null;
}
const LIMB_RE = /_(shoulder|elbow|wrist|hand|hip|knee|ankle|heel)$|finger|thumb/;

/* =========================================================== fit + skin a model into a part */
function targetFrame(A) {
  const P = n => A.skel.get(n) && A.skel.get(n).pos;
  const head = P('head') || [0, 2, 0], root = P('root') || [0, 1, 0];
  let lat = (P('left_hip') && P('right_hip')) ? V.sub(P('left_hip'), P('right_hip')) : (P('left_shoulder') && P('right_shoulder')) ? V.sub(P('left_shoulder'), P('right_shoulder')) : [1, 0, 0];
  const up = V.norm(V.sub(head, root)); lat = V.norm(V.sub(lat, V.scale(up, V.dot(lat, up))));
  return { up, lat, fwd: V.norm(V.cross(lat, up)) };
}
function boundsAlong(P, frame) {
  const mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity], ax = [frame.lat, frame.up, frame.fwd];
  for (let i = 0; i < P.length; i += 3) for (let a = 0; a < 3; a++) { const v = ax[a][0] * P[i] + ax[a][1] * P[i + 1] + ax[a][2] * P[i + 2]; if (v < mn[a]) mn[a] = v; if (v > mx[a]) mx[a] = v; }
  return { mn, mx };
}
/* ---- rigging transfer: an unrigged model takes its bone weights from the game part it replaces ----
   Every point of the model looks up the closest spot on the game's own part (the artists' smooth weights) and copies
   the weights there, blended across that triangle. Points that reach past the original (a long hem, a hood, baggy
   legs) take them from the closest spot on the rest of the rider's body instead. Then the weights are smoothed over
   the model's own surface (with the seams where its UVs split welded together), so nothing tears or creases. */
function partSkin(A, part) {
  A._skin = A._skin || new Map(); if (A._skin.has(part)) return A._skin.get(part);
  const d = decodeMesh(part.mesh); let out = null;
  if (d.joints && d.weights && part.boneNames.length) {
    const tris = []; for (const g of d.groups) { const ix = g.indices || g; for (let t = 0; t + 2 < ix.length; t += 3) tris.push(ix[t], ix[t + 1], ix[t + 2]); }
    const wOf = i => { const m = new Map(); for (let k = 0; k < 4; k++) { const w = d.weights[i * 4 + k]; if (w > 1e-4) { const nm = part.boneNames[d.joints[i * 4 + k]]; if (nm) m.set(nm, (m.get(nm) || 0) + w); } } return m; };
    out = { P: d.positions, tris, w: Array.from({ length: d.count }, (_, i) => wOf(i)) };
  }
  A._skin.set(part, out); return out;
}
function triGrid(srcs, cell) {   // triangles of several skinned meshes, bucketed by their boxes
  const g = new Map(), list = [], min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity], key = (x, y, z) => ((x + 4096) * 8192 + y + 4096) * 8192 + z + 4096;   // (one number: looked up millions of times)
  for (const s of srcs) for (let t = 0; t + 2 < s.tris.length; t += 3) {
    const a = s.tris[t], b = s.tris[t + 1], c = s.tris[t + 2], P = s.P, id = list.length;
    list.push({ s, a, b, c });
    const lo = [0, 1, 2].map(k => Math.floor(Math.min(P[a * 3 + k], P[b * 3 + k], P[c * 3 + k]) / cell)), hi = [0, 1, 2].map(k => Math.floor(Math.max(P[a * 3 + k], P[b * 3 + k], P[c * 3 + k]) / cell));
    for (let k = 0; k < 3; k++) { min[k] = Math.min(min[k], lo[k]); max[k] = Math.max(max[k], hi[k]); }
    for (let x = lo[0]; x <= hi[0]; x++) for (let y = lo[1]; y <= hi[1]; y++) for (let z = lo[2]; z <= hi[2]; z++) { const k = key(x, y, z); let a2 = g.get(k); if (!a2) g.set(k, (a2 = [])); a2.push(id); }
  }
  return { g, list, cell, key, min, max };
}
function closestOnTri(p, a, b, c) {   // closest point on triangle abc to p, as barycentric weights (Ericson)
  const ab = V.sub(b, a), ac = V.sub(c, a), ap = V.sub(p, a), d1 = V.dot(ab, ap), d2 = V.dot(ac, ap);
  if (d1 <= 0 && d2 <= 0) return [1, 0, 0];
  const bp = V.sub(p, b), d3 = V.dot(ab, bp), d4 = V.dot(ac, bp); if (d3 >= 0 && d4 <= d3) return [0, 1, 0];
  const vc = d1 * d4 - d3 * d2; if (vc <= 0 && d1 >= 0 && d3 <= 0) { const v = d1 / (d1 - d3); return [1 - v, v, 0]; }
  const cp = V.sub(p, c), d5 = V.dot(ab, cp), d6 = V.dot(ac, cp); if (d6 >= 0 && d5 <= d6) return [0, 0, 1];
  const vb = d5 * d2 - d1 * d6; if (vb <= 0 && d2 >= 0 && d6 <= 0) { const w = d2 / (d2 - d6); return [1 - w, 0, w]; }
  const va = d3 * d6 - d5 * d4; if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0) { const w = (d4 - d3) / ((d4 - d3) + (d5 - d6)); return [0, 1 - w, w]; }
  const den = 1 / (va + vb + vc), v = vb * den, w = vc * den; return [1 - v - w, v, w];
}
function nearestOn(G, p, maxR = 1.5) {   // {d, weights:Map} of the closest triangle, searching outward ring by ring
  const c0 = p.map(v => Math.floor(v / G.cell)); let best = null, bestD = Infinity; const seen = new Set();
  const lo = c0.map((v, k) => G.min[k] - v), hi = c0.map((v, k) => G.max[k] - v);   // (only where the grid has anything, and only the ring's shell)
  for (let r = Math.max(0, ...lo, ...hi.map(v => -v)); r * G.cell <= maxR; r++) {
    if (best && (r - 1) * G.cell > bestD) break;
    const x1 = Math.min(r, hi[0]), y1 = Math.min(r, hi[1]), z0 = Math.max(-r, lo[2]), z1 = Math.min(r, hi[2]);
    for (let x = Math.max(-r, lo[0]); x <= x1; x++) for (let y = Math.max(-r, lo[1]); y <= y1; y++) for (let edge = Math.abs(x) === r || Math.abs(y) === r, z = edge ? z0 : -r; z <= z1; z += edge ? 1 : 2 * r) {
      if (z < z0) continue;
      const ids = G.g.get(G.key(c0[0] + x, c0[1] + y, c0[2] + z)); if (!ids) continue;
      for (const id of ids) {
        if (seen.has(id)) continue; seen.add(id); const T = G.list[id], P = T.s.P;
        const a = [P[T.a * 3], P[T.a * 3 + 1], P[T.a * 3 + 2]], b = [P[T.b * 3], P[T.b * 3 + 1], P[T.b * 3 + 2]], c = [P[T.c * 3], P[T.c * 3 + 1], P[T.c * 3 + 2]];
        const bc = closestOnTri(p, a, b, c), q = [0, 1, 2].map(k => a[k] * bc[0] + b[k] * bc[1] + c[k] * bc[2]), d = V.len(V.sub(p, q));
        if (d < bestD) { bestD = d; best = { T, bc }; }
      }
    }
  }
  if (!best) return null;
  const m = new Map(), { T, bc } = best;
  [T.a, T.b, T.c].forEach((vi, k) => { if (bc[k] <= 0) return; for (const [n, w] of T.s.w[vi]) m.set(n, (m.get(n) || 0) + w * bc[k]); });
  return { d: bestD, w: m };
}
// P: the model's points (already fitted, in the game's mesh space); tris: its triangles. Fills vNames/vW (4 per point).
/* ---- tops (hoodies, jackets, T-shirts): fitted by landmarks ----
   The same measure is taken of your model and of the game's own top: the torso (its width low down), each sleeve's
   line (the points well out to the side), where that line leaves the body (the shoulder), the cuff and how thick the
   sleeve is. Then: size from cuff-to-cuff span (steady across tops, whatever their length or bagginess), shoulders
   onto the game top's shoulders, and each sleeve swung onto the arm and stretched so its cuff lands where the game's
   does. Only points close to a sleeve's line move with it, so hems, pockets and flaps stay where they are. */
function topLandmarks(P, frame) {
  const n = P.length / 3, X = i => V.dot(frame.lat, [P[i * 3], P[i * 3 + 1], P[i * 3 + 2]]), Y = i => V.dot(frame.up, [P[i * 3], P[i * 3 + 1], P[i * 3 + 2]]);
  let ylo = Infinity, yhi = -Infinity, xlo = Infinity, xhi = -Infinity; for (let i = 0; i < n; i++) { const y = Y(i), x = X(i); ylo = Math.min(ylo, y); yhi = Math.max(yhi, y); xlo = Math.min(xlo, x); xhi = Math.max(xhi, x); }
  const H = yhi - ylo || 1, low = []; for (let i = 0; i < n; i++) if (Y(i) < ylo + 0.18 * H) low.push(X(i));
  if (low.length < 10) return null; low.sort((a, b) => a - b);
  const cx = (low[Math.floor(low.length * 0.03)] + low[Math.floor(low.length * 0.97)]) / 2, th = (low[Math.floor(low.length * 0.97)] - low[Math.floor(low.length * 0.03)]) / 2;
  const sides = {};
  for (const side of [1, -1]) {
    const pts = []; for (let i = 0; i < n; i++) if (side * (X(i) - cx) > th * 1.3) pts.push([P[i * 3], P[i * 3 + 1], P[i * 3 + 2]]);
    if (pts.length < 20) return null;
    let m = [0, 0, 0]; for (const p of pts) m = V.add(m, p); m = V.scale(m, 1 / pts.length);
    const C = new Array(9).fill(0); for (const p of pts) { const d = V.sub(p, m); for (let r = 0; r < 3; r++) for (let k = 0; k < 3; k++) C[r * 3 + k] += d[r] * d[k]; }
    let d = V.norm(eig3(C)[0].vec); if (side * V.dot(d, frame.lat) < 0) d = V.scale(d, -1);
    const dl = side * V.dot(d, frame.lat); if (dl < 0.2) return null;   // (sleeves pointing more down than out: not a top we can read)
    const S = V.add(m, V.scale(d, (side * th * 0.95 - (V.dot(frame.lat, m) - cx)) / (side * dl)));   // where the line meets the torso's side
    let tmax = 0; for (const p of pts) tmax = Math.max(tmax, V.dot(V.sub(p, S), d));
    const far = pts.filter(p => V.dot(V.sub(p, S), d) > 0.5 * tmax).map(p => { const v = V.sub(p, S); return V.len(V.sub(v, V.scale(d, V.dot(v, d)))); }).sort((a, b) => a - b);
    sides[side] = { S, d, len: tmax, rad: far.length ? far[Math.floor(far.length / 2)] : 0.05 * tmax };
  }
  const L = sides[1], R = sides[-1];
  return { L, R, th, cx, span: L.len + R.len + V.len(V.sub(L.S, R.S)), mid: V.scale(V.add(L.S, R.S), 0.5) };
}
function fitTop(A, part, P, N, frame) {
  const want = topLandmarks(decodeMesh(part.mesh).positions, frame); let have = topLandmarks(P, frame); if (!want || !have) return null;
  const nV = P.length / 3, out = {};
  // 1. size and place: cuff-to-cuff span, shoulders on the game top's shoulders
  const s = Math.max(0.6, Math.min(1.6, want.span / have.span));
  for (let i = 0; i < nV; i++) { const p = [P[i * 3], P[i * 3 + 1], P[i * 3 + 2]]; P.set(V.add(want.mid, V.scale(V.sub(p, have.mid), s)), i * 3); }
  out.scale = +s.toFixed(3);
  have = topLandmarks(P, frame); if (!have) return out;
  // 2. each sleeve onto the arm: turned about its shoulder, stretched so the cuff lands on the game top's cuff
  const ss = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); }, turned = [];
  for (const k of ['L', 'R']) {
    const h = have[k], w = want[k], R = R3.fromTo(h.d, w.d), k2 = Math.max(0.8, Math.min(1.3, w.len / (h.len || 1)));
    const ang = Math.acos(Math.max(-1, Math.min(1, V.dot(h.d, w.d)))) * 180 / Math.PI, reach = Math.max(2.5 * h.rad, 0.06);
    for (let i = 0; i < nV; i++) {
      const p = [P[i * 3], P[i * 3 + 1], P[i * 3 + 2]], v = V.sub(p, h.S), t = V.dot(v, h.d); if (t < -0.02) continue;
      const perp = V.len(V.sub(v, V.scale(h.d, t))); if (perp > reach * (t < 0.15 * h.len ? 1.4 : 1)) continue;   // (near the sleeve's line only)
      const wt = ss(-0.02, 0.18 * h.len, t) * (1 - ss(reach * 0.8, reach * 1.2, perp)); if (wt <= 0) continue;
      const along = V.scale(h.d, t * (k2 - 1)), q = V.add(w.S, R3.apply(R, V.add(v, along)));   // stretch along the sleeve, then turn it, about the (moved) shoulder
      const q0 = V.add(p, V.sub(w.S, h.S));   // near the shoulder: just follow the shoulder
      P.set(V.add(q0, V.scale(V.sub(q, q0), wt)), i * 3);
      const nn = [N[i * 3], N[i * 3 + 1], N[i * 3 + 2]], m = R3.apply(R, nn); N.set(V.add(nn, V.scale(V.sub(m, nn), wt)), i * 3);
    }
    turned.push(Math.round(ang));
  }
  out.sleeves = turned;
  return out;
}
/* ---- a top that stops above the pants: reach down to them, and stay joined ----
   waistTop: the top edge of the pants (or shorts) your rider shows, as worn (length and moves included).
   reachPants: a top whose hem is above that edge has its lower half stretched down to overlap the waistband by a few cm,
   and widened where it would sit inside it. The hem band then takes its rigging from the pants (glue, in
   transferWeights), so hem and waistband bend and twist together and no gap can open. */
function waistTop(A, parts, lower) {
  const id = lower === 'shorts' ? 'shorts' : 'pants', part = A.parts.find(p => p.id === id), sl = (parts || {})[id] || {};
  if (!part || sl.mode === 'hide' || sl.mode === 'replace' || sl.mode === 'generated') return null;
  let P = decodeMesh(part.mesh).positions;
  if (sl.params && sl.params.len && LENGTH_FROM[id] && Math.abs(sl.params.len - 1) > 0.005) P = adjustLength({ positions: P }, LENGTH_FROM[id], sl.params.len).positions;
  if (sl.xf && !isIdentityXf(sl.xf)) P = applyXf({ positions: P, normals: null }, sl.xf).positions;
  let top = -Infinity; for (let i = 1; i < P.length; i += 3) top = Math.max(top, P[i]);
  let xl = Infinity, xh = -Infinity, zl = Infinity, zh = -Infinity; for (let i = 0; i < P.length; i += 3) if (P[i + 1] > top - 0.03) { xl = Math.min(xl, P[i]); xh = Math.max(xh, P[i]); zl = Math.min(zl, P[i + 2]); zh = Math.max(zh, P[i + 2]); }
  return { part, y: top, hx: (xh - xl) / 2, hz: (zh - zl) / 2 };
}
function reachPants(P, N, frame, waist) {
  const lm = topLandmarks(P, frame); if (!lm) return null;
  const n = P.length / 3, ys = []; for (let i = 0; i < n; i++) if (Math.abs(P[i * 3] - lm.cx) < lm.th * 1.3) ys.push(P[i * 3 + 1]);
  if (ys.length < 10) return null; ys.sort((a, b) => a - b);
  const hemY = ys[Math.floor(ys.length * 0.02)], target = waist.y - 0.04, sy = lm.mid[1], yZ = hemY + 0.55 * (sy - hemY);
  if (hemY <= target + 0.005 || yZ <= target + 0.02) return null;
  const k = Math.min(2.2, (yZ - target) / (yZ - hemY));
  for (let i = 0; i < n; i++) { const y = P[i * 3 + 1]; if (y < yZ) P[i * 3 + 1] = yZ - (yZ - y) * k; }
  // widen the lower part where it would sit inside the waistband
  let xl = Infinity, xh = -Infinity, zl = Infinity, zh = -Infinity;
  for (let i = 0; i < n; i++) if (P[i * 3 + 1] < target + 0.05 && Math.abs(P[i * 3] - lm.cx) < lm.th * 1.3) { xl = Math.min(xl, P[i * 3]); xh = Math.max(xh, P[i * 3]); zl = Math.min(zl, P[i * 3 + 2]); zh = Math.max(zh, P[i * 3 + 2]); }
  const hcx = (xl + xh) / 2, hcz = (zl + zh) / 2, sx = Math.min(1.6, Math.max(1, (waist.hx + 0.015) / ((xh - xl) / 2 || 1))), sz = Math.min(1.6, Math.max(1, (waist.hz + 0.015) / ((zh - zl) / 2 || 1)));
  for (let i = 0; i < n; i++) { const y = P[i * 3 + 1]; if (y >= yZ) continue; const b = Math.max(0, Math.min(1, (yZ - y) / (yZ - target)));
    P[i * 3] = hcx + (P[i * 3] - hcx) * (1 + (sx - 1) * b); P[i * 3 + 2] = hcz + (P[i * 3 + 2] - hcz) * (1 + (sz - 1) * b); }
  return { down: Math.round((hemY - target) * 100), wider: Math.round((Math.max(sx, sz) - 1) * 100) };
}
/* The long jobs are written as steps (function*): each yield says how far along it is (0 to 1), so the same code can run in one
   go, in the worker, or a little at a time (see "long jobs" further down). Nothing about the result depends on which. */
const drain = g => { for (;;) { const r = g.next(); if (r.done) return r.value; } };
function* part01(g, from, to) { for (;;) { const r = g.next(); if (r.done) return r.value; yield from + (to - from) * r.value; } }   // (a job inside a job)
const transferWeights = (...a) => drain(transferSteps(...a));
function* transferSteps(A, part, P, tris, vNames, vW, opts = {}) {
  const own = partSkin(A, part); if (!own) return false;
  const nV = P.length / 3, equip = EQUIP_RE.test(part.name);
  const body = equip || opts.ownOnly ? [] : riderParts(A).filter(p => p !== part).map(p => partSkin(A, p)).filter(Boolean);
  const Gown = triGrid([own], 0.05), Gbody = body.length ? triGrid(body, 0.06) : null;
  // weld points that share a spot (UV seams split them), so both sides of a seam get the same weights
  const weld = new Int32Array(nV), spot = new Map();
  for (let i = 0; i < nV; i++) { if (!(i & 4095)) yield 0.05 * i / nV; const k = Math.round(P[i * 3] * 2e4) + ',' + Math.round(P[i * 3 + 1] * 2e4) + ',' + Math.round(P[i * 3 + 2] * 2e4); if (!spot.has(k)) spot.set(k, i); weld[i] = spot.get(k); }
  const W = new Array(nV).fill(null);
  for (let i = 0; i < nV; i++) {
    if (!(i & 127)) yield 0.05 + 0.6 * i / nV;
    if (weld[i] !== i) continue; const p = [P[i * 3], P[i * 3 + 1], P[i * 3 + 2]];
    const a = nearestOn(Gown, p), b = Gbody && (!a || a.d > 0.05) ? nearestOn(Gbody, p) : null;
    W[i] = b && (!a || b.d + 0.03 < a.d) ? b.w : a ? a.w : new Map([['root', 1]]);
  }
  const glue = opts.glue && partSkin(A, opts.glue.part);
  if (glue) {   // the hem band rides with the pants' waistband
    const Gg = triGrid([glue], 0.05), y0 = opts.glue.y, ss = (a2, b2, x) => { const t = Math.max(0, Math.min(1, (x - a2) / (b2 - a2))); return t * t * (3 - 2 * t); };
    for (let i = 0; i < nV; i++) {
      if (!(i & 255)) yield 0.65 + 0.05 * i / nV;
      if (weld[i] !== i) continue; const y = P[i * 3 + 1], g = ss(y0 + 0.10, y0 + 0.02, y); if (g <= 0) continue;
      const q = nearestOn(Gg, [P[i * 3], P[i * 3 + 1], P[i * 3 + 2]]); if (!q) continue;
      const m = new Map(); for (const [nm, w] of W[i]) m.set(nm, w * (1 - g)); for (const [nm, w] of q.w) m.set(nm, (m.get(nm) || 0) + w * g); W[i] = m;
    }
  }
  // smooth over the model's surface
  const nb = new Map(); const link = (x, y) => { x = weld[x]; y = weld[y]; if (x === y) return; let s = nb.get(x); if (!s) nb.set(x, (s = new Set())); s.add(y); };
  for (let t = 0; t + 2 < tris.length; t += 3) { if (t % 6144 === 0) yield 0.7 + 0.08 * t / tris.length; link(tris[t], tris[t + 1]); link(tris[t + 1], tris[t]); link(tris[t + 1], tris[t + 2]); link(tris[t + 2], tris[t + 1]); link(tris[t + 2], tris[t]); link(tris[t], tris[t + 2]); }
  const iters = opts.smooth === undefined ? 2 : opts.smooth;
  for (let it = 0; it < iters; it++) {
    const nw = W.slice(); let k = 0;
    for (const [i, s] of nb) { if (!(k++ & 511)) yield 0.78 + 0.18 * (it + k / nb.size) / iters; const m = new Map(); for (const [n, w] of W[i]) m.set(n, w * 0.5); const f = 0.5 / s.size; for (const j of s) for (const [n, w] of W[j]) m.set(n, (m.get(n) || 0) + w * f); nw[i] = m; }
    for (let i = 0; i < nV; i++) W[i] = nw[i];
  }
  for (let i = 0; i < nV; i++) {
    if (!(i & 1023)) yield 0.96 + 0.04 * i / nV;
    const top = [...W[weld[i]].entries()].sort((x, y) => y[1] - x[1]).slice(0, 4), sum = top.reduce((s2, e) => s2 + e[1], 0) || 1;
    for (let k = 0; k < 4; k++) { vNames[i * 4 + k] = top[k] ? top[k][0] : null; vW[i * 4 + k] = top[k] ? top[k][1] / sum : 0; }
  }
  return true;
}
/* ---- equipment (skis, poles, boards): fit a model by its long side ----
   The model and the game's part are each measured along their own axes (longest = length, thinnest = thickness).
   A ski or board: its "up" is the side its ends curve toward, and its tip is the end that rises most. A pole: the
   end that points up. The model is then turned onto the game part's axes, sized to its length and centred on it. */
function eig3(C) {   // symmetric 3x3 (row-major) -> eigenvectors as columns, sorted by value (Jacobi)
  const a = [[C[0], C[1], C[2]], [C[3], C[4], C[5]], [C[6], C[7], C[8]]], v = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
  for (let sweep = 0; sweep < 30; sweep++) for (const [p, q] of [[0, 1], [0, 2], [1, 2]]) {
    if (Math.abs(a[p][q]) < 1e-12) continue;
    const th = (a[q][q] - a[p][p]) / (2 * a[p][q]), t = Math.sign(th || 1) / (Math.abs(th) + Math.sqrt(th * th + 1)), c = 1 / Math.sqrt(t * t + 1), s2 = t * c;
    for (let k = 0; k < 3; k++) { const akp = a[k][p], akq = a[k][q]; a[k][p] = c * akp - s2 * akq; a[k][q] = s2 * akp + c * akq; }
    for (let k = 0; k < 3; k++) { const apk = a[p][k], aqk = a[q][k]; a[p][k] = c * apk - s2 * aqk; a[q][k] = s2 * apk + c * aqk; }
    for (let k = 0; k < 3; k++) { const vkp = v[k][p], vkq = v[k][q]; v[k][p] = c * vkp - s2 * vkq; v[k][q] = s2 * vkp + c * vkq; }
  }
  return [0, 1, 2].map(i => ({ val: a[i][i], vec: [v[0][i], v[1][i], v[2][i]] })).sort((x, y) => y.val - x.val);
}
function equipFrame(P, upHint, frontHint) {
  const n = P.length / 3; let c = [0, 0, 0]; for (let i = 0; i < n; i++) c = V.add(c, [P[i * 3], P[i * 3 + 1], P[i * 3 + 2]]); c = V.scale(c, 1 / n);
  const C = new Array(9).fill(0); for (let i = 0; i < n; i++) { const d = [P[i * 3] - c[0], P[i * 3 + 1] - c[1], P[i * 3 + 2] - c[2]]; for (let r = 0; r < 3; r++) for (let k = 0; k < 3; k++) C[r * 3 + k] += d[r] * d[k]; }
  const E = eig3(C); let L = V.norm(E[0].vec), T = V.norm(E[2].vec);
  const along = (ax, p) => ax[0] * p[0] + ax[1] * p[1] + ax[2] * p[2];
  let lo = Infinity, hi = -Infinity; for (let i = 0; i < n; i++) { const t = along(L, [P[i * 3], P[i * 3 + 1], P[i * 3 + 2]]); lo = Math.min(lo, t); hi = Math.max(hi, t); }
  const len = hi - lo || 1, rod = E[1].val < 4 * E[2].val;   // (a pole: no flat side)
  if (rod) { if (upHint && V.dot(L, upHint) < 0) L = V.scale(L, -1); }
  else {
    const seg = (a, b) => { let s2 = 0, m = 0; for (let i = 0; i < n; i++) { const p = [P[i * 3], P[i * 3 + 1], P[i * 3 + 2]], u = (along(L, p) - lo) / len; if (u >= a && u <= b) { s2 += along(T, p); m++; } } return m ? s2 / m : 0; };
    const mid = seg(0.35, 0.65), endA = seg(0, 0.12) - mid, endB = seg(0.88, 1) - mid, thick = Math.sqrt(Math.max(E[2].val, 0) / n);
    if (Math.abs(endA + endB) > 0.2 * thick) { if (endA + endB < 0) T = V.scale(T, -1); }   // up: the way the ends curve…
    else if (upHint && V.dot(T, upHint) < 0) T = V.scale(T, -1);                            // …or, flat: the way up points
    // tip: the end that rises more, else the wider end; a true twin-tip points the way it faces (frontHint)
    const W0 = V.cross(T, L), wid = (a, b) => { let lo2 = Infinity, hi2 = -Infinity; for (let i = 0; i < n; i++) { const p = [P[i * 3], P[i * 3 + 1], P[i * 3 + 2]], u = (along(L, p) - lo) / len; if (u < a || u > b) continue; const t = along(W0, p); lo2 = Math.min(lo2, t); hi2 = Math.max(hi2, t); } return hi2 - lo2; };
    const rA = Math.abs(endA), rB = Math.abs(endB), wA = wid(0, 0.15), wB = wid(0.85, 1);
    const tipAtA = rA > rB * 1.15 + 1e-4 ? true : rB > rA * 1.15 + 1e-4 ? false : wA > wB * 1.05 ? true : wB > wA * 1.05 ? false : null;
    if (tipAtA === true || (tipAtA === null && frontHint && V.dot(L, frontHint) < 0)) L = V.scale(L, -1);
  }
  if (rod) { const x = Math.abs(L[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0]; T = V.norm(V.sub(x, V.scale(L, V.dot(x, L)))); }
  const W = V.cross(T, L);
  let mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity]; const ax = [L, T, W];
  for (let i = 0; i < n; i++) for (let a = 0; a < 3; a++) { const v2 = along(ax[a], [P[i * 3], P[i * 3 + 1], P[i * 3 + 2]]); mn[a] = Math.min(mn[a], v2); mx[a] = Math.max(mx[a], v2); }
  const ctr = V.add(V.add(V.scale(L, (mn[0] + mx[0]) / 2), V.scale(T, (mn[1] + mx[1]) / 2)), V.scale(W, (mn[2] + mx[2]) / 2));
  return { L, T, W, len: mx[0] - mn[0] || 1, ctr, rod };
}
function fitEquip(A, part, P, N, joints, frame) {
  const fr = riderFrame(A), orig = decodeMesh(part.mesh).positions, to = equipFrame(orig, frame.up, V.scale(fr.back, -1)), from = equipFrame(P, [0, 1, 0], [0, 0, 1]);   // (a model's front: glTF +z)
  const R = R3.mul(R3.fromCols(to.L, to.T, to.W), R3.T(R3.fromCols(from.L, from.T, from.W))), s = to.len / from.len;
  const xf = p => V.add(to.ctr, V.scale(R3.apply(R, V.sub(p, from.ctr)), s));
  for (let i = 0; i < P.length / 3; i++) { P.set(xf([P[i * 3], P[i * 3 + 1], P[i * 3 + 2]]), i * 3); N.set(R3.apply(R, [N[i * 3], N[i * 3 + 1], N[i * 3 + 2]]), i * 3); }
  joints.forEach(j => { j.pos = xf(j.pos); });
  return { length: to.len };
}
// a short note on how an imported model was set up, with anything worth fixing in it
function importReport(model, prep) {
  const tris = model.groups.reduce((a, g) => a + g.indices.length / 3, 0), warn = [];
  let uvAny = false; for (let i = 0; i < model.uvs.length; i++) if (model.uvs[i]) { uvAny = true; break; }
  const rig = { template: 'rigged to the game\'s skeleton (its own rigging is used)', mapped: 'rigged with its own skeleton, matched to the rider\'s', transfer: 'rigging copied from the game\'s own part, so it bends like it', auto: 'rigged to the nearest bones' }[prep.rigMode] || prep.rigMode;
  if (prep.armFix) warn.push('fitted to the rider\'s shoulders and arms' + (prep.armFix.sleeves && Math.max(...prep.armFix.sleeves) >= 8 ? ' (sleeves turned ' + prep.armFix.sleeves.join('° / ') + '°)' : ''));
  if (prep.reach) warn.push('lengthened ' + prep.reach.down + ' cm to reach the pants' + (prep.reach.wider ? ' (' + prep.reach.wider + '% wider at the hem)' : ''));
  if (prep.glued) warn.push('hem joined to the pants');
  if (prep.equip) warn.push('fitted along its length');
  if (!uvAny) warn.push('it has no texture coordinates, so textures can\'t show on it (one colour only)');
  if (tris > 60000) warn.push(Math.round(tris / 1000) + 'k triangles: heavy, may slow the game on weaker computers');
  if (prep.rigMode === 'template' && !prep.autoFit) { const P = model.positions; let lo = Infinity, hi = -Infinity; for (let i = 1; i < P.length; i += 3) { lo = Math.min(lo, P[i]); hi = Math.max(hi, P[i]); } if (hi - lo > 20) warn.push('it looks like it was made in centimetres (about ' + Math.round(hi - lo) + ' units tall): export in metres'); }
  warn.push(...new Set(model.notes || []));
  return { tris, rig, warn, line: Math.round(tris).toLocaleString() + ' triangles · ' + rig + (warn.length ? ' · ' + warn.join(' · ') : '') };
}
// left/right equipment share one model: a side with nothing of its own wears the other side's model
const TWIN = { left_ski: 'right_ski', right_ski: 'left_ski', left_pole: 'right_pole', right_pole: 'left_pole' };
function slotFor(parts, pid, skis) {
  parts = parts || {}; let slot = parts[pid];
  const own = slot && (slot.mode === 'replace' || slot.mode === 'hide' || slot.mode === 'generated'), tw = TWIN[pid] && parts[TWIN[pid]];
  if (!own && tw && tw.mode === 'replace' && tw.model) slot = Object.assign({}, slot, { mode: 'replace', model: tw.model, extras: tw.extras, texture: tw.texture, cfg: tw.cfg, twin: TWIN[pid] });
  if (skis && Object.keys(skis).length && /^(left|right)_ski$/.test(pid) && !(slot && (slot.mode === 'hide' || slot.mode === 'generated')))
    slot = Object.assign({}, slot || { mode: 'original' }, { params: Object.assign({}, slot && slot.params, { ski: skis }) });
  return slot;
}
/*
 * Prepare a part replacement. Returns {geo, rigMode, fitted (Unity-space positions), uvTransform}
 * cfg: {autoFit (bool|undefined), scale (1), yaw (deg), lift (fraction of height), mirror (bool)}
 */
const prepareSlot = (...a) => drain(slotSteps(...a));
function* slotSteps(A, part, model, cfg = {}) {
  const names = new Set(A.skel.keys());
  const nV = model.positions.length / 3;
  // glTF -> Unity: mirror X, flip winding, flip V
  const P = new Float64Array(nV * 3), N = new Float64Array(nV * 3), UV = new Float32Array(nV * 2);
  for (let i = 0; i < nV; i++) {
    P[i * 3] = -model.positions[i * 3]; P[i * 3 + 1] = model.positions[i * 3 + 1]; P[i * 3 + 2] = model.positions[i * 3 + 2];
    N[i * 3] = -model.normals[i * 3]; N[i * 3 + 1] = model.normals[i * 3 + 1]; N[i * 3 + 2] = model.normals[i * 3 + 2];
    UV[i * 2] = model.uvs[i * 2]; UV[i * 2 + 1] = 1 - model.uvs[i * 2 + 1];
  }
  const joints = model.joints.map(j => ({ ...j, pos: [-j.pos[0], j.pos[1], j.pos[2]], target: null }));
  // rig mode
  let exact = 0, mapped = 0; const usedJ = new Set(); for (let i = 0; i < model.jn.length; i++) if (model.jn[i] >= 0) usedJ.add(model.jn[i]);
  for (const j of joints) { if (!j.isJoint) continue; const nm = String(j.name).toLowerCase().replace(/^.*[:|]/, ''); if (names.has(nm)) { exact++; j.target = nm; } }
  let rigMode = 'auto';
  if (model.skinned && exact >= 6) rigMode = 'template';
  else if (model.skinned) {
    for (const j of joints) if (j.isJoint) { j.target = mapJointName(j.name, names); if (j.target) mapped++; }
    if (mapped >= 6) rigMode = 'mapped'; else joints.forEach(j => { j.target = null; });
  }
  const resolveJoint = (ji) => { for (let p = ji; p >= 0; p = joints[p].parent) if (joints[p].target) return joints[p].target; return null; };
  const frame = targetFrame(A);
  // ---- orientation + fit
  const autoFit = cfg.autoFit === undefined ? rigMode !== 'template' : !!cfg.autoFit;
  let R = R3.I(); const equip = autoFit && EQUIP_RE.test(part.name) && !/binding|reference|reverse/.test(part.name);
  let equipInfo = null; if (equip) equipInfo = fitEquip(A, part, P, N, joints, frame);
  if (autoFit && !equip) {
    let sUp = [0, 1, 0], sLat = [-1, 0, 0];
    if (rigMode === 'mapped') {
      const jp = t => { const j = joints.find(q => q.target === t); return j && j.pos; };
      const h = jp('head') || jp('neck'), r = jp('root') || jp('lower_back');
      const l = jp('left_hip') || jp('left_shoulder'), rr = jp('right_hip') || jp('right_shoulder');
      if (h && r) sUp = V.norm(V.sub(h, r));
      if (l && rr) sLat = V.norm(V.sub(l, rr));
    }
    sLat = V.norm(V.sub(sLat, V.scale(sUp, V.dot(sLat, sUp))));
    const Bs = R3.fromCols(sLat, sUp, V.cross(sLat, sUp)), Bt = R3.fromCols(frame.lat, frame.up, frame.fwd);
    R = R3.mul(Bt, R3.T(Bs));
  }
  if (cfg.pitch) R = R3.mul(R3.axisAngle(frame.lat, cfg.pitch * Math.PI / 180), R);
  if (cfg.yaw) R = R3.mul(R3.axisAngle(frame.up, cfg.yaw * Math.PI / 180), R);
  if (cfg.roll) R = R3.mul(R3.axisAngle(frame.fwd, cfg.roll * Math.PI / 180), R);
  for (let i = 0; i < nV; i++) {
    const p = R3.apply(R, [P[i * 3], P[i * 3 + 1], P[i * 3 + 2]]), n = R3.apply(R, [N[i * 3], N[i * 3 + 1], N[i * 3 + 2]]);
    P.set(p, i * 3); N.set(n, i * 3);
  }
  joints.forEach(j => { j.pos = R3.apply(R, j.pos); });
  let s = 1, t = [0, 0, 0];
  // full-body slots (many bones) fit to the whole rider, others to the original part
  const fitTo = cfg.fitTo || (part.boneNames.length >= 30 ? 'rider' : 'part');
  const fitPositions = () => fitTo === 'rider' ? riderPositions(A) : decodeMesh(part.mesh).positions;
  if (autoFit && !equip) {
    const orig = fitPositions();
    const bt = boundsAlong(orig, frame), bs = boundsAlong(P, frame);
    const hS = bs.mx[1] - bs.mn[1] || 1, hT = bt.mx[1] - bt.mn[1] || 1;
    s = hT / hS;
    const ax = [frame.lat, frame.up, frame.fwd];
    const want = [(bt.mn[0] + bt.mx[0]) / 2, bt.mn[1], (bt.mn[2] + bt.mx[2]) / 2], have = [(bs.mn[0] + bs.mx[0]) / 2 * s, bs.mn[1] * s, (bs.mn[2] + bs.mx[2]) / 2 * s];
    for (let a = 0; a < 3; a++) t = V.add(t, V.scale(ax[a], want[a] - have[a]));
  }
  const us = cfg.scale || 1;
  // user scale around the feet/center
  const pivot = autoFit ? (() => { const orig = fitPositions(); const b = boundsAlong(orig, frame); return V.add(V.add(V.scale(frame.lat, (b.mn[0] + b.mx[0]) / 2), V.scale(frame.up, b.mn[1])), V.scale(frame.fwd, (b.mn[2] + b.mx[2]) / 2)); })() : [0, 0, 0];
  const height = (() => { const b = boundsAlong(P, frame); return (b.mx[1] - b.mn[1]) * s; })();
  const lift = V.scale(frame.up, (cfg.lift || 0) * height);
  const xf = p => { const q = V.add(V.scale(p, s), t); return V.add(V.add(pivot, V.scale(V.sub(q, pivot), us)), lift); };
  for (let i = 0; i < nV; i++) P.set(xf([P[i * 3], P[i * 3 + 1], P[i * 3 + 2]]), i * 3);
  joints.forEach(j => { j.pos = xf(j.pos); });
  // ---- arm pose: a top modelled with its arms angled down (A-pose) gets its sleeves swung out along the rider's arms
  let armFix = null; yield 0.02;
  if (rigMode === 'auto' && cfg.armFix !== false && part.boneNames.includes('left_shoulder') && part.boneNames.includes('right_shoulder')) armFix = fitTop(A, part, P, N, frame);
  let reach = null; if (armFix && cfg.waist && cfg.reach !== false) reach = reachPants(P, N, frame, cfg.waist);
  yield 0.04;
  // ---- weights -> skeleton bone names (per vertex up to 4)
  const vNames = new Array(nV * 4).fill(null), vW = new Float32Array(nV * 4);
  if (rigMode === 'template' || rigMode === 'mapped') {
    for (let i = 0; i < nV * 4; i++) { const ji = model.jn[i]; if (ji < 0 || model.jw[i] <= 0) continue; vNames[i] = resolveJoint(ji) || 'root'; vW[i] = model.jw[i]; }
    if (rigMode === 'mapped') retarget(A, joints, P, N, model);
  } else {
    // unrigged (or rigged to a skeleton we can't match): copy the rigging of the game part it replaces
    const tris = []; for (const g of model.groups) for (let t = 0; t + 2 < g.indices.length; t += 3) tris.push(g.indices[t], g.indices[t + 1], g.indices[t + 2]);
    if (cfg.rig !== 'bones' && (yield* part01(transferSteps(A, part, P, tris, vNames, vW, { glue: armFix && cfg.waist && cfg.reach !== false ? cfg.waist : null }), 0.04, 0.92))) rigMode = 'transfer';
    else yield* part01(autoRigSteps(A, part, P, vNames, vW), 0.04, 0.92);
  }
  // ---- restrict to this part's bone list
  const idxOf = new Map(part.boneNames.map((n, i) => [n, i]));
  const fallback = idxOf.has('root') ? idxOf.get('root') : 0;
  const toIdx = (name) => { for (let n = name; n; n = A.skel.get(n) && A.skel.get(n).parent) if (idxOf.has(n)) return idxOf.get(n); return fallback; };
  const J = new Float32Array(nV * 4), W = new Float32Array(nV * 4);
  for (let i = 0; i < nV; i++) {
    if (!(i & 1023)) yield 0.92 + 0.08 * i / nV;
    const acc = new Map();
    for (let k = 0; k < 4; k++) { const nm = vNames[i * 4 + k]; if (!nm || vW[i * 4 + k] <= 0) continue; const b = toIdx(nm); acc.set(b, (acc.get(b) || 0) + vW[i * 4 + k]); }
    if (!acc.size) acc.set(fallback, 1);
    const top = [...acc.entries()].sort((a, b) => b[1] - a[1]).slice(0, 4); const sum = top.reduce((a, e) => a + e[1], 0) || 1;
    top.forEach(([b, w], k) => { J[i * 4 + k] = b; W[i * 4 + k] = w / sum; });
  }
  // single-influence parts (no weight channel) keep only the strongest bone
  // ---- groups: one per material (winding flipped)
  const groups = model.groups.map(g => { const a = new Uint32Array(g.indices.length); for (let i = 0; i + 2 < a.length; i += 3) { a[i] = g.indices[i]; a[i + 1] = g.indices[i + 2]; a[i + 2] = g.indices[i + 1]; } return { mat: g.mat, indices: a }; });
  const Nf = new Float32Array(nV * 3); for (let i = 0; i < nV; i++) { const n = V.norm([N[i * 3], N[i * 3 + 1], N[i * 3 + 2]]); Nf.set(n, i * 3); }
  return { geo: { positions: Float32Array.from(P), normals: Nf, uvs: UV, joints: J, weights: W, groups: groups.map(g => g.indices) }, groups, rigMode, autoFit, frame, armFix, equip: equipInfo, reach, glued: !!(armFix && cfg.waist && cfg.reach !== false) };
}
// Re-pose a mapped skeleton (e.g. Mixamo A-pose) into the Shredsauce rest pose (T-pose)
function retarget(A, joints, P, N, model) {
  const nJ = joints.length, Rw = new Array(nJ), newPos = new Array(nJ), done = new Array(nJ).fill(false);
  const children = joints.map(() => []); joints.forEach((j, i) => { if (j.parent >= 0) children[j.parent].push(i); });
  const tpos = n => A.skel.get(n) && A.skel.get(n).pos;
  const isDesc = (a, b) => { for (let n = A.skel.get(a) && A.skel.get(a).parent; n; n = A.skel.get(n) && A.skel.get(n).parent) if (n === b) return true; return false; };
  const aimChild = (i) => {
    const q = [...children[i]];
    while (q.length) { const c = q.shift(); const tc = joints[c].target; if (tc && tc !== joints[i].target && isDesc(tc, joints[i].target)) return c; q.push(...children[c]); }
    return -1;
  };
  const visit = (i) => {
    if (done[i]) return; const p = joints[i].parent; if (p >= 0) visit(p);
    const Rp = p >= 0 ? Rw[p] : R3.I();
    newPos[i] = p >= 0 ? V.add(newPos[p], R3.apply(Rp, V.sub(joints[i].pos, joints[p].pos))) : joints[i].pos;
    let Ri = Rp; const tg = joints[i].target;
    if (tg && LIMB_RE.test(tg) && tpos(tg)) {
      const c = aimChild(i);
      if (c >= 0 && tpos(joints[c].target)) {
        const src = R3.apply(Rp, V.sub(joints[c].pos, joints[i].pos)), dst = V.sub(tpos(joints[c].target), tpos(tg));
        if (V.len(src) > 1e-6 && V.len(dst) > 1e-6) Ri = R3.mul(R3.fromTo(src, dst), Rp);
      }
    }
    Rw[i] = Ri; done[i] = true;
  };
  for (let i = 0; i < nJ; i++) visit(i);
  const nV = P.length / 3;
  for (let v = 0; v < nV; v++) {
    let p = [0, 0, 0], n = [0, 0, 0], ws = 0; const x = [P[v * 3], P[v * 3 + 1], P[v * 3 + 2]], nx = [N[v * 3], N[v * 3 + 1], N[v * 3 + 2]];
    for (let k = 0; k < 4; k++) {
      const j = model.jn[v * 4 + k], w = model.jw[v * 4 + k]; if (j < 0 || w <= 0) continue;
      p = V.add(p, V.scale(V.add(newPos[j], R3.apply(Rw[j], V.sub(x, joints[j].pos))), w)); n = V.add(n, V.scale(R3.apply(Rw[j], nx), w)); ws += w;
    }
    if (ws > 0) { P.set(V.scale(p, 1 / ws), v * 3); N.set(n, v * 3); }
  }
}
// Static model: weight each vertex to the nearest bone segment(s)
function* autoRigSteps(A, part, P, vNames, vW) {
  const segs = [];
  for (const b of A.skel.values()) {
    if (/pole|tech|binding|ski|snowboard|scooter|heelpiece/.test(b.name)) continue;
    const kids = [...A.skel.values()].filter(c => c.parent === b.name && !/pole|tech|binding|ski|snowboard|scooter|heelpiece/.test(c.name));
    if (!kids.length) {
      // leaf bone (head, fingertips, toes): extend it along its parent direction so it owns the volume past the joint
      const par = b.parent && A.skel.get(b.parent);
      const d = par ? V.sub(b.pos, par.pos) : [0, 0, 0];
      const ext = !par ? b.pos : /head/.test(b.name) ? V.add(b.pos, V.scale(V.norm(d), 0.22)) : V.add(b.pos, V.scale(d, 0.6));
      segs.push({ owner: b.name, a: b.pos, b: ext });
    }
    for (const c of kids) segs.push({ owner: b.name, a: b.pos, b: c.pos });
  }
  const nV = P.length / 3;
  for (let i = 0; i < nV; i++) {
    if (!(i & 255)) yield i / nV;
    const x = [P[i * 3], P[i * 3 + 1], P[i * 3 + 2]]; const best = new Map();
    for (const s of segs) {
      const ab = V.sub(s.b, s.a), l2 = V.dot(ab, ab); let tt = l2 > 0 ? V.dot(V.sub(x, s.a), ab) / l2 : 0; tt = Math.max(0, Math.min(1, tt));
      const d = V.len(V.sub(x, V.add(s.a, V.scale(ab, tt))));
      if (!best.has(s.owner) || d < best.get(s.owner)) best.set(s.owner, d);
    }
    const top = [...best.entries()].sort((a, b) => a[1] - b[1]).slice(0, 2);
    const d0 = Math.max(top[0][1], 1e-4);
    if (top.length > 1 && top[1][1] < d0 * 1.6) {
      const w0 = 1 / Math.pow(d0, 4), w1 = 1 / Math.pow(Math.max(top[1][1], 1e-4), 4);
      vNames[i * 4] = top[0][0]; vW[i * 4] = w0 / (w0 + w1); vNames[i * 4 + 1] = top[1][0]; vW[i * 4 + 1] = w1 / (w0 + w1);
    } else { vNames[i * 4] = top[0][0]; vW[i * 4] = 1; }
  }
}

/* =========================================================== textures (canvas) */
async function decodeImage(bytes, mime) {
  const bmp = await createImageBitmap(new Blob([bytes], { type: mime || 'image/png' }));
  return bmp;
}
const pow2 = (n, max) => { let p = 1; while (p < n && p < max) p *= 2; return p; };
/* ---- texture packing: several images/colors into one texture, remapping UVs ---- */
// entry: {src: ImageBitmap|OffscreenCanvas|null, color:[r,g,b,a], verts:Set<int>}
// a picture with a colour over it, as Blender (and glTF) mean it: the picture is turned into real light, multiplied, and turned back.
// See-through spots show the colour itself. Kept with the entry: a repeating picture is drawn many times
const toLight = c => c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4), fromLight = c => c <= 0.0031308 ? c * 12.92 : 1.055 * Math.pow(c, 1 / 2.4) - 0.055;
function tinted(e, col) {
  if (e._tint) return e._tint;
  const k = Math.min(1, 2048 / Math.max(e.src.width, e.src.height)), w = Math.max(1, Math.round(e.src.width * k)), h = Math.max(1, Math.round(e.src.height * k));
  const cv = new OffscreenCanvas(w, h), g = cv.getContext('2d', { willReadFrequently: true }); g.drawImage(e.src, 0, 0, w, h);
  const id = g.getImageData(0, 0, w, h), d = id.data, f = [0, 1, 2].map(i => Math.max(0, Math.min(1, +col[i] || 0)));
  const [R, G, B] = f.map(c => Uint8Array.from({ length: 256 }, (_, v) => Math.round(fromLight(toLight(v / 255) * c) * 255)));
  for (let i = 0; i < d.length; i += 4) { d[i] = R[d[i]]; d[i + 1] = G[d[i + 1]]; d[i + 2] = B[d[i + 2]]; }
  g.putImageData(id, 0, 0); g.globalCompositeOperation = 'destination-over'; g.fillStyle = `rgb(${f.map(c => Math.round(fromLight(c) * 255))})`; g.fillRect(0, 0, w, h);
  Object.defineProperty(e, '_tint', { value: cv, configurable: true }); return cv;   // (not copied along when an entry is copied with another picture)
}
function drawEntry(ctx, e, x, y, w, h) {
  const col = e.color || [1, 1, 1, 1];
  if (e.src) ctx.drawImage(col.slice(0, 3).some(c => c < 0.999) ? tinted(e, col) : e.src, x, y, w, h);
  else { ctx.fillStyle = `rgb(${Math.round(Math.pow(col[0], 1 / 2.2) * 255)},${Math.round(Math.pow(col[1], 1 / 2.2) * 255)},${Math.round(Math.pow(col[2], 1 / 2.2) * 255)})`; ctx.fillRect(x, y, w, h); }
}
// uvs are Unity-space (v up); canvas is top-down
function packAtlas(entries, uvs) {
  if (entries.length === 1) {
    const e = entries[0], n = e.src ? pow2(Math.max(e.src.width, e.src.height), 2048) : 64;
    const cv = new OffscreenCanvas(n, n); drawEntry(cv.getContext('2d'), e, 0, 0, n, n); cv.rects = [{ x: 0, y: 0, w: n, h: n }]; return cv;
  }
  const grid = Math.ceil(Math.sqrt(entries.length));
  // a texture spot outside 0..1 means the picture repeats: shift it back, and draw the picture as often as the model repeats it (up to 8 times)
  const rep = entries.map(e => {
    let u0 = 0, v0 = 0, nu = 1, nv = 1; if (!e.src || e.original) return [0, 0, 1, 1];
    let a = Infinity, b = -Infinity, c = Infinity, d = -Infinity; for (const vi of e.verts) { const u = uvs[vi * 2], v = 1 - uvs[vi * 2 + 1]; if (u < a) a = u; if (u > b) b = u; if (v < c) c = v; if (v > d) d = v; }
    if (a < -0.01 || b > 1.01) { u0 = Math.floor(a + 1e-3); nu = Math.max(1, Math.min(8, Math.ceil(b - 1e-3) - u0)); } if (c < -0.01 || d > 1.01) { v0 = Math.floor(c + 1e-3); nv = Math.max(1, Math.min(8, Math.ceil(d - 1e-3) - v0)); }
    return [u0, v0, nu, nv].every(Number.isFinite) ? [u0, v0, nu, nv] : [0, 0, 1, 1];
  });
  const nat = Math.max(...entries.map((e, i) => e.src ? Math.max(e.src.width * rep[i][2], e.src.height * rep[i][3]) : 64));   // (room for the repeats, or they'd come out blurry)
  const size = Math.min(2048, pow2(pow2(nat, 1024) * grid, 2048)), cell = size / grid, pad = 2;
  const cv = new OffscreenCanvas(size, size), ctx = cv.getContext('2d');
  ctx.fillStyle = '#bbbbbb'; ctx.fillRect(0, 0, size, size);
  cv.rects = [];
  entries.forEach((e, ci) => {
    const cx = (ci % grid) * cell, cy = Math.floor(ci / grid) * cell;
    const [u0, v0, nu, nv] = rep[ci];
    for (let i = 0; i < nu; i++) for (let j = 0; j < nv; j++) drawEntry(ctx, e, cx + i * cell / nu, cy + j * cell / nv, cell / nu, cell / nv);
    cv.rects.push({ x: cx + pad, y: cy + pad, w: cell - 2 * pad, h: cell - 2 * pad });
    for (const vi of e.verts) {
      const u = Math.min(1, Math.max(0, (uvs[vi * 2] - u0) / nu)), vt = Math.min(1, Math.max(0, (1 - uvs[vi * 2 + 1] - v0) / nv));
      uvs[vi * 2] = (cx + pad + u * (cell - 2 * pad)) / size; uvs[vi * 2 + 1] = 1 - (cy + pad + vt * (cell - 2 * pad)) / size;
    }
  });
  return cv;
}
// One entry per distinct material of a model. groups: [{mat, indices}] ; offset: index of the model's first vertex in the merged mesh
const decoded = new WeakMap();   // image -> decoded bitmap, so rebuilding a model doesn't decode its textures again
async function modelEntries(model, groups, offset = 0) {
  const keyOf = m => { const mt = model.materials[m]; return mt ? (mt.image === null || mt.image === undefined ? 'c' : 'i' + mt.image) + ':' + mt.color.join(',') : 'none'; };
  const byKey = new Map(), bitmaps = {};
  for (const g of groups) {
    const key = keyOf(g.mat);
    if (!byKey.has(key)) {
      const mt = model.materials[g.mat]; let src = null;
      if (mt && mt.image !== null && mt.image !== undefined && model.images[mt.image]) {
        if (!(mt.image in bitmaps)) {
          const im = model.images[mt.image];
          if (decoded.has(im)) bitmaps[mt.image] = decoded.get(im);
          else { try { bitmaps[mt.image] = await decodeImage(im.bytes, im.mime); } catch (e) { bitmaps[mt.image] = null; (model.notes = model.notes || []).push('one of its textures couldn\'t be read: save it as PNG or JPG'); } decoded.set(im, bitmaps[mt.image]); }
        }
        src = bitmaps[mt.image];
      }
      byKey.set(key, { src, color: mt ? mt.color : [0.75, 0.75, 0.75, 1], verts: new Set() });
    }
    const e = byKey.get(key); for (const i of g.indices) e.verts.add(i + offset);
  }
  return [...byKey.values()];
}
async function imageFileToCanvas(bytes, mime) {
  const bm = await decodeImage(bytes, mime).catch(e => { throw e && e.name === 'InvalidStateError' ? new Error('that picture can\'t be read, save it as PNG or JPG') : e; }); const w = pow2(bm.width, 2048), h = pow2(bm.height, 2048);
  const cv = new OffscreenCanvas(w, h); cv.getContext('2d').drawImage(bm, 0, 0, w, h); return cv;
}
function texToCanvas(t) {
  const img = t && decodeTex(t); if (!img) return null;
  const cv = new OffscreenCanvas(img.w, img.h); cv.getContext('2d').putImageData(new ImageData(img.data, img.w, img.h), 0, 0); return cv;
}
// canvas (top-down) -> RGBA mip chain, rows bottom-up as Unity expects
function canvasToMips(cv) {
  const mips = []; let w = cv.width, h = cv.height, src = cv;
  for (;;) {
    const c = new OffscreenCanvas(w, h), x = c.getContext('2d'); x.imageSmoothingQuality = 'high'; x.drawImage(src, 0, 0, w, h);
    const d = x.getImageData(0, 0, w, h).data, out = new Uint8Array(w * h * 4), row = w * 4;
    for (let y = 0; y < h; y++) out.set(d.subarray((h - 1 - y) * row, (h - y) * row), y * row);
    mips.push({ w, h, data: out }); if (w === 1 && h === 1) break;
    src = c; w = Math.max(1, w >> 1); h = Math.max(1, h >> 1);
  }
  return mips;
}

/* =========================================================== accessories (attach a model to a bone) */
const ACC_BONES = { back: ['upper_back', 'mid_back', 'shoulder_root'], head: ['head', 'neck'], left_hand: ['left_hand', 'left_wrist'], right_hand: ['right_hand', 'right_wrist'], hips: ['root', 'lower_back'] };
const ACC_SIZE = { back: 0.55, head: 0.32, left_hand: 0.4, right_hand: 0.4, hips: 0.4 };
// rider axes in Unity mesh space: lat = rider's left, up, back = direction the rider's back faces
function riderFrame(A) {
  if (A._riderFrame) return A._riderFrame;
  const f = targetFrame(A); let back = V.norm(V.cross(f.lat, f.up));
  const head = A.skel.get('head'), face = A.parts.find(p => /^(goggles|lens|eyes)$/.test(p.name));
  if (head && face) {
    const P = decodeMesh(face.mesh).positions; let c = [0, 0, 0]; const n = P.length / 3;
    for (let i = 0; i < n; i++) c = V.add(c, [P[i * 3], P[i * 3 + 1], P[i * 3 + 2]]);
    if (V.dot(V.sub(V.scale(c, 1 / n), head.pos), back) > 0) back = V.scale(back, -1);
  }
  return (A._riderFrame = { lat: f.lat, up: f.up, back });
}
function accessoryHost(A) {
  const rp = riderParts(A);
  return rp.find(p => p.id === 'body_head') || rp.slice().sort((a, b) => b.boneNames.length - a.boneNames.length)[0];
}
function boneIndexFor(A, part, name) {
  const idxOf = new Map(part.boneNames.map((n, i) => [n, i]));
  for (let n = name; n; n = A.skel.get(n) && A.skel.get(n).parent) if (idxOf.has(n)) return idxOf.get(n);
  return idxOf.has('root') ? idxOf.get('root') : 0;
}
/*
 * acc: {bone:'back'|'head'|'left_hand'|'right_hand'|'hips', cfg:{size, up, out, side (meters), yaw, pitch (deg)}}
 * Returns Unity-space geometry rigidly skinned to the chosen bone of `host`.
 */
const prepareAccessory = (...a) => drain(accSteps(...a));
function* accSteps(A, host, model, acc) {
  const where = ACC_BONES[acc.bone] ? acc.bone : 'back', cfg = acc.cfg || {}, fr = riderFrame(A);
  const nV = model.positions.length / 3;
  const P = new Float64Array(nV * 3), N = new Float64Array(nV * 3), UV = new Float32Array(nV * 2);
  for (let i = 0; i < nV; i++) {
    P[i * 3] = -model.positions[i * 3]; P[i * 3 + 1] = model.positions[i * 3 + 1]; P[i * 3 + 2] = model.positions[i * 3 + 2];
    N[i * 3] = -model.normals[i * 3]; N[i * 3 + 1] = model.normals[i * 3 + 1]; N[i * 3 + 2] = model.normals[i * 3 + 2];
    UV[i * 2] = model.uvs[i * 2]; UV[i * 2 + 1] = 1 - model.uvs[i * 2 + 1];
  }
  // model convention (glTF): +Y up, front +Z, its left +X  ->  rider: up, front (-back), left (lat)
  const sLat = [-1, 0, 0], sUp = [0, 1, 0];
  let R = R3.mul(R3.fromCols(fr.lat, fr.up, V.cross(fr.lat, fr.up)), R3.T(R3.fromCols(sLat, sUp, V.cross(sLat, sUp))));
  if (cfg.pitch) R = R3.mul(R3.axisAngle(fr.lat, cfg.pitch * Math.PI / 180), R);
  if (cfg.yaw) R = R3.mul(R3.axisAngle(fr.up, cfg.yaw * Math.PI / 180), R);
  if (cfg.roll) R = R3.mul(R3.axisAngle(fr.back, cfg.roll * Math.PI / 180), R);
  for (let i = 0; i < nV; i++) { P.set(R3.apply(R, [P[i * 3], P[i * 3 + 1], P[i * 3 + 2]]), i * 3); N.set(R3.apply(R, [N[i * 3], N[i * 3 + 1], N[i * 3 + 2]]), i * 3); }
  const ax = [fr.lat, fr.up, fr.back];
  const bounds = () => { const mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity]; for (let i = 0; i < nV; i++) for (let a = 0; a < 3; a++) { const v = ax[a][0] * P[i * 3] + ax[a][1] * P[i * 3 + 1] + ax[a][2] * P[i * 3 + 2]; if (v < mn[a]) mn[a] = v; if (v > mx[a]) mx[a] = v; } return { mn, mx }; };
  let b = bounds(); const maxDim = Math.max(b.mx[0] - b.mn[0], b.mx[1] - b.mn[1], b.mx[2] - b.mn[2]) || 1;
  const s = ACC_SIZE[where] * (cfg.size || 1) / maxDim;
  for (let i = 0; i < nV * 3; i++) P[i] *= s;
  b = bounds();
  const boneName = ACC_BONES[where].find(n => A.skel.has(n)) || 'root';
  const bp = A.skel.has(boneName) ? A.skel.get(boneName).pos : [0, 1, 0], pr = p => ax.map(a => V.dot(a, p)), bq = pr(bp);
  const RP = riderPositions(A);
  const near = (fn) => { let best = -Infinity; for (let i = 0; i < RP.length; i += 3) { const q = pr([RP[i], RP[i + 1], RP[i + 2]]); const v = fn(q); if (v !== null && v > best) best = v; } return best; };
  // where the model's reference point should go, in [lat, up, back] coordinates, and which model point that is
  let want, have;
  const ctr = a => (b.mn[a] + b.mx[a]) / 2;
  if (where === 'back' || where === 'hips') {
    const surf = near(q => Math.abs(q[1] - bq[1]) < 0.25 && Math.abs(q[0] - bq[0]) < 0.3 ? q[2] : null);
    want = [bq[0], bq[1] - (where === 'back' ? 0.08 : 0), (isFinite(surf) ? surf : bq[2] + 0.15) - 0.02];
    have = [ctr(0), ctr(1), b.mn[2]];
  } else if (where === 'head') {
    const top = near(q => Math.abs(q[0] - bq[0]) < 0.25 && Math.abs(q[2] - bq[2]) < 0.25 && q[1] > bq[1] ? q[1] : null);
    want = [bq[0], (isFinite(top) ? top : bq[1] + 0.25) - 0.04, bq[2]];
    have = [ctr(0), b.mn[1], ctr(2)];
  } else { want = bq.slice(); have = [ctr(0), ctr(1), ctr(2)]; }
  want[0] += cfg.side || 0; want[1] += cfg.up || 0; want[2] += cfg.out || 0;
  let t = [0, 0, 0]; for (let a = 0; a < 3; a++) t = V.add(t, V.scale(ax[a], want[a] - have[a]));
  for (let i = 0; i < nV; i++) { P[i * 3] += t[0]; P[i * 3 + 1] += t[1]; P[i * 3 + 2] += t[2]; }
  const bi = boneIndexFor(A, host, boneName);
  const J = new Float32Array(nV * 4), W = new Float32Array(nV * 4); for (let i = 0; i < nV; i++) { J[i * 4] = bi; W[i * 4] = 1; }
  if (acc.follow) {   // follow the body: each point bends with the closest spot on the rider (knee pads, armbands, harnesses)
    const tris = []; for (const g of model.groups) for (let t = 0; t + 2 < g.indices.length; t += 3) tris.push(g.indices[t], g.indices[t + 1], g.indices[t + 2]);
    const vNames = new Array(nV * 4).fill(null), vW = new Float32Array(nV * 4);
    const at = acc.xf && !isIdentityXf(acc.xf) ? applyXf({ positions: Float32Array.from(P), normals: null }, acc.xf).positions : P;   // (where you moved it to)
    if (yield* part01(transferSteps(A, host, at, tris, vNames, vW, { smooth: 3 }), 0.05, 0.92)) for (let i = 0; i < nV; i++) {
      if (!(i & 1023)) yield 0.92 + 0.08 * i / nV;
      const m = new Map(); for (let k = 0; k < 4; k++) if (vNames[i * 4 + k] && vW[i * 4 + k] > 0) { const b2 = boneIndexFor(A, host, vNames[i * 4 + k]); m.set(b2, (m.get(b2) || 0) + vW[i * 4 + k]); }
      const top = [...m.entries()].sort((x, y) => y[1] - x[1]).slice(0, 4), sum = top.reduce((a2, e) => a2 + e[1], 0) || 1;
      for (let k = 0; k < 4; k++) { J[i * 4 + k] = top[k] ? top[k][0] : 0; W[i * 4 + k] = top[k] ? top[k][1] / sum : 0; }
    }
  }
  const Nf = new Float32Array(nV * 3); for (let i = 0; i < nV; i++) Nf.set(V.norm([N[i * 3], N[i * 3 + 1], N[i * 3 + 2]]), i * 3);
  const groups = model.groups.map(g => { const a = new Uint32Array(g.indices.length); for (let i = 0; i + 2 < a.length; i += 3) { a[i] = g.indices[i]; a[i + 1] = g.indices[i + 2]; a[i + 2] = g.indices[i + 1]; } return { mat: g.mat, indices: a }; });
  return { positions: Float32Array.from(P), normals: Nf, uvs: UV, joints: J, weights: W, groups, bone: boneName };
}
function mergeGeo(a, b) {
  if (!a) return { geo: { positions: b.positions, normals: b.normals, uvs: b.uvs, joints: b.joints, weights: b.weights, groups: b.groups.map(g => g.indices || g) }, offset: 0 };
  const n = a.positions.length / 3, cat = (x, y) => { const o = new Float32Array(x.length + y.length); o.set(x); o.set(y, x.length); return o; };
  const groups = a.groups.slice(); for (const g of b.groups) { const src = g.indices || g, s = new Uint32Array(src.length); for (let i = 0; i < src.length; i++) s[i] = src[i] + n; groups.push(s); }
  return { geo: { positions: cat(a.positions, b.positions), normals: cat(a.normals, b.normals), uvs: cat(a.uvs, b.uvs), joints: cat(a.joints, b.joints), weights: cat(a.weights, b.weights), groups }, offset: n };
}
// SkinnedMeshRenderer bounds: enlarge so bigger custom models aren't culled
function smrWithBigBounds(part) {
  const o = part.smrObj, b = part.sf.u8.slice(o.start, o.start + o.size), dv = new DataView(b.buffer), off = part.smrAabb - o.start;
  for (let k = 0; k < 3; k++) dv.setFloat32(off + 12 + k * 4, Math.max(dv.getFloat32(off + 12 + k * 4, part.sf.le), 2.5), part.sf.le);
  return b;
}

/* =========================================================== long jobs, off the page
   Fitting a detailed model (looking up the nearest bit of the rider for every point) takes seconds. It runs in a worker: a
   second thread, started with this same code, so the page and the game keep moving. Where a worker can't start, the same
   steps run here a few milliseconds at a time. Same code, same numbers, same result either way. */
const BIG = 300000;     // triangles: from here on it's worth asking first
const HEAVY = 3000;     // points: a smaller model is done on the spot
const inside = !window.document, NativeWorker = window.Worker, STALE = new Error('changed meanwhile'), NOWORKER = new Error('no worker');
// a breather for the page (not a timer: those slow down to once a second in a hidden tab)
const breath = () => new Promise(r => { const c = new window.MessageChannel(); c.port1.onmessage = () => { c.port1.close(); r(); }; c.port2.postMessage(0); });
async function sliced(g, ms, tell, stale) {
  for (let t = performance.now(); ;) {
    const r = g.next(); if (r.done) return r.value; if (performance.now() - t < ms) continue;
    if (tell) tell(r.value); await breath(); if (stale && stale()) { g.return(); throw STALE; } t = performance.now();
  }
}
const STEPS = {
  slot: (A, q) => slotSteps(A, q.part, q.model, q.cfg),
  acc: (A, q) => accSteps(A, q.part, q.model, q.acc),
  belt: (A, q) => beltSteps(A, q.part, q.model, q.acc, q.waist),
};
const buffersOf = r => { const s = new Set(), go = (x, d) => { if (!x || typeof x !== 'object' || d > 4) return; if (ArrayBuffer.isView(x)) s.add(x.buffer); else for (const v of x instanceof Map || x instanceof Set ? x.values() : Object.values(x)) go(v, d + 1); }; go(r, 0); return [...s]; };
/* ---- the page's side ---- */
let wk = null, wkOff = false, wkRest = 0, jobN = 0, riderN = 0; const jobs = new Map();
function endWorker(why) {
  const w = wk; wk = null; clearTimeout(wkRest); if (w) w.then(x => x && x.terminate());
  for (const j of [...jobs.values()]) j.no(why || NOWORKER); jobs.clear();
}
function worker() {   // a running worker, or null
  if (wkOff || inside || !NativeWorker) return Promise.resolve(null);
  return wk || (wk = new Promise(ok => {
    let w = null, t = 0, url = '';
    const no = off => { clearTimeout(t); if (url) URL.revokeObjectURL(url); if (off && !wkOff) { wkOff = true; console.info('[ReSauce] no background worker here: fitting in small steps instead'); } if (w) w.terminate(); ok(null); endWorker(); };
    try {
      url = URL.createObjectURL(new Blob(['self.window = self; (' + ssmCore + ')(self);'], { type: 'text/javascript' })); w = new NativeWorker(url);
      w.riders = new WeakMap(); w.onerror = e => { if (e.preventDefault) e.preventDefault(); no(true); };
      w.onmessage = ({ data: d }) => {
        if (d.ready) { clearTimeout(t); URL.revokeObjectURL(url); url = ''; return ok(w); }
        if (d.warn) return console.warn(...d.warn);
        const j = jobs.get(d.id); if (!j) return;
        if (d.p !== undefined) { if (j.stale && j.stale()) { jobs.delete(d.id); w.postMessage({ stop: d.id }); j.no(STALE); } else if (j.tell) j.tell(d.p); return; }
        jobs.delete(d.id); if (!jobs.size) { clearTimeout(wkRest); wkRest = setTimeout(() => { if (!jobs.size) endWorker(); }, 45000); }   // (its memory goes back when it has nothing to do)
        if (d.err) { const e = new Error(d.err.message); if (d.err.name !== 'Error') e.name = d.err.name; j.no(e); } else j.ok(d.r);
      };
      t = setTimeout(() => no(false), 10000);   // (a very busy moment, like the game starting: do without this time)
    } catch (e) { no(true); }
  }));
}
// what the fitting reads of the rider: names, bones and meshes, not the whole game file
const riderOnly = A => ({ skel: A.skel, parts: A.parts.map(({ name, id, boneNames, mesh: m }) => ({ name, id, boneNames, mesh: { name: m.name, vertexCount: m.vertexCount, channels: m.channels, vertexData: m.vertexData, bindPoses: m.bindPoses, indexFormat: m.indexFormat, indexBuffer: m.indexBuffer, subMeshes: m.subMeshes } })) });
async function away(op, A, q, move, tell, stale) {
  const w = await worker(); if (!w) throw NOWORKER; clearTimeout(wkRest);
  const id = ++jobN, d = { id, op, q }; if (A) { d.a = w.riders.get(A); if (!d.a) { w.riders.set(A, d.a = ++riderN); d.A = riderOnly(A); } }
  return new Promise((ok, no) => { jobs.set(id, { ok, no, tell, stale }); try { w.postMessage(d, move || []); } catch (e) { jobs.delete(id); if (A) w.riders.delete(A); no(NOWORKER); } });
}
const shape = m => ({ positions: m.positions, normals: m.normals, uvs: m.uvs, jn: m.jn, jw: m.jw, groups: m.groups, joints: m.joints, skinned: m.skinned });
const withWaist = (o, f) => o && o.waist ? Object.assign({}, o, { waist: f(o.waist) }) : o;
const packWaist = w => ({ part: w.part.id, y: w.y, hx: w.hx, hz: w.hz, geo: w.geo && { positions: w.geo.positions, joints: w.geo.joints, weights: w.geo.weights, groups: w.geo.groups } });
// fit a model: on the spot when it's small, else in the worker. log('Fitting the hoodie… 40%'); stale() true: the settings changed, stop (throws STALE)
async function fit(op, A, q, what, log, stale) {
  if (q.model.positions.length / 3 < HEAVY) return drain(STEPS[op](A, q));
  let last = -5; const tell = f => { const p = Math.min(99, Math.floor(f * 100)); if (p >= last + 5) { last = p; log('Fitting ' + what + '… ' + p + '%'); } }; tell(0);
  try { return await away(op, A, Object.assign({}, withWaist(q, packWaist), { part: q.part.id, model: shape(q.model), cfg: withWaist(q.cfg, packWaist) }), null, tell, stale); }
  catch (e) { if (e !== NOWORKER) throw e; }
  return sliced(STEPS[op](A, q), 10, tell, stale);
}
/* ---- the worker's side ---- */
if (inside) {
  const riders = new Map(), stopped = new Set(); console.warn = (...a) => window.postMessage({ warn: a.map(x => x && x.message ? x.message : String(x)) });
  window.onmessage = async ({ data: d }) => {
    if (d.stop) { stopped.add(d.stop); return; }
    try {
      if (d.A) riders.set(d.a, d.A);
      const A = riders.get(d.a), part = id => A.parts.find(p => p.id === id), q = d.q, back = w => Object.assign({}, w, { part: part(w.part) }); let r;
      if (d.op === 'load') { r = await loadHere(q.name, q.data, q.extras); for (const m of r.materials) delete m.uv; }   // (a function: only needed while reading)
      else if (d.op === 'clip') r = findClip(q.data, q.name);
      else r = await sliced(STEPS[d.op](A, Object.assign({}, withWaist(q, back), { part: part(q.part), cfg: withWaist(q.cfg, back) })), 60, p => window.postMessage({ id: d.id, p }), () => stopped.delete(d.id));
      window.postMessage({ id: d.id, r }, buffersOf(r));
    } catch (e) { if (e !== STALE) window.postMessage({ id: d.id, err: { message: String(e && e.message || e), name: e && e.name || 'Error' } }); }
  };
  window.postMessage({ ready: true });
}
// how many triangles a model file has, from its table of contents: quick, before anything is read or fitted. 0: can't tell
function triangles(name, data) {
  try {
    const u8 = new Uint8Array(data), dv = new DataView(u8.buffer); let json = null, n = 0;
    if (/\.obj$/i.test(name)) {
      for (let i = 0; i < u8.length; i++) {   // lines "f a b c d…": corners minus two
        while (u8[i] === 32 || u8[i] === 9 || u8[i] === 13) i++;
        if (u8[i] === 102 && (u8[i + 1] === 32 || u8[i + 1] === 9)) { let c = 0, gap = true; for (i++; i < u8.length && u8[i] !== 10; i++) { const s = u8[i] === 32 || u8[i] === 9 || u8[i] === 13; if (!s && gap) c++; gap = s; } if (c > 2) n += c - 2; }
        else while (i < u8.length && u8[i] !== 10) i++;
      }
      return n;
    }
    if (dv.getUint32(0, true) === 0x46546C67) json = JSON.parse(TD.decode(u8.subarray(20, 20 + dv.getUint32(12, true)))); else if (/\.gltf$/i.test(name) || u8[0] === 0x7b) json = JSON.parse(TD.decode(u8));
    const of = (json.meshes || []).map(m => m.primitives.reduce((a, p) => { const k = json.accessors[p.indices !== undefined ? p.indices : p.attributes.POSITION].count, mode = p.mode === undefined ? 4 : p.mode; return a + (mode === 4 ? Math.floor(k / 3) : mode > 4 ? Math.max(0, k - 2) : 0); }, 0));
    for (const nd of json.nodes || []) if (nd.mesh !== undefined) n += of[nd.mesh] || 0;
    return n;
  } catch (e) { return 0; }
}
// the same for the files you picked or dropped (the model among them)
async function trianglesOf(files) { const f = [...files].find(x => MODEL_EXT.test(x.name)); return f ? triangles(f.name, f.data || await f.arrayBuffer()) : 0; }
// one of the game's recordings by name, as a playable file (a copy), or null if this version of the game has none by that name
function findClip(data, name) {
  const files = readWebData(data), b = readBundle(files.find(f => f.name === 'data.unity3d').data), res = {}; for (const f of files) res[f.name] = f.data; for (const n of b.nodes) if (!(n.name in res)) res[n.name] = n.data;
  for (const n of b.nodes) {
    let sf; try { sf = readSF(n.data, n.name); } catch (e) { continue; }
    for (const o of sf.objs) {
      if (o.classId !== 83 || objName(sf, o) !== name) continue;
      const u = sf.u8.subarray(o.start, o.start + o.size), dv = new DataView(u.buffer, u.byteOffset, u.length), nl = dv.getInt32(0, true);
      for (let p = (4 + nl + 3) & ~3; p < u.length - 8; p += 4) { const l = dv.getInt32(p, true); if (!(l > 5 && l < 120 && p + 4 + l <= u.length)) continue; const src = TD.decode(u.subarray(p + 4, p + 4 + l)); if (!/\.resource$/.test(src)) continue;
        const q = (p + 4 + l + 3) & ~3, off = Number(dv.getBigUint64(q, true)), size = Number(dv.getBigUint64(q + 8, true)), key = Object.keys(res).find(k => src.endsWith(k)); return key ? res[key].slice(off, off + size) : null; }
    }
  }
  return null;
}
async function clip(data, name) { const u = new Uint8Array(data); await worker(); try { return await away('clip', null, { data: u, name }, wk ? [u.buffer] : []); } catch (e) { if (e !== NOWORKER || !u.length) throw e; } await breath(); return findClip(u, name); }

/* =========================================================== apply a recipe */
/*
 * recipe: {
 *   parts: { [partId]: { mode:'replace'|'hide', model:fileId, extras:[fileId], texture:fileId?, cfg:{...} } },
 *   accessories: [ { model:fileId, extras:[fileId], texture:fileId?, bone:'back'|..., cfg:{...} } ]
 * }
 * getFile(id) -> {name, type, data:ArrayBuffer}
 */
const modelCache = new Map();
async function loadFromStore(getFile, mainId, extraIds = []) {
  const key = mainId + '|' + (extraIds || []).join(',');
  if (modelCache.has(key)) return modelCache.get(key);
  const p = loadFromStoreRaw(getFile, mainId, extraIds); modelCache.set(key, p);
  if (modelCache.size > 8) modelCache.delete(modelCache.keys().next().value);
  p.catch(() => modelCache.delete(key));
  return p;
}
async function loadFromStoreRaw(getFile, mainId, extraIds = []) {
  const f = await getFile(mainId); if (!f) throw new Error('model file missing — add it again');
  const ex = new Map(); for (const id of extraIds || []) { const e = await getFile(id); if (e) ex.set(e.name.toLowerCase(), e); }
  return loadModel(f.name, f.data, ex);
}
/* ---- editor transform: xf = {t:[x,y,z] metres, r:[x,y,z] degrees, s:scale}, applied around the item's own centre in mesh space ---- */
function xfPivot(P) {
  const mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < P.length; i += 3) for (let a = 0; a < 3; a++) { const v = P[i + a]; if (v < mn[a]) mn[a] = v; if (v > mx[a]) mx[a] = v; }
  return mn[0] === Infinity ? [0, 0, 0] : [(mn[0] + mx[0]) / 2, (mn[1] + mx[1]) / 2, (mn[2] + mx[2]) / 2];
}
// R = Ry * Rx * Rz (row-major 3x3)
function xfRotation(r = [0, 0, 0]) {
  const d = Math.PI / 180;
  return R3.mul(R3.mul(R3.axisAngle([0, 1, 0], (r[1] || 0) * d), R3.axisAngle([1, 0, 0], (r[0] || 0) * d)), R3.axisAngle([0, 0, 1], (r[2] || 0) * d));
}
function eulerFromR(m) {
  const d = 180 / Math.PI;
  if (Math.abs(m[5]) > 0.99999) return [(m[5] < 0 ? 90 : -90), Math.atan2(-m[6], m[0]) * d, 0];
  return [Math.asin(-m[5]) * d, Math.atan2(m[2], m[8]) * d, Math.atan2(m[3], m[4]) * d];
}
function isIdentityXf(xf) {
  if (!xf) return true;
  const t = xf.t || [0, 0, 0], r = xf.r || [0, 0, 0], s = xf.s === undefined ? 1 : xf.s;
  return Math.abs(s - 1) < 1e-4 && t.every(v => Math.abs(v) < 1e-5) && r.every(v => Math.abs(v) < 1e-3);
}
/* Gloves are one mesh with a hand far out on each side. Sized or turned round the middle of the pair they slide along the arms, and
   the finger bones then bend the wrong bits. So each hand gets its own centre, and turns mirror each other.
   { neg, pos }: the middle of the hand on the -x and +x side, or null when it isn't two separate hands. */
function pairPivots(P) {
  const near = [Infinity, Infinity]; for (let i = 0; i < P.length; i += 3) { const k = P[i] < 0 ? 0 : 1; near[k] = Math.min(near[k], Math.abs(P[i])); }
  if (!(Math.min(...near) > 0.3) || !isFinite(near[0] + near[1])) return null;
  const sum = [[0, 0, 0, 0], [0, 0, 0, 0]]; for (let i = 0; i < P.length; i += 3) { const o = sum[P[i] < 0 ? 0 : 1]; for (let a = 0; a < 3; a++) o[a] += P[i + a]; o[3]++; }
  const at = sum.map(o => [o[0] / o[3], o[1] / o[3], o[2] / o[3]]);
  return { neg: at[0], pos: at[1] };
}
const mirrorR = R => R.map((v, i) => (i === 1 || i === 2 || i === 3 || i === 6 ? -v : v));   // (the same turn, seen in a mirror)
function applyXf(geo, xf) {
  if (!geo || isIdentityXf(xf)) return geo;
  if (geo.pair) {
    const P = geo.positions, N = geo.normals, s = xf.s === undefined ? 1 : xf.s, t = xf.t || [0, 0, 0], R1 = xfRotation(xf.r), R0 = mirrorR(R1), P2 = new Float32Array(P.length), N2 = new Float32Array(P.length);
    for (let i = 0; i < P.length; i += 3) {
      const l = P[i] < 0, pv = l ? geo.pair.neg : geo.pair.pos, R = l ? R0 : R1, q = R3.apply(R, [(P[i] - pv[0]) * s, (P[i + 1] - pv[1]) * s, (P[i + 2] - pv[2]) * s]);
      for (let a = 0; a < 3; a++) P2[i + a] = pv[a] + t[a] + q[a]; if (N) N2.set(R3.apply(R, [N[i], N[i + 1], N[i + 2]]), i);
    }
    return Object.assign({}, geo, { positions: P2, normals: N ? N2 : N });
  }
  const P = geo.positions, N = geo.normals, n = P.length / 3, pv = geo.pivot || xfPivot(P), R = xfRotation(xf.r), s = xf.s === undefined ? 1 : xf.s, t = xf.t || [0, 0, 0];
  const P2 = new Float32Array(P.length), N2 = new Float32Array(P.length);
  for (let i = 0; i < n; i++) {
    const q = R3.apply(R, [(P[i * 3] - pv[0]) * s, (P[i * 3 + 1] - pv[1]) * s, (P[i * 3 + 2] - pv[2]) * s]);
    P2[i * 3] = pv[0] + t[0] + q[0]; P2[i * 3 + 1] = pv[1] + t[1] + q[1]; P2[i * 3 + 2] = pv[2] + t[2] + q[2];
    if (N) { const m = R3.apply(R, [N[i * 3], N[i * 3 + 1], N[i * 3 + 2]]); N2[i * 3] = m[0]; N2[i * 3 + 1] = m[1]; N2[i * 3 + 2] = m[2]; }
  }
  return Object.assign({}, geo, { positions: P2, normals: N ? N2 : N });
}
const shiftEntries = (es, off) => es.map(e => Object.assign({}, e, { verts: new Set([...e.verts].map(i => i + off)) }));
// what a part or item is made from: a change while it's being fitted starts it over, so old settings can never win
const madeFrom = s => s ? JSON.stringify([s.mode, s.model, s.extras, s.texture, s.item, s.cfg, s.params, s.lower, s.bone, s.follow, s.wrap, s.belt, s.follow ? s.xf : 0]) : '';
async function newest(s, make) { for (;;) { const was = madeFrom(s); try { return await make(() => madeFrom(s) !== was); } catch (e) { if (e !== STALE) throw e; } } }
const SAY = { tshirt: 'T-shirt', body_head: 'head', body_hands: 'hands', beaniteWithDreads: 'beanie' };
const sayPart = p => 'the ' + (p.boneNames.length >= 30 && /^body/.test(p.id) ? 'rider' : SAY[p.id] || p.id.replace(/_/g, ' '));
// Geometry (before the editor transform) + texture entries for one rider part. geo is null when the part is hidden.
const buildSlotGeo = (A, part, slot, getFile, log = () => {}, parts = null) => { const was = slot && slot.mode; return newest(slot, stale => slotGeo(A, part, slot && slot.mode === 'hide' && was !== 'hide' ? null : slot, getFile, log, parts, stale)); };   // (hidden meanwhile: the game's own shape will do)
async function slotGeo(A, part, slot, getFile, log, parts, stale) {
  const pid = part.id;
  let geo = null, prepInfo = null; const entries = [], info = [];
  const look = partTexture(A, part), texT = look && look.tex;
  if (slot && slot.mode === 'replace' && slot.model) {
    log('Converting ' + pid + '…');
    const model = await loadFromStore(getFile, slot.model, slot.extras);
    const tops = part.boneNames.includes('left_shoulder') && part.boneNames.includes('right_shoulder') && !part.boneNames.includes('left_knee');
    const waist = tops && parts ? waistTop(A, parts, slot.lower) : null;   // (a top reaches down to the pants you show)
    const prep = await fit('slot', A, { part, model, cfg: Object.assign({}, slot.cfg || {}, waist ? { waist } : {}) }, sayPart(part), log, stale);
    geo = prep.geo;

    geo = prep.geo;
    let groups = prep.groups;
    const ski = slot.params && slot.params.ski;
    if (ski && /^(left|right)_ski$/.test(pid)) {   // your ski-shape settings bend your own ski model too
      try { const g2 = shapeSki(geo, ski); groups = g2.groups.map((ix, i) => ({ mat: prep.groups[i] ? prep.groups[i].mat : 0, indices: ix.indices || ix })); geo = g2; info.push('ski shape'); } catch (e) { /* not ski-shaped enough to bend */ }
    }
    if (slot.texture) { const tf = await getFile(slot.texture); if (tf) entries.push({ src: await imageFileToCanvas(new Uint8Array(tf.data), tf.type), color: [1, 1, 1, 1], verts: new Set(Array.from({ length: geo.positions.length / 3 }, (_, i) => i)) }); }
    else entries.push(...await modelEntries(model, groups, 0));
    info.push(model.positions.length / 3 + ' verts, rig=' + prep.rigMode);
    if (geo.positions.length / 3 > HEAVY) await breath();
    prepInfo = importReport(model, prep); if (stale()) throw STALE;
  } else if (!(slot && slot.mode === 'hide')) {
    const d = decodeMesh(part.mesh); let n = d.count;
    geo = { positions: d.positions, normals: d.normals || new Float32Array(n * 3), uvs: d.uvs || new Float32Array(n * 2), joints: d.joints, weights: d.weights, groups: d.groups };
    const ski = slot && slot.params && slot.params.ski;
    if (ski && /^(left|right)_ski$/.test(pid)) { geo = shapeSki(geo, ski); n = geo.positions.length / 3; info.push('ski shape'); }
    const cv = texToCanvas(texT); if (cv) entries.push({ src: cv, color: [1, 1, 1, 1], verts: new Set(Array.from({ length: n }, (_, i) => i)), original: true });
    if (slot && slot.xf) info.push('moved');
    const hoodUp = pid === 'hoodie' && slot && slot.params && slot.params.hood;
    if (hoodUp) { geo = stripHoodDown(geo); if (geo.hoodDownCut) info.push('lying hood taken off'); }   // (before anything moves its vertices)
    const len = slot && slot.params && slot.params.len;
    if (len && LENGTH_FROM[pid] && Math.abs(len - 1) > 0.005) { geo = adjustLength(geo, LENGTH_FROM[pid], len); info.push('length ' + Math.round(len * 100) + '%'); }
    const sleeve = slot && slot.params && slot.params.sleeve;
    if (sleeve && Math.abs(sleeve - 1) > 0.005 && pid === 'hoodie') {
      const sl = adjustSleeves(A, part, geo, sleeve);
      geo = sl.geo;
      if (sl.arms) {   // bare forearms show below a shortened sleeve: your rider's own arm skin
        const merged = mergeGeo(geo, sl.arms.geo); geo = merged.geo;
        if (slot.xf && !isIdentityXf(slot.xf)) {
          // the hoodie's own move/size is applied to the whole mesh later: undo it on the arms so they stay on the rider's arms
          const P = geo.positions, N = geo.normals, pv = xfPivot(P), R = xfRotation(slot.xf.r), sc = slot.xf.s === undefined ? 1 : slot.xf.s, t = slot.xf.t || [0, 0, 0];
          const RT = v => [R[0] * v[0] + R[3] * v[1] + R[6] * v[2], R[1] * v[0] + R[4] * v[1] + R[7] * v[2], R[2] * v[0] + R[5] * v[1] + R[8] * v[2]];
          for (let i = merged.offset; i < P.length / 3; i++) {
            const q = RT([P[i * 3] - pv[0] - t[0], P[i * 3 + 1] - pv[1] - t[1], P[i * 3 + 2] - pv[2] - t[2]]);
            P[i * 3] = pv[0] + q[0] / sc; P[i * 3 + 1] = pv[1] + q[1] / sc; P[i * 3 + 2] = pv[2] + q[2] / sc;
            if (N) { const m = RT([N[i * 3], N[i * 3 + 1], N[i * 3 + 2]]); N[i * 3] = m[0]; N[i * 3 + 1] = m[1]; N[i * 3 + 2] = m[2]; }
          }
        }
        const sk = texToCanvas(sl.arms.tex) || (() => { const c = new OffscreenCanvas(4, 4), g = c.getContext('2d'); g.fillStyle = '#d9a983'; g.fillRect(0, 0, 4, 4); return c; })();
        entries.push({ src: sk, color: [1, 1, 1, 1], verts: new Set(Array.from({ length: sl.arms.geo.positions.length / 3 }, (_, i) => i + merged.offset)) });
      }
      info.push('sleeves ' + Math.round(sleeve * 100) + '%');
    }
    const hood = slot && slot.params && slot.params.hood;
    if (hood && pid === 'hoodie') {
      const before = geo.positions.length / 3, pivot0 = xfPivot(geo.positions); geo = addHood(A, part, geo, hood === true ? {} : hood); geo.pivot = pivot0;
      if (slot.xf && !isIdentityXf(slot.xf) && geo.hoodHead) {
        // the hoodie's move/size is applied to the whole mesh later: undo it on the hood, so it still fits the head
        const P = geo.positions, N = geo.normals, pv = pivot0, R = xfRotation(slot.xf.r), sc = slot.xf.s === undefined ? 1 : slot.xf.s, t = slot.xf.t || [0, 0, 0];
        const RT = v => [R[0] * v[0] + R[3] * v[1] + R[6] * v[2], R[1] * v[0] + R[4] * v[1] + R[7] * v[2], R[2] * v[0] + R[5] * v[1] + R[8] * v[2]];
        for (let i = before; i < P.length / 3; i++) {
          const w = geo.hoodHead[i - before]; if (!w) continue;
          const q = RT([P[i * 3] - pv[0] - t[0], P[i * 3 + 1] - pv[1] - t[1], P[i * 3 + 2] - pv[2] - t[2]]);
          for (let c3 = 0; c3 < 3; c3++) P[i * 3 + c3] += (pv[c3] + q[c3] / sc - P[i * 3 + c3]) * w;
        }
      }
      const orig = entries.find(e => e.original); if (orig) for (let i = before; i < geo.positions.length / 3; i++) orig.verts.add(i);
      if (geo.positions.length / 3 > before) info.push('hood up');
    }
  }
  if (geo && pid === 'gloves') geo.pair = pairPivots(geo.positions);
  return { geo, entries, info, look, texT, report: prepInfo };
}
/* ---- sleeve length (hoodie / T-shirt): slide the sleeve along the arm, keep the cuff, borrow the arm skin below it ----
   len: 1 = as made; 0.3 = short (above the elbow); 1.15 = a little over the hands */
/* ---- ski shape: reshape the game's own ski (length, sidecut, rocker, camber), keeping its texture layout and skinning ----
   Units are real-world: length in cm, widths in mm, rocker length/height in cm, camber in mm (1 game unit = 1 m).
   The ski is described by its base curve along its length (z) and its width at each point; every vertex keeps its
   place relative to that curve (how far along, how far up from the base, how far out from the centre line). */
function skiProfile(P, n) {
  // rows of vertices at the same spot along the ski (top and bottom rows a few mm apart are one row)
  const zs = Array.from({ length: n }, (_, i) => P[i * 3 + 2]).sort((a, b) => a - b), rows = [];
  for (const z of zs) { const r = rows[rows.length - 1]; if (r && z - r.zl < 0.008) { r.zl = z; } else rows.push({ z0: z, zl: z }); }
  let xc = 0; { let lo = 1e9, hi = -1e9; for (let i = 0; i < n; i++) { lo = Math.min(lo, P[i * 3]); hi = Math.max(hi, P[i * 3]); } xc = (lo + hi) / 2; }
  for (const r of rows) {
    let yb = 1e9, xl = 1e9, xh = -1e9, zs2 = 0, c = 0;
    for (let i = 0; i < n; i++) { const z = P[i * 3 + 2]; if (z < r.z0 - 1e-4 || z > r.zl + 1e-4) continue; yb = Math.min(yb, P[i * 3 + 1]); xl = Math.min(xl, P[i * 3]); xh = Math.max(xh, P[i * 3]); zs2 += z; c++; }
    r.z = zs2 / c; r.b = yb; r.w = Math.max(1e-4, (xh - xl) / 2);
  }
  // arc length along the base from the mount point (narrowest spot near the middle = under the boot)
  let mi = 0, best = 1e9; rows.forEach((r, i) => { if (Math.abs(r.z) < 0.45 && r.w < best) { best = r.w; mi = i; } });
  rows[mi].s = 0;
  for (let i = mi + 1; i < rows.length; i++) rows[i].s = rows[i - 1].s + Math.hypot(rows[i].z - rows[i - 1].z, rows[i].b - rows[i - 1].b);
  for (let i = mi - 1; i >= 0; i--) rows[i].s = rows[i + 1].s - Math.hypot(rows[i].z - rows[i + 1].z, rows[i].b - rows[i + 1].b);
  const at = (z, key) => {   // linear along z
    if (z <= rows[0].z) return rows[0][key]; if (z >= rows[rows.length - 1].z) return rows[rows.length - 1][key];
    let i = 1; while (rows[i].z < z) i++; const a = rows[i - 1], b = rows[i], t = (z - a.z) / (b.z - a.z || 1); return a[key] + (b[key] - a[key]) * t;
  };
  const slope = z => { let i = 1; while (i < rows.length - 1 && rows[i].z < z) i++; const a = rows[i - 1], b = rows[i]; return Math.atan2(b.b - a.b, b.z - a.z || 1e-6); };
  const tipRows = rows.filter(r => r.s > 0), tailRows = rows.filter(r => r.s < 0);
  const widest = rs => rs.reduce((m, r) => r.w > m.w ? r : m, rs[0]);
  const tipMax = widest(tipRows), tailMax = widest(tailRows), end = rows[rows.length - 1], start = rows[0];
  // where the base starts to rise toward each end
  const flatTip = tipRows.filter(r => r.b < 0.003).pop() || rows[mi], flatTail = tailRows.filter(r => r.b < 0.003)[0] || rows[mi];
  return { rows, xc, mount: rows[mi], at, slope, tipMax, tailMax, halfTip: end.s, halfTail: -start.s,
    stock: { length: Math.round((end.s - start.s) * 100), tipW: Math.round(tipMax.w * 2000), waist: Math.round(rows[mi].w * 2000), tailW: Math.round(tailMax.w * 2000),
      tipLen: Math.round((end.s - flatTip.s) * 100), tipH: +((Math.max(...tipRows.map(r => r.b))) * 100).toFixed(1),
      tailLen: Math.round((flatTail.s - start.s) * 100), tailH: +((Math.max(...tailRows.map(r => r.b))) * 100).toFixed(1), camber: 0 } };
}
// the game's ski, measured (what the sliders start at)
function skiStock(A) {
  const part = A.parts.find(p => p.id === 'left_ski') || A.parts.find(p => p.id === 'right_ski'); if (!part) return null;
  const d = decodeMesh(part.mesh); return skiProfile(d.positions, d.count).stock;
}
// split every triangle into 4 (shared edge midpoints), so bends and curves come out smooth
function subdivideGeo(geo) {
  const P = geo.positions, N = geo.normals, U = geo.uvs, J = geo.joints, W = geo.weights;
  const pos = Array.from(P), nor = Array.from(N), uv = Array.from(U), jo = J ? Array.from(J) : null, we = W ? Array.from(W) : null, mid = new Map();
  const midpoint = (a, b) => {
    const k = a < b ? a + ',' + b : b + ',' + a; if (mid.has(k)) return mid.get(k);
    const i = pos.length / 3;
    for (let c = 0; c < 3; c++) { pos.push((pos[a * 3 + c] + pos[b * 3 + c]) / 2); nor.push((nor[a * 3 + c] + nor[b * 3 + c]) / 2); }
    uv.push((uv[a * 2] + uv[b * 2]) / 2, (uv[a * 2 + 1] + uv[b * 2 + 1]) / 2);
    if (jo) {   // blend the two vertices' bone weights, keep the strongest four
      const m = new Map(); for (const v of [a, b]) for (let k2 = 0; k2 < 4; k2++) { const w = we[v * 4 + k2] / 2; if (w > 0) m.set(jo[v * 4 + k2], (m.get(jo[v * 4 + k2]) || 0) + w); }
      const top = [...m.entries()].sort((x, y) => y[1] - x[1]).slice(0, 4), sum = top.reduce((t, e) => t + e[1], 0) || 1;
      for (let k2 = 0; k2 < 4; k2++) { jo.push(top[k2] ? top[k2][0] : 0); we.push(top[k2] ? top[k2][1] / sum : 0); }
    }
    mid.set(k, i); return i;
  };
  const groups = geo.groups.map(g0 => { const g = g0.indices || g0, out = [];
    for (let f = 0; f + 2 < g.length; f += 3) { const a = g[f], b = g[f + 1], c = g[f + 2], ab = midpoint(a, b), bc = midpoint(b, c), ca = midpoint(c, a);
      out.push(a, ab, ca, ab, b, bc, ca, bc, c, ab, bc, ca); }
    return Uint32Array.from(out); });
  return { positions: Float32Array.from(pos), normals: Float32Array.from(nor), uvs: Float32Array.from(uv), joints: jo && Float32Array.from(jo), weights: we && Float32Array.from(we), groups };
}
function shapeSki(geo, p) {
  const n0 = geo.positions.length / 3, prof = skiProfile(geo.positions, n0), st = prof.stock;
  const v = k => (isFinite(+p[k]) ? +p[k] : st[k]);
  const len = Math.max(0.8, v('length') / 100), lenScale = len / ((prof.halfTip + prof.halfTail) || 1);
  const Lt = prof.halfTip * lenScale, Lb = prof.halfTail * lenScale;
  const tipLen = Math.min(Lt * 0.9, Math.max(0.02, v('tipLen') / 100)), tailLen = Math.min(Lb * 0.9, Math.max(0.02, v('tailLen') / 100));
  const tipH = Math.max(0, v('tipH') / 100), tailH = Math.max(0, v('tailH') / 100), camber = v('camber') / 1000;
  // side view: flat (or arched by camber) between the rockers; each end rises smoothly, steepest at the very tip
  const cs = -Lb + tailLen, ce = Lt - tipLen, cm = (cs + ce) / 2, ch = Math.max(1e-3, (ce - cs) / 2);
  const h = s => {
    let y = 0;
    if (s > ce) y = tipH * Math.pow((s - ce) / tipLen, 2.2);
    else if (s < cs) y = tailH * Math.pow((cs - s) / tailLen, 2.2);
    else { const x = (s - cm) / ch; y = camber * (1 - x * x) * (1 - x * x); }
    return y;
  };
  // walk the new base curve by arc length from the mount, both ways
  const STEP = 0.005, curve = new Map();
  const clampS = x => Math.min(Lt, Math.max(-Lb, x));
  const build = dir => {   // a = angle of the base against +z (rising toward the tail = negative)
    const L = dir > 0 ? Lt : Lb, pts = [{ z: prof.mount.z, y: 0, a: 0 }]; let z = prof.mount.z, y = 0, sv = 0;
    while (Math.abs(sv) < L + 0.05) { const sv1 = sv + STEP * dir, dh = h(clampS(sv1)) - h(clampS(sv)), r = Math.atan2(dh, STEP);
      z += Math.cos(r) * STEP * dir; y += Math.sin(r) * STEP; sv = sv1; pts.push({ z, y, a: dir > 0 ? r : -r }); }
    return pts; };
  const fwd = build(1), back = build(-1);
  const onCurve = s => { const pts = s >= 0 ? fwd : back, f = Math.abs(s) / STEP, i = Math.min(pts.length - 2, Math.floor(f)), t = f - i, a = pts[i], b = pts[i + 1];
    return { z: a.z + (b.z - a.z) * t, y: a.y + (b.y - a.y) * t, a: a.a + (b.a - a.a) * t }; };
  // top view: waist under the boot, widest points near tip and tail, the same sidecut style as the game's ski
  const waist0 = prof.mount.w, tip0 = prof.tipMax.w, tail0 = prof.tailMax.w;
  const waistN = v('waist') / 2000, tipN = v('tipW') / 2000, tailN = v('tailW') / 2000;
  const halfW = (s, w0) => {
    if (s >= 0) { if (s <= prof.tipMax.s) { const g = Math.min(1, Math.max(0, (w0 - waist0) / ((tip0 - waist0) || 1e-4))); return waistN + g * (tipN - waistN); } return w0 * tipN / tip0; }
    if (s >= prof.tailMax.s) { const g = Math.min(1, Math.max(0, (w0 - waist0) / ((tail0 - waist0) || 1e-4))); return waistN + g * (tailN - waistN); }
    return w0 * tailN / tail0;
  };
  const g = subdivideGeo(subdivideGeo(geo)), P = g.positions, N = g.normals, n = P.length / 3;
  for (let i = 0; i < n; i++) {
    const x = P[i * 3], y = P[i * 3 + 1], z = P[i * 3 + 2];
    const s = prof.at(z, 's'), b = prof.at(z, 'b'), a0 = prof.slope(z), w0 = prof.at(z, 'w');
    const up = (y - b) * Math.cos(a0), dx = x - prof.xc, k = halfW(s, w0) / w0;
    const c = onCurve(s * lenScale);
    P[i * 3] = prof.xc + dx * k;
    P[i * 3 + 1] = c.y + Math.cos(c.a) * up;   // the mount stays put (the boot sits there); camber lowers the contact points a few mm
    P[i * 3 + 2] = c.z - Math.sin(c.a) * up;
    // turn the normal with the bend
    const da = c.a - a0, nz = N[i * 3 + 2], ny = N[i * 3 + 1];
    N[i * 3 + 2] = nz * Math.cos(da) - ny * Math.sin(da); N[i * 3 + 1] = nz * Math.sin(da) + ny * Math.cos(da);
  }
  return g;
}
function adjustSleeves(A, part, geo, len) {
  len = Math.max(0.25, Math.min(1.2, len));
  const n = geo.positions.length / 3, P = Float32Array.from(geo.positions), J = geo.joints ? Float32Array.from(geo.joints) : null, W = geo.weights ? Float32Array.from(geo.weights) : null;
  const sides = [];
  for (const sd of ['left', 'right']) {
    const S = A.skel.get(sd + '_shoulder'), Wr = A.skel.get(sd + '_wrist'); if (!S || !Wr) continue;
    const ax = V.sub(Wr.pos, S.pos), L = V.len(ax); sides.push({ sd, S: S.pos, ax: V.scale(ax, 1 / L), L, sign: Math.sign(Wr.pos[0] - S.pos[0]) || 1 });
  }
  if (!sides.length) return { geo, arms: null };
  const T0 = 0.1, info = sides.map(() => ({ ids: [], tEnd: 0, rad: new Float64Array(64) }));
  const tOf = (s, p) => V.dot(V.sub(p, s.S), s.ax) / s.L, radOf = (s, p, t) => V.len(V.sub(V.sub(p, s.S), V.scale(s.ax, t * s.L)));
  const vSide = new Int8Array(n).fill(-1), vT = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const p = [P[i * 3], P[i * 3 + 1], P[i * 3 + 2]];
    sides.forEach((s, k) => { if (Math.sign(p[0]) === Math.sign(s.S[0]) || !s.S[0]) { const t = tOf(s, p); if (t > T0 && radOf(s, p, t) < 0.2) { vSide[i] = k; vT[i] = t; } } });
  }
  for (let i = 0; i < n; i++) if (vSide[i] >= 0) { const f = info[vSide[i]]; f.ids.push(i); f.tEnd = Math.max(f.tEnd, vT[i]); }
  // how wide the sleeve is along the arm (so a sleeve pulled up stays as wide as the sleeve was there)
  const bin = (f, t) => Math.max(0, Math.min(63, Math.floor(t / (f.tEnd || 1) * 63)));
  info.forEach((f, k) => { for (const i of f.ids) { const r = radOf(sides[k], [P[i * 3], P[i * 3 + 1], P[i * 3 + 2]], vT[i]); const b = bin(f, vT[i]); f.rad[b] = Math.max(f.rad[b], r); }
    for (let b = 1; b < 64; b++) if (!f.rad[b]) f.rad[b] = f.rad[b - 1]; for (let b = 62; b >= 0; b--) if (!f.rad[b]) f.rad[b] = f.rad[b + 1]; });
  const radAt = (f, t) => f.rad[bin(f, Math.min(t, f.tEnd))];
  const orig = P.slice(), cuffT = [];
  info.forEach((f, k) => {
    const s = sides[k], tEndNew = Math.max(T0 + 0.05, len * f.tEnd), kk = (tEndNew - T0) / (f.tEnd - T0 || 1); cuffT.push(tEndNew);
    const byT = f.ids.slice().sort((a, b) => vT[a] - vT[b]);
    for (const i of f.ids) {
      const t = vT[i], t2 = T0 + (t - T0) * kk, p = [orig[i * 3], orig[i * 3 + 1], orig[i * 3 + 2]];
      const along = V.scale(s.ax, t * s.L), radial = V.sub(V.sub(p, s.S), along), r0 = radAt(f, t), grow = r0 > 1e-4 ? Math.max(1, radAt(f, t2) / r0) : 1;
      const q = V.add(V.add(s.S, V.scale(s.ax, t2 * s.L)), V.scale(radial, grow));
      P[i * 3] = q[0]; P[i * 3 + 1] = q[1]; P[i * 3 + 2] = q[2];
      // skin it like the sleeve that used to be at this spot on the arm
      if (J && W) { let lo = 0, hi = byT.length - 1; while (lo < hi) { const m = (lo + hi) >> 1; if (vT[byT[m]] < t2) lo = m + 1; else hi = m; } const j = byT[lo]; for (let c = 0; c < 4; c++) { J[i * 4 + c] = geo.joints[j * 4 + c]; W[i * 4 + c] = geo.weights[j * 4 + c]; } }
    }
  });
  const out = Object.assign({}, geo, { positions: P, joints: J || geo.joints, weights: W || geo.weights });
  if (len >= 0.98) return { geo: out, arms: null };
  // bare forearms: the game keeps them in the T-shirt mesh (its pieces out on the arms are skin); take them from just inside the new cuff to the wrist
  const bh = A.parts.find(p => p.id === 'tshirt'); if (!bh) return { geo: out, arms: null };
  const d = decodeMesh(bh.mesh), BP = d.positions, keep = new Int32Array(d.count).fill(-1);
  const par = new Int32Array(d.count).map((_, i) => i), find = x => { while (par[x] !== x) x = par[x] = par[par[x]]; return x; };
  for (const g of d.groups) for (let t = 0; t + 2 < g.length; t += 3) { const r0 = find(g[t]); par[find(g[t + 1])] = r0; par[find(g[t + 2])] = r0; }
  const minX = new Map(); for (let i = 0; i < d.count; i++) { const r0 = find(i); minX.set(r0, Math.min(minX.has(r0) ? minX.get(r0) : Infinity, Math.abs(BP[i * 3]))); }
  const skinX = 0.3;   // pieces that stay out on the arms are bare skin (the sleeves join the body)
  const ok = i => { if (!(minX.get(find(i)) > skinX)) return false; const p = [BP[i * 3], BP[i * 3 + 1], BP[i * 3 + 2]];
    for (let k = 0; k < sides.length; k++) { const s = sides[k]; if (Math.sign(p[0]) !== Math.sign(s.S[0])) continue; const t = tOf(s, p); return t > cuffT[k] - 0.08 && t < 1.05; } return false; };
  const okV = new Uint8Array(d.count); for (let i = 0; i < d.count; i++) okV[i] = ok(i) ? 1 : 0;
  let m = 0; const idxs = [];
  for (const g of d.groups) for (let t = 0; t + 2 < g.length; t += 3) if (okV[g[t]] && okV[g[t + 1]] && okV[g[t + 2]]) for (let c = 0; c < 3; c++) { const v = g[t + c]; if (keep[v] < 0) keep[v] = m++; idxs.push(keep[v]); }
  if (!m) return { geo: out, arms: null };
  const ap = new Float32Array(m * 3), an = new Float32Array(m * 3), au = new Float32Array(m * 2), aj = new Float32Array(m * 4), aw = new Float32Array(m * 4);
  const remap = new Map(bh.boneNames.map((nm, j) => [j, boneIndexFor(A, part, nm)]));
  for (let v = 0; v < d.count; v++) { const o = keep[v]; if (o < 0) continue;
    for (let c = 0; c < 3; c++) { ap[o * 3 + c] = BP[v * 3 + c]; an[o * 3 + c] = d.normals ? d.normals[v * 3 + c] : 0; }
    if (d.uvs) { au[o * 2] = d.uvs[v * 2]; au[o * 2 + 1] = d.uvs[v * 2 + 1]; }
    for (let c = 0; c < 4; c++) { aj[o * 4 + c] = d.joints ? remap.get(d.joints[v * 4 + c]) || 0 : 0; aw[o * 4 + c] = d.weights ? d.weights[v * 4 + c] : c === 0 ? 1 : 0; } }
  const look = partTexture(A, bh);
  return { geo: out, arms: { geo: { positions: ap, normals: an, uvs: au, joints: aj, weights: aw, groups: [Uint32Array.from(idxs)] }, tex: look && look.tex } };
}
/* ---- hood up (hoodie): the game's hoodie has no hood, so one is made to fit the rider's head (and the head gear
   in `over`: beanie, helmet, goggle strap...), joined to the hoodie's collar. It's part of the hoodie mesh, so it
   wears the hoodie's own texture (whatever outfit or wardrobe design), skinned to the neck like a real hood resting on
   it. Double-walled (outside, inside and a rim round the face) so it looks solid from any side. The rider faces -z. ---- */
/* ---- the hood the hoodie has lying on its back: taken off when the hood is up ----
   The game's hoodie (551 vertices) keeps it in its last vertices (from 421 on); faces there that reach out behind the back go.
   Any other hoodie: only what sticks out well behind the back at the collar. Vertices stay (nothing points at them). */
function stripHoodDown(geo) {
  const P = geo.positions, n = P.length / 3, game = n === 551;
  const isHood = (a, b, c) => {
    const t = [a, b, c];
    // (keep the collar's front and the cap across the neck hole: 415–444 and 524–549 below the back of the neck)
    if (game) return t.every(q => q >= 421 && P[q * 3 + 1] > 1.44) && !t.every(q => ((q >= 415 && q <= 444) || (q >= 524 && q <= 549)) && P[q * 3 + 2] < 0.07);
    return t.every(q => P[q * 3 + 1] > 1.45) && (P[a * 3 + 2] + P[b * 3 + 2] + P[c * 3 + 2]) / 3 > 0.18;
  };
  let cut = 0;
  const groups = geo.groups.map(g0 => { const g = g0.indices || g0, keep = [];
    for (let f = 0; f + 2 < g.length; f += 3) { if (isHood(g[f], g[f + 1], g[f + 2])) { cut++; continue; } keep.push(g[f], g[f + 1], g[f + 2]); }
    return Uint32Array.from(keep); });
  return cut ? Object.assign({}, geo, { groups, hoodDownCut: cut }) : geo;
}
/* ---- length (hoodie hem / pants cuffs): everything below `from` (m, game space) is stretched or squeezed in height ----
   k: 1 = as it comes. Pants: only below the knee, so the knees stay where they bend. */
function adjustLength(geo, from, k) {
  if (!(k > 0) || Math.abs(k - 1) < 0.005) return geo;
  const P = Float32Array.from(geo.positions), N = geo.normals ? Float32Array.from(geo.normals) : null;
  for (let i = 0; i < P.length; i += 3) if (P[i + 1] < from) {
    P[i + 1] = from - (from - P[i + 1]) * k;
    if (N) { N[i + 1] /= k; const L = Math.hypot(N[i], N[i + 1], N[i + 2]) || 1; N[i] /= L; N[i + 1] /= L; N[i + 2] /= L; }   // normals of a squashed surface tilt the other way
  }
  return Object.assign({}, geo, { positions: P, normals: N || geo.normals });
}
// where the stretch starts: hoodie just under the chest, pants just under the knees
const LENGTH_FROM = { hoodie: 1.15, tshirt: 1.15, pants: 0.45 };
function addHood(A, part, geo, opts = {}) {
  const host = A.parts.find(p => p.id === 'body_head'); if (!host) return geo;
  const over = (opts.over || []).filter(id => id !== 'goggles' && id !== 'lens');
  const hs = headShape(A, host, over.filter(id => HEADWEAR.includes(id)));
  const extra = over.filter(id => !HEADWEAR.includes(id)).map(id => A.parts.find(p => p.id === id)).filter(Boolean).map(p => decodeMesh(p.mesh).positions);
  // head extents above the jaw
  let X = 0, top = -Infinity, back = -Infinity, front = Infinity;
  const pts = [];
  const take = P => { for (let i = 0; i < P.length; i += 3) { const y = P[i + 1]; if (y < hs.ear - 0.13) continue; X = Math.max(X, Math.abs(P[i])); top = Math.max(top, y); back = Math.max(back, P[i + 2]); front = Math.min(front, P[i + 2]); pts.push(P[i], y, P[i + 2]); } };
  for (const h of hs.heads) take(h.P); extra.forEach(take);
  if (!isFinite(top)) return geo;
  // snug over a bare head or beanie; roomier over a helmet
  // opts.fit: the gap between head and hood in cm (0 = flush); unset = automatic (snug, roomier over a helmet)
  const helmet = over.includes('helmet'), manual = Number.isFinite(opts.fit);
  const clr = manual ? Math.max(0, Math.min(0.08, opts.fit / 100)) : helmet ? 0.028 : 0.013, ex = manual ? 0 : 1;
  const c = [0, hs.ear + 0.01, (back + front) / 2 + (helmet ? 0.01 : 0.005)];
  const ax = X + clr + ex * (helmet ? 0.012 : 0.004), ayUp = top - c[1] + clr, azB = back - c[2] + clr + ex * (helmet ? 0.01 : 0.003), azF = c[2] - front + clr;
  // how far the head (and its gear) reaches in each direction from the middle, so the hood clears it everywhere
  const BT = 36, BP = 24, reach = new Float32Array(BT * BP);
  const binOf = (dx, dy, dz) => { const L = Math.hypot(dx, dy, dz) || 1, ph = Math.asin(Math.max(-1, Math.min(1, dy / L))), th = Math.atan2(dx, -dz);
    return [Math.min(BT - 1, Math.floor((th + Math.PI) / (2 * Math.PI) * BT)), Math.min(BP - 1, Math.max(0, Math.floor((ph + Math.PI / 2) / Math.PI * BP))), L]; };
  for (let i = 0; i < pts.length; i += 3) { const [bt, bp, L] = binOf(pts[i] - c[0], pts[i + 1] - c[1], pts[i + 2] - c[2]); if (L > reach[bp * BT + bt]) reach[bp * BT + bt] = L; }
  const reachAt = (dx, dy, dz) => { const [bt, bp] = binOf(dx, dy, dz); let m = 0;
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) { const q = Math.max(0, Math.min(BP - 1, bp + b)); m = Math.max(m, reach[q * BT + ((bt + a + BT) % BT)]); } return m; };
  // the hoodie's own neckline (only the faces it still draws): the hood's bottom edge comes out of it
  const P0 = geo.positions, n0 = P0.length / 3, used = new Uint8Array(n0), T = [];
  for (const g0 of geo.groups) { const g = g0.indices || g0; for (let f = 0; f + 2 < g.length; f += 3) { T.push(g[f], g[f + 1], g[f + 2]); used[g[f]] = used[g[f + 1]] = used[g[f + 2]] = 1; } }
  let cy = 0, cn = 0;
  for (let i = 0; i < n0; i++) if (used[i] && P0[i * 3 + 1] > 1.55 && Math.abs(P0[i * 3]) < 0.22) { cy += P0[i * 3 + 1]; cn++; }
  if (!cn) return geo; cy /= cn;
  // the hoodie's outline in the upright half-plane at angle th round a vertical axis through (0, nz): its edge at the top
  // (the neckline) and how far out its surface is at a height
  const cutAt = (th, nz) => {
    const ct = Math.cos(th), st = Math.sin(th), segs = [];
    for (let f = 0; f < T.length; f += 3) {
      const pts = [];
      for (let e = 0; e < 3; e++) {
        const a = T[f + e], b = T[f + (e + 1) % 3], ya = P0[a * 3 + 1], yb = P0[b * 3 + 1]; if (ya < 1.4 && yb < 1.4) continue;
        const sa = P0[a * 3] * ct + (P0[a * 3 + 2] - nz) * st, sb = P0[b * 3] * ct + (P0[b * 3 + 2] - nz) * st;
        if ((sa < 0) === (sb < 0)) continue;
        const u = sa / (sa - sb), x = P0[a * 3] + (P0[b * 3] - P0[a * 3]) * u, z = P0[a * 3 + 2] + (P0[b * 3 + 2] - P0[a * 3 + 2]) * u, r = x * st - (z - nz) * ct;
        if (r > 0.06 && r < 0.32) pts.push([r, ya + (yb - ya) * u]);
      }
      if (pts.length === 2) segs.push(pts);
    }
    let rim = null; for (const s of segs) for (const p of s) if (!rim || p[1] > rim[1]) rim = p;
    if (rim) { rim = rim.slice(); for (const s of segs) for (const p of s) if (p[1] > rim[1] - 0.015) rim[0] = Math.max(rim[0], p[0]); }   // its widest bit near the top
    const surf = y => { let m = Infinity; for (const [p, q] of segs) if ((p[1] - y) * (q[1] - y) <= 0 && p[1] !== q[1]) m = Math.min(m, p[0] + (q[0] - p[0]) * (y - p[1]) / (q[1] - p[1])); return m; };
    return rim && { rim, surf };
  };
  let nz = c[2];
  { const f = cutAt(0, nz), b = cutAt(Math.PI, nz); if (f && b) nz += (b.rim[0] - f.rim[0]) / 2; }
  // the rider's neck (and head) just above the neckline: the hood's bottom edge stays outside it
  const skin = decodeMesh(host.mesh).positions;
  const neckR = (th, y0, y1) => { const st = Math.sin(th), ct = Math.cos(th); let m = 0;
    for (let i = 0; i < skin.length; i += 3) { const y = skin[i + 1]; if (y < y0 || y > y1) continue;
      const x = skin[i], z = skin[i + 2] - nz, along = x * st - z * ct, side = Math.abs(x * ct + z * st);
      if (along > 0 && side < along * 0.5 + 0.01) m = Math.max(m, along); }
    return m; };
  // the neckline all the way round (every 5°), smoothed: [rim radius (clear of the neck), rim height, tuck radius, tuck height]
  const NA = 72, raw = [];
  for (let a = 0; a < NA; a++) {
    const th = a / NA * 2 * Math.PI; let rr = 0, ry = -Infinity, cu0 = null;
    for (const dt of [-0.5, 0, 0.5]) { const q = cutAt(th + dt * 2 * Math.PI / NA, nz); if (q) { rr = Math.max(rr, q.rim[0]); ry = Math.max(ry, q.rim[1]); if (!dt) cu0 = q; } }
    if (!isFinite(ry)) { raw.push(null); continue; }
    const yt = ry - 0.035, sv = cu0 ? cu0.surf(yt) : Infinity;
    raw.push([Math.max(rr + 0.004, neckR(th, ry - 0.02, ry + 0.05) + 0.01), ry + 0.006, (isFinite(sv) ? Math.min(sv, rr + 0.03) : rr) - 0.008, yt]);
  }
  for (let a = 0; a < NA; a++) if (!raw[a]) { for (let d = 1; d < NA; d++) { const q = raw[(a + d) % NA] || raw[(a - d + NA) % NA]; if (q) { raw[a] = q; break; } } }
  const anc = raw[0] ? raw.map((_, a) => [0, 1, 2, 3].map(j => { let sum = 0, w = 0; for (let d = -2; d <= 2; d++) { const ww = 3 - Math.abs(d); sum += raw[(a + d + NA) % NA][j] * ww; w += ww; } return sum / w; })) : null;
  if (anc) for (let a = 0; a < NA; a++) anc[a][1] = Math.max(anc[a][1], raw[a][1]);   // never below the neckline itself
  const ancAt = th => { const f = ((th / (2 * Math.PI)) % 1 + 1) % 1 * NA, a = Math.floor(f) % NA, b = (a + 1) % NA, u = f - Math.floor(f); return anc[a].map((v, j) => v + (anc[b][j] - v) * u); };
  // a plain bit of the hoodie's texture: just below the collar at the back
  let uvAt = -1, best = Infinity;
  for (let i = 0; i < n0; i++) { if (!used[i]) continue; const x = P0[i * 3], y = P0[i * 3 + 1], z = P0[i * 3 + 2], d = Math.abs(x) * 2 + Math.abs(y - (cy - 0.12)) - z * 0.5; if (z > nz && d < best) { best = d; uvAt = i; } }
  const U0 = uvAt >= 0 && geo.uvs ? [geo.uvs[uvAt * 2], geo.uvs[uvAt * 2 + 1]] : [0.5, 0.5];
  const neck = boneIndexFor(A, part, 'neck');
  const ROWS = 18, COLS = 28, phMin = -62, phMax = 87, phB = -24, thMax = 72, phC = -8, phR = 52;
  const rad = d => d * Math.PI / 180, outer = [], inner = [], skinFrom = [], headW = [], thick = 0.022, inset = Math.min(0.003, clr);
  const opening = ph => Math.abs(ph - phC) < phR ? thMax * Math.sqrt(1 - ((ph - phC) / phR) ** 2) : 0;
  // the fabric's thickness: the inside stays just clear of the head, the outside is pushed out
  const shell = (p, d) => { const v = V.sub(p, c), L = V.len(v) || 1; return V.add(c, V.scale(v, (L + d) / L)); };
  const lerp = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
  const ph1 = phMin + (phMax - phMin) / ROWS;
  for (let r = 0; r <= ROWS; r++) {
    const ph = phMin + (phMax - phMin) * r / ROWS, th0 = r <= 1 ? 0 : opening(ph);   // the bottom two rows go right round the neck
    // bottom rows: row 0 is tucked inside the hoodie just under its neckline, row 1 sits on the neckline, then it eases into the hood
    const t = r <= 1 ? 1 : ph < phB ? Math.min(1, (phB - ph) / (phB - ph1)) : 0, tt = t * t * (3 - 2 * t);
    for (let k = 0; k <= COLS; k++) {
      const th = rad(th0 + (360 - 2 * th0) * k / COLS), cp = Math.cos(rad(ph)), sp = Math.sin(rad(ph));
      const dx = cp * Math.sin(th), dy = sp, dz = -cp * Math.cos(th);
      let hp = [c[0] + dx * ax, c[1] + dy * (dy > 0 ? ayUp : Math.max(0.12, c[1] - cy)), c[2] + dz * (dz > 0 ? azB : azF)];
      { const v = V.sub(hp, c), L = V.len(v) || 1, need = reachAt(v[0], v[1], v[2]) + clr; if (need > L) hp = V.add(c, V.scale(v, need / L)); }   // never inside the head
      let o = shell(hp, thick - inset), i = shell(hp, -inset);
      if (tt > 0 && anc) {
        const st = Math.sin(th), ct = Math.cos(th), [r1, y1, r0, y0] = ancAt(th), at = (rad0, y) => [rad0 * st, y, nz - rad0 * ct];
        const ao = r === 0 ? at(r0, y0) : at(r1, y1), ai = r === 0 ? at(r0 - thick, y0) : at(r1 - thick, y1);
        o = lerp(o, ao, tt); i = lerp(i, ai, tt);
      }
      outer.push(o); inner.push(i); skinFrom.push(tt > 0.55); headW.push(1 - tt);
    }
  }
  const W = COLS + 1;
  outer.push(shell([c[0], c[1] + ayUp, c[2] + 0.01], thick - inset)); inner.push(shell([c[0], c[1] + ayUp, c[2] + 0.01], -inset)); skinFrom.push(false); headW.push(1);   // crown
  const nOut = outer.length, crown = nOut - 1;
  const all = outer.concat(inner), N = all.length, pos = new Float32Array(N * 3), uv = new Float32Array(N * 2), jt = new Float32Array(N * 4), wt = new Float32Array(N * 4);
  all.forEach((p, i) => { pos.set(p, i * 3); const g = i % nOut, r = Math.min(ROWS, Math.floor(g / W)), k = g % W; uv[i * 2] = U0[0] + 0.012 * (k / COLS - 0.5); uv[i * 2 + 1] = U0[1] + 0.012 * (r / ROWS - 0.5); });
  // skinning: the neck, except where the hood lies on the shoulders (copy the nearest bit of hoodie there)
  for (let i = 0; i < N; i++) {
    const g = i % nOut;
    if (skinFrom[g] && geo.joints && geo.weights) {
      let bj = 0, bd = Infinity; const p = all[i];
      for (let v = 0; v < n0; v++) { if (!used[v]) continue; const d = (P0[v * 3] - p[0]) ** 2 + (P0[v * 3 + 1] - p[1]) ** 2 + (P0[v * 3 + 2] - p[2]) ** 2; if (d < bd) { bd = d; bj = v; } }
      for (let q = 0; q < 4; q++) { jt[i * 4 + q] = geo.joints[bj * 4 + q]; wt[i * 4 + q] = geo.weights[bj * 4 + q]; }
    } else { jt[i * 4] = neck; wt[i * 4] = 1; }
  }
  const tris = [], at = (r, k, inside) => (inside ? nOut : 0) + r * W + k;
  for (let r = 0; r < ROWS; r++) for (let k = 0; k < COLS; k++) {
    const a = at(r, k), b = at(r, k + 1), d = at(r + 1, k), e = at(r + 1, k + 1);
    tris.push(a, d, b, b, d, e);   // outside faces out
    const ai = a + nOut, bi = b + nOut, di = d + nOut, ei = e + nOut; tris.push(ai, bi, di, bi, ei, di);   // inside faces in
  }
  for (let k = 0; k < COLS; k++) { const a = at(ROWS, k), b = at(ROWS, k + 1); tris.push(a, crown, b); tris.push(a + nOut, b + nOut, crown + nOut); }
  // rim round the face opening (rows where the front is open): outer edge to inner edge
  for (let r = 0; r < ROWS; r++) for (const k of [0, COLS]) {
    const a = at(r, k), d = at(r + 1, k), ai = a + nOut, di = d + nOut;
    tris.push(a, ai, d, d, ai, di, a, d, ai, d, di, ai);   // both sides, so it shows whichever way it faces
  }
  // which way is out: flip the whole outer winding if its normals point inwards
  const nrm = new Float32Array(N * 3);
  const faceN = (i0, i1, i2) => { const A3 = all[i0], B3 = all[i1], C3 = all[i2]; return V.cross(V.sub(B3, A3), V.sub(C3, A3)); };
  { const f = faceN(tris[0], tris[1], tris[2]), mid = V.scale(V.add(V.add(all[tris[0]], all[tris[1]]), all[tris[2]]), 1 / 3);
    if (V.dot(f, V.sub(mid, c)) < 0) for (let t = 0; t < tris.length; t += 3) { const x = tris[t + 1]; tris[t + 1] = tris[t + 2]; tris[t + 2] = x; } }
  for (let t = 0; t < tris.length; t += 3) { const f = faceN(tris[t], tris[t + 1], tris[t + 2]); for (let q = 0; q < 3; q++) { const o = tris[t + q] * 3; nrm[o] += f[0]; nrm[o + 1] += f[1]; nrm[o + 2] += f[2]; } }
  for (let i = 0; i < N; i++) { const L = Math.hypot(nrm[i * 3], nrm[i * 3 + 1], nrm[i * 3 + 2]) || 1; nrm[i * 3] /= L; nrm[i * 3 + 1] /= L; nrm[i * 3 + 2] /= L; }
  // join it into the hoodie (same material, so the same texture)
  const cat = (x, y) => { const o = new Float32Array(x.length + y.length); o.set(x); o.set(y, x.length); return o; };
  const groups = geo.groups.map(g => g.indices || g), g0 = groups[0], ng = new Uint32Array(g0.length + tris.length); ng.set(g0); for (let i = 0; i < tris.length; i++) ng[g0.length + i] = tris[i] + n0;
  groups[0] = ng;
  return Object.assign({}, geo, { positions: cat(P0, pos), normals: cat(geo.normals || new Float32Array(n0 * 3), nrm), uvs: cat(geo.uvs || new Float32Array(n0 * 2), uv), joints: cat(geo.joints || new Float32Array(n0 * 4), jt), weights: cat(geo.weights || new Float32Array(n0 * 4), wt), groups, hoodFrom: n0, hoodHead: Float32Array.from(all.map((_, i) => headW[i % nOut])) });
}
// parts worn on the head that the headphones go over (acc.over is kept up to date by the editor from your outfit)
const HEADWEAR = ['helmet', 'beanie', 'goggles_strap', 'goggles'];
function headShape(A, host, over = []) {
  const body = decodeMesh(host.mesh), P = body.positions, hb = A.skel.get('head');
  let top = -Infinity; for (let i = 0; i < P.length; i += 3) if (Math.abs(P[i]) < 0.2) top = Math.max(top, P[i + 1]);
  // ears sit at about eye level
  const eyes = A.parts.find(p => p.id === 'eyes'); let ear = top - 0.17;
  if (eyes) { const E = decodeMesh(eyes.mesh).positions; let sy = 0; for (let i = 1; i < E.length; i += 3) sy += E[i]; ear = sy / (E.length / 3) - 0.015; }
  // the middle of the head front-to-back at ear height (its outline, not an average: the face has far more points)
  let zmn = Infinity, zmx = -Infinity;
  for (let i = 0; i < P.length; i += 3) if (Math.abs(P[i + 1] - ear) < 0.02 && Math.abs(P[i]) < 0.2) { zmn = Math.min(zmn, P[i + 2]); zmx = Math.max(zmx, P[i + 2]); }
  const cz = isFinite(zmn) ? (zmn + zmx) / 2 : 0;
  const heads = [{ P, groups: body.groups }];
  for (const id of over) { const p = A.parts.find(q => q.id === id && HEADWEAR.includes(id)); if (p) { const d = decodeMesh(p.mesh); heads.push({ P: d.positions, groups: d.groups }); } }
  return { top, ear, cz, heads, bone: hb ? 'head' : 'root' };
}
// One accessory's geometry (before the editor transform) + its texture entries (vertex numbers start at 0)
async function waistShape(A, parts, getFile, lower) {
  const ids = [lower, 'pants', 'shorts'].filter(Boolean);
  for (const id of ids) {
    const part = A.parts.find(p => p.id === id), slot = parts[id]; if (!part || (slot && slot.mode === 'hide')) continue;
    const b = await buildSlotGeo(A, part, slot || null, getFile); let geo = b.geo; if (!geo) continue;
    if (slot && slot.xf) geo = applyXf(geo, slot.xf);
    return { geo, part };
  }
  return null;
}
function convexHull2(pts) {   // [[x,z]...] -> hull, counter-clockwise
  pts = pts.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]); if (pts.length < 3) return pts;
  const cr = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]), lo = [], hi = [];
  for (const p of pts) { while (lo.length >= 2 && cr(lo[lo.length - 2], lo[lo.length - 1], p) <= 0) lo.pop(); lo.push(p); }
  for (let i = pts.length - 1; i >= 0; i--) { const p = pts[i]; while (hi.length >= 2 && cr(hi[hi.length - 2], hi[hi.length - 1], p) <= 0) hi.pop(); hi.push(p); }
  return lo.slice(0, -1).concat(hi.slice(0, -1));
}
function* beltSteps(A, host, model, acc, waist) {
  const b = Object.assign({ height: 0, fit: 0, width: 1, dip: 0, tail: 0.15 }, acc.belt || {});
  const nV = model.positions.length / 3, MP = model.positions;
  // the model: a straight strap along x, its width along z, outer face +y, buckle at the +x end
  let mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < nV; i++) for (let a = 0; a < 3; a++) { mn[a] = Math.min(mn[a], MP[i * 3 + a]); mx[a] = Math.max(mx[a], MP[i * 3 + a]); }
  // a model that is already a closed loop (wider and deeper than it is tall) is re-curved onto the waist; a straight strap is wrapped round it
  const H0 = mx[1] - mn[1], ring = (mx[0] - mn[0]) > 3 * H0 && (mx[2] - mn[2]) > 3 * H0;
  const Lm = mx[0] - mn[0], xb = mx[0] - 0.04 * Lm, strapEnd = mx[0] - 0.15 * Lm;
  const ys = [], zs = []; for (let i = 0; i < nV; i++) if (MP[i * 3] < strapEnd) { ys.push(MP[i * 3 + 1]); zs.push(MP[i * 3 + 2]); }
  ys.sort((p, q) => p - q); zs.sort((p, q) => p - q);
  const y0 = ys[Math.floor(ys.length * 0.02)], tk = ys[Math.floor(ys.length * 0.98)] - y0, zc = (zs[0] + zs[zs.length - 1]) / 2, hw = (zs[zs.length - 1] - zs[0]) / 2;
  // ring: the strap's own height (the 80% middle of the heights, so the buckle doesn't count) is 100%
  let ringH = 0, ringY = 0;
  if (ring) { const hs = []; for (let i = 0; i < nV; i++) hs.push(MP[i * 3 + 1]); hs.sort((p, q) => p - q); const lo0 = hs[Math.floor(hs.length * 0.1)], hi0 = hs[Math.floor(hs.length * 0.9)]; ringH = Math.max(1e-3, hi0 - lo0); ringY = (lo0 + hi0) / 2; }
  const w = (ring ? ringH : 0.04) * Math.max(0.4, Math.min(2.5, b.width)), sw = ring ? w / ringH : w / (2 * hw);
  // the waist at belt height: every point of the pants within the belt's band, seen from above
  const G = waist.geo, GP = G.positions; let top = -Infinity; for (let i = 1; i < GP.length; i += 3) top = Math.max(top, GP[i]);
  const yc = top - 0.6 * w + b.height, dip = Math.max(0, b.dip), lo = yc - dip - w / 2 - 0.01, hi = yc + w / 2 + 0.01, pts = [], band = [];
  for (let y = lo; y <= hi + 1e-6; y += 0.004) for (const g of G.groups) { const ix = g.indices || g; for (let t = 0; t + 2 < ix.length; t += 3) for (let e = 0; e < 3; e++) {
    const a = ix[t + e] * 3, c = ix[t + (e + 1) % 3] * 3, ya = GP[a + 1] - y, yb = GP[c + 1] - y;
    if ((ya < 0) !== (yb < 0)) { const f = ya / (ya - yb); pts.push([GP[a] + (GP[c] - GP[a]) * f, GP[a + 2] + (GP[c + 2] - GP[a + 2]) * f]); }
  } }
  for (let i = 0; i < GP.length / 3; i++) if (GP[i * 3 + 1] > lo - 0.03 && GP[i * 3 + 1] < hi + 0.03) band.push(i);
  if (pts.length < 6) throw new Error('Couldn\'t find your rider\'s waist (no pants or shorts at belt height).');
  // a belt bridges the dips like a rubber band: the convex outline, pushed out by the gap, corners rounded and smoothed
  let hull = convexHull2(pts); let cx = 0, cz = 0; for (const p of hull) { cx += p[0]; cz += p[1]; } cx /= hull.length; cz /= hull.length;
  const gap = 0.003 + b.fit, NB = 360, R = new Float64Array(NB);
  for (let k = 0; k < NB; k++) {   // radius of the outline in direction k (k = 0: the front, -z; then towards +x)
    const ang = k / NB * 2 * Math.PI, dx = Math.sin(ang), dz = -Math.cos(ang); let best = 0;
    for (let i = 0; i < hull.length; i++) { const p = hull[i], q = hull[(i + 1) % hull.length];
      const ex = q[0] - p[0], ez = q[1] - p[1], den = dx * ez - dz * ex; if (Math.abs(den) < 1e-12) continue;
      const tt = ((p[0] - cx) * ez - (p[1] - cz) * ex) / den, u = ((p[0] - cx) * dz - (p[1] - cz) * dx) / den;
      if (tt > 0 && u >= -1e-6 && u <= 1 + 1e-6) best = Math.max(best, tt); }
    R[k] = best;
  }
  for (let pass = 0; pass < 6; pass++) { const r0 = R.slice(); for (let k = 0; k < NB; k++) R[k] = Math.max(r0[k], (r0[(k + NB - 2) % NB] + r0[(k + NB - 1) % NB] + r0[k] + r0[(k + 1) % NB] + r0[(k + 2) % NB]) / 5); }
  // path around the waist, measured by length from the front
  const path = [], len = [0];
  for (let k = 0; k <= NB; k++) { const ang = k / NB * 2 * Math.PI, r = R[k % NB] + gap; path.push([cx + r * Math.sin(ang), cz - r * Math.cos(ang), ang]); if (k) len.push(len[k - 1] + Math.hypot(path[k][0] - path[k - 1][0], path[k][1] - path[k - 1][1])); }
  const C = len[NB];
  const at = a => {   // point, outward normal and direction of travel at length a (wraps round)
    const m = ((a % C) + C) % C; let k = 1; while (k < NB && len[k] < m) k++;
    const f = (m - len[k - 1]) / ((len[k] - len[k - 1]) || 1), p = path[k - 1], q = path[k], tx = q[0] - p[0], tz = q[1] - p[1], tl = Math.hypot(tx, tz) || 1;
    return { x: p[0] + tx * f, z: p[1] + tz * f, ang: p[2] + (q[2] - p[2]) * f, tx: tx / tl, tz: tz / tl, nx: tz / tl, nz: -tx / tl };
  };
  const tail = Math.max(0.03, Math.min(0.4, b.tail)), natural = (xb - mn[0]) * sw;
  const sl = natural < C + 0.05 ? (C + 0.05) / (xb - mn[0]) : Math.min(sw, (C + tail) / (xb - mn[0]));
  const P = new Float32Array(nV * 3), N = new Float32Array(nV * 3), UV = new Float32Array(nV * 2);
  const smooth = (a0, a1, x) => { const t = Math.max(0, Math.min(1, (x - a0) / (a1 - a0))); return t * t * (3 - 2 * t); };
  if (ring) {
    // the loop's own inside edge, by angle round its middle (0 = front, -z; then towards +x)
    const mcx = (mn[0] + mx[0]) / 2, mcz = (mn[2] + mx[2]) / 2, RB = 180, rin = new Float64Array(RB).fill(Infinity);
    const angOf = i => { let a = Math.atan2(MP[i * 3] - mcx, -(MP[i * 3 + 2] - mcz)); if (a < 0) a += 2 * Math.PI; return a; };
    for (let i = 0; i < nV; i++) { const k = Math.min(RB - 1, Math.floor(angOf(i) / (2 * Math.PI) * RB)), r = Math.hypot(MP[i * 3] - mcx, MP[i * 3 + 2] - mcz); if (r < rin[k]) rin[k] = r; }
    for (let k = 0; k < RB; k++) if (!isFinite(rin[k])) { let a = 1; while (a < RB && !isFinite(rin[(k + a) % RB]) && !isFinite(rin[(k - a + RB) % RB])) a++; rin[k] = isFinite(rin[(k + a) % RB]) ? rin[(k + a) % RB] : rin[(k - a + RB) % RB]; }
    const rs = rin.slice(); for (let k = 0; k < RB; k++) { let t = 0; for (let d = -3; d <= 3; d++) t += rs[(k + d + RB) % RB]; rin[k] = t / 7; }
    const rAt = a => { const f = a / (2 * Math.PI) * RB - 0.5, k0 = Math.floor(f), w2 = f - k0; return rin[(k0 + RB) % RB] * (1 - w2) + rin[(k0 + 1 + RB) % RB] * w2; };
    // how far round the loop each angle is (as a share of its length), so the buckle stays at the front and the rest spreads evenly
    const ML = [0]; let prevP = null;
    for (let k = 0; k <= RB; k++) { const a = k / RB * 2 * Math.PI, r = rAt(a), p = [r * Math.sin(a), -r * Math.cos(a)]; if (prevP) ML.push(ML[ML.length - 1] + Math.hypot(p[0] - prevP[0], p[1] - prevP[1])); prevP = p; }
    const MLt = ML[RB], share = a => { const f = a / (2 * Math.PI) * RB, k0 = Math.min(RB - 1, Math.floor(f)); return (ML[k0] + (ML[k0 + 1] - ML[k0]) * (f - k0)) / MLt; };
    for (let i = 0; i < nV; i++) {
      if (!(i & 1023)) yield 0.1 + 0.4 * i / nV;
      const a = angOf(i), r = Math.hypot(MP[i * 3] - mcx, MP[i * 3 + 2] - mcz), y = MP[i * 3 + 1], g = at(share(a) * C);
      let nx = g.nx, nz = g.nz; if (nx * (g.x - cx) + nz * (g.z - cz) < 0) { nx = -nx; nz = -nz; }
      const off = (r - rAt(a)) * sw, Y = yc - dip * (1 + Math.cos(g.ang)) / 2 + (y - ringY) * sw;
      P[i * 3] = g.x + nx * off; P[i * 3 + 1] = Y; P[i * 3 + 2] = g.z + nz * off;
      // normals: the model's (round the loop, outwards, up) at this angle -> the same on the waist
      const ta = [Math.cos(a), Math.sin(a)], oa = [Math.sin(a), -Math.cos(a)];   // travel and outward directions of the model loop in (x, z)
      const mnx = model.normals[i * 3], mny = model.normals[i * 3 + 1], mnz = model.normals[i * 3 + 2];
      const along = mnx * ta[0] + mnz * ta[1], out = mnx * oa[0] + mnz * oa[1];
      const ox = along * g.tx + out * nx, oz = along * g.tz + out * nz, ol = Math.hypot(ox, mny, oz) || 1;
      N[i * 3] = ox / ol; N[i * 3 + 1] = mny / ol; N[i * 3 + 2] = oz / ol;
      UV[i * 2] = model.uvs[i * 2]; UV[i * 2 + 1] = 1 - model.uvs[i * 2 + 1];
    }
  } else for (let i = 0; i < nV; i++) {
    if (!(i & 1023)) yield 0.1 + 0.4 * i / nV;
    const x = MP[i * 3], y = MP[i * 3 + 1], z = MP[i * 3 + 2], a = (xb - x) * sl, g = at(a);
    let nx = g.nx, nz = g.nz; if (nx * (g.x - cx) + nz * (g.z - cz) < 0) { nx = -nx; nz = -nz; }
    const over = smooth(C - 0.12, C - 0.02, a) * tk * sw * 1.3;   // the tail goes over the start of the strap
    const off = (y - y0) * sw + over, Y = yc - dip * (1 + Math.cos(g.ang)) / 2 + (z - zc) * sw;
    P[i * 3] = g.x + nx * off; P[i * 3 + 1] = Y; P[i * 3 + 2] = g.z + nz * off;
    // normals: the model's (along, out, across) -> (travel, outward, up)
    const mnx = model.normals[i * 3], mny = model.normals[i * 3 + 1], mnz = model.normals[i * 3 + 2];
    const ox = -g.tx * mnx + nx * mny, oz = -g.tz * mnx + nz * mny, oy = mnz, ol = Math.hypot(ox, oy, oz) || 1;
    N[i * 3] = ox / ol; N[i * 3 + 1] = oy / ol; N[i * 3 + 2] = oz / ol;
    UV[i * 2] = model.uvs[i * 2]; UV[i * 2 + 1] = 1 - model.uvs[i * 2 + 1];
  }
  // skin each point like the nearest bit of the pants, so the belt bends with them
  const J = new Float32Array(nV * 4), Wt = new Float32Array(nV * 4), wp = waist.part, remap = new Map(wp.boneNames.map((nm, j) => [j, boneIndexFor(A, host, nm)]));
  const rootIdx = boneIndexFor(A, host, 'root');
  for (let i = 0; i < nV; i++) {
    if (!(i & 1023)) yield 0.5 + 0.5 * i / nV;
    let best = -1, bd = Infinity; for (const j of band) { const dx = GP[j * 3] - P[i * 3], dy = GP[j * 3 + 1] - P[i * 3 + 1], dz = GP[j * 3 + 2] - P[i * 3 + 2], dd = dx * dx + dy * dy + dz * dz; if (dd < bd) { bd = dd; best = j; } }
    if (best >= 0 && G.joints && G.weights) for (let c = 0; c < 4; c++) { J[i * 4 + c] = remap.get(G.joints[best * 4 + c]) || 0; Wt[i * 4 + c] = G.weights[best * 4 + c]; }
    else { J[i * 4] = rootIdx; Wt[i * 4] = 1; }
  }
  // keep the triangles facing out whichever way the mapping turned them
  let flip = 0;
  const groups = model.groups.map(g => {
    const ix = g.indices, out = new Uint32Array(ix.length);
    if (!flip) for (let t = 0; t + 2 < ix.length && Math.abs(flip) < 50; t += 3) {
      const [a, b2, c] = [ix[t], ix[t + 1], ix[t + 2]];
      const e1 = [P[b2 * 3] - P[a * 3], P[b2 * 3 + 1] - P[a * 3 + 1], P[b2 * 3 + 2] - P[a * 3 + 2]], e2 = [P[c * 3] - P[a * 3], P[c * 3 + 1] - P[a * 3 + 1], P[c * 3 + 2] - P[a * 3 + 2]];
      const fn = V.cross(e1, e2), nn = [N[a * 3] + N[b2 * 3] + N[c * 3], N[a * 3 + 1] + N[b2 * 3 + 1] + N[c * 3 + 1], N[a * 3 + 2] + N[b2 * 3 + 2] + N[c * 3 + 2]];
      const dd = V.dot(fn, nn); if (Math.abs(dd) > 1e-12) flip += dd > 0 ? 1 : -1;
    }
    return { mat: g.mat, ix, out };
  });
  // a triangle faces the way its corners turn (as in the headphones: mirrored, then two corners swapped)
  const swap = flip < 0;
  for (const g of groups) for (let t = 0; t + 2 < g.ix.length; t += 3) { g.out[t] = g.ix[t]; g.out[t + 1] = swap ? g.ix[t + 2] : g.ix[t + 1]; g.out[t + 2] = swap ? g.ix[t + 1] : g.ix[t + 2]; }
  return { positions: P, normals: N, uvs: UV, joints: J, weights: Wt, groups: groups.map(g => ({ mat: g.mat, indices: g.out })), bone: 'root', info: { circumference: C, top, yc } };
}
/* a belt model of your own, laid out the way the belt fitter reads one: a straight strap along x (buckle at the +x
   end), its thickness along y (outer face +y), its width along z. A model that's already a loop (flat ring, y up) is left
   as it is. Strap axes come from its shape: longest = length, thinnest = thickness; the buckle is the bulkier end. */
function layOutBelt(model) {
  const P = model.positions, n = P.length / 3; let mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < n; i++) for (let a = 0; a < 3; a++) { mn[a] = Math.min(mn[a], P[i * 3 + a]); mx[a] = Math.max(mx[a], P[i * 3 + a]); }
  const H = mx[1] - mn[1]; if ((mx[0] - mn[0]) > 3 * H && (mx[2] - mn[2]) > 3 * H) return model;   // a loop already
  let c = [0, 0, 0]; for (let i = 0; i < n; i++) c = V.add(c, [P[i * 3], P[i * 3 + 1], P[i * 3 + 2]]); c = V.scale(c, 1 / n);
  const C = new Array(9).fill(0); for (let i = 0; i < n; i++) { const d = [P[i * 3] - c[0], P[i * 3 + 1] - c[1], P[i * 3 + 2] - c[2]]; for (let r = 0; r < 3; r++) for (let k = 0; k < 3; k++) C[r * 3 + k] += d[r] * d[k]; }
  const E = eig3(C); let L = V.norm(E[0].vec), T = V.norm(E[2].vec);
  const at = (ax, i) => ax[0] * (P[i * 3] - c[0]) + ax[1] * (P[i * 3 + 1] - c[1]) + ax[2] * (P[i * 3 + 2] - c[2]);
  let lo = Infinity, hi = -Infinity; for (let i = 0; i < n; i++) { const t = at(L, i); lo = Math.min(lo, t); hi = Math.max(hi, t); }
  const len = hi - lo || 1, spread = (a, b) => { let tl = Infinity, th = -Infinity, cnt = 0; for (let i = 0; i < n; i++) { const u = (at(L, i) - lo) / len; if (u < a || u > b) continue; const t = at(T, i); tl = Math.min(tl, t); th = Math.max(th, t); cnt++; } return cnt ? { th: th - tl, mid: (th + tl) / 2 } : { th: 0, mid: 0 }; };
  const e0 = spread(0, 0.1), e1 = spread(0.9, 1), body = spread(0.3, 0.7);
  if (e0.th > e1.th) L = V.scale(L, -1);   // buckle (bulkier end) at +x
  const buckle = e0.th > e1.th ? e0 : e1; if (buckle.mid - body.mid < 0) T = V.scale(T, -1);   // the buckle stands out on the outer face (+y)
  const Wd = V.cross(L, T), R = R3.T(R3.fromCols(L, T, Wd));   // model -> (x = L, y = T, z = W)
  const pos = new Float32Array(P.length), nor = new Float32Array(P.length);
  for (let i = 0; i < n; i++) { pos.set(R3.apply(R, [P[i * 3] - c[0], P[i * 3 + 1] - c[1], P[i * 3 + 2] - c[2]]), i * 3); nor.set(R3.apply(R, [model.normals[i * 3], model.normals[i * 3 + 1], model.normals[i * 3 + 2]]), i * 3); }
  return Object.assign({}, model, { positions: pos, normals: nor });
}
const buildAccGeo = (A, host, acc, getFile, parts = {}, log = () => {}) => newest(acc, stale => accGeo(A, host, acc, getFile, parts, log, stale));
async function accGeo(A, host, acc, getFile, parts, log, stale) {
  const m0 = await loadFromStore(getFile, acc.model, acc.extras), belt = acc.wrap === 'belt', m = belt ? layOutBelt(m0) : m0;
  const sayAcc = String(acc.name || 'the item').slice(0, 40); let a;
  if (belt) { const w = await waistShape(A, parts, getFile, acc.lower); if (!w) throw new Error('Wrapping it round the waist needs pants or shorts on your rider.'); a = await fit('belt', A, { part: host, model: m, acc, waist: w }, sayAcc, log, stale); }
  else a = await fit('acc', A, { part: host, model: m, acc }, sayAcc, log, stale);
  if (a.positions.length / 3 > HEAVY) await breath();
  let entries = null;
  if (acc.texture) { const tf = await getFile(acc.texture); if (tf) entries = [{ src: await imageFileToCanvas(new Uint8Array(tf.data), tf.type), color: [1, 1, 1, 1], verts: new Set(Array.from({ length: a.positions.length / 3 }, (_, i) => i)) }]; }
  if (!entries) entries = await modelEntries(m, a.groups, 0);
  if (stale()) throw STALE;
  return { geo: a, entries };
}
/* ---- waist gap filler: a band tucked under the shirt hem and the top of the pants ----
   f = {width: 1, color: '#rrggbb', match: 'pants'}  (width scales how far out it sits; match = wear the pants' fabric)
   pantsSrc: the pants texture actually worn (outfit / wardrobe design); falls back to the game's own pants texture */
function buildFillerGeo(A, f = {}, parts = {}, pantsSrc = null, onPart = null) {
  const host = accessoryHost(A), width = f.width || 1, match = f.match === 'pants';
  const pants = A.parts.find(p => p.id === 'pants'), shirt = A.parts.find(p => p.id === 'tshirt') || A.parts.find(p => p.id === 'hoodie');
  const band = (part, pick) => {   // vertices near the pants' top edge / the shirt's bottom edge
    if (!part) return null;
    const d = decodeMesh(part.mesh), sl = parts[part.id] || {}, xf = sl.xf;   // follow the pants / shirt where you moved them in the editor
    const P0 = sl.params && sl.params.len && LENGTH_FROM[part.id] ? adjustLength({ positions: d.positions }, LENGTH_FROM[part.id], sl.params.len).positions : d.positions;   // …and how long you made them
    const P = xf ? applyXf({ positions: P0, normals: null }, xf).positions : P0; let lo = Infinity, hi = -Infinity;
    for (let i = 1; i < P.length; i += 3) { lo = Math.min(lo, P[i]); hi = Math.max(hi, P[i]); }
    const edge = pick === 'top' ? hi : lo, pts = [];
    for (let i = 0; i < P.length; i += 3) if (Math.abs(P[i + 1] - edge) < 0.05) pts.push([P[i], P[i + 2]]);
    return { edge, pts };
  };
  const pb = band(pants, 'top') || { edge: 0.88, pts: [] }, sb = band(shirt, 'bottom') || { edge: 0.98, pts: [] };
  const all = pb.pts.concat(sb.pts);
  const cx = all.length ? all.reduce((a, p) => a + p[0], 0) / all.length : 0, cz = all.length ? all.reduce((a, p) => a + p[1], 0) / all.length : 0.005;
  const SEG = 32, TAU = Math.PI * 2;
  const profile = pts => {   // how far the clothes reach out at each angle around the waist
    const r = new Array(SEG).fill(0);
    for (const [x, z] of pts) { const a = Math.atan2(z - cz, x - cx), k = ((Math.round(a / TAU * SEG) % SEG) + SEG) % SEG; r[k] = Math.max(r[k], Math.hypot(x - cx, z - cz)); }
    for (let pass = 0; pass < SEG; pass++) for (let k = 0; k < SEG; k++) if (!r[k]) { const a = r[(k + SEG - 1) % SEG], b = r[(k + 1) % SEG]; if (a || b) r[k] = a && b ? (a + b) / 2 : a || b; }
    return r.map((v, k) => v || Math.hypot(0.2 * Math.cos(k / SEG * TAU), 0.145 * Math.sin(k / SEG * TAU)));
  };
  const rp = profile(pb.pts), rs = profile(sb.pts);
  const yLo = pb.edge - 0.035, yHi = sb.edge + 0.04;
  // tucked-in ends sit a little inside the clothes; at the pants rim and the shirt hem it reaches right out to them, so no lining peeks through
  // (clothes are low-poly: their flat panels sit ~4% inside their corners, so stay at 0.96 where we're under them)
  const rings = [[yLo, rp, 0.86], [pb.edge, rp, 0.96], [(pb.edge + sb.edge) / 2, rp.map((v, k) => (v + rs[k]) / 2), 0.98], [sb.edge, rs, 0.96], [yHi, rs, 0.86]].sort((a, b) => a[0] - b[0]);
  // match pants: each band point takes the pants' UV at the nearest spot just below the waistband (above it is mirrored down),
  // so the band wears the same fabric. Quads that straddle a UV seam get one flat sample instead of a smear.
  let uvAt = null;
  const pantsUV = match && pants ? (() => { const d = decodeMesh(pants.mesh); if (!d.uvs || !d.normals) return null;
    const xf = (parts.pants || {}).xf, g = xf ? applyXf({ positions: d.positions, normals: d.normals }, xf) : d, P = g.positions, N = g.normals, U = d.uvs, c = [];
    // triangle centres on the outside of the pants just below the waist (centres sit inside their UV island; vertices sit on its bleeding edge)
    for (const grp of d.groups) { const I = grp.indices || grp; for (let f = 0; f + 2 < I.length; f += 3) { const t = [I[f], I[f + 1], I[f + 2]];
      const y = (P[t[0] * 3 + 1] + P[t[1] * 3 + 1] + P[t[2] * 3 + 1]) / 3; if (!(y > pb.edge - 0.16 && y < pb.edge - 0.005)) continue;
      const x = (P[t[0] * 3] + P[t[1] * 3] + P[t[2] * 3]) / 3, z = (P[t[0] * 3 + 2] + P[t[1] * 3 + 2] + P[t[2] * 3 + 2]) / 3;
      if ((N[t[0] * 3] + N[t[1] * 3] + N[t[2] * 3]) * (x - cx) + (N[t[0] * 3 + 2] + N[t[1] * 3 + 2] + N[t[2] * 3 + 2]) * (z - cz) <= 0) continue;   // skip the inside lining / waist cap
      c.push([x, y, z, (U[t[0] * 2] + U[t[1] * 2] + U[t[2] * 2]) / 3, (U[t[0] * 2 + 1] + U[t[1] * 2 + 1] + U[t[2] * 2 + 1]) / 3]); } }
    // drop spots much more colourful than the fabric around them (trims, labels, edge bleed)
    const lk = partTexture(A, pants), img = lk && lk.tex && decodeTex(lk.tex);
    if (img && c.length > 6) {
      const col = q => { const px = Math.min(img.w - 1, Math.max(0, Math.round(q[3] * (img.w - 1)))), py = Math.min(img.h - 1, Math.max(0, Math.round((1 - q[4]) * (img.h - 1)))), k = (py * img.w + px) * 4; return [img.data[k], img.data[k + 1], img.data[k + 2]]; };
      const ch = c.map(q => { const v = col(q); return Math.max(...v) - Math.min(...v); }), med = ch.slice().sort((p, q) => p - q)[ch.length >> 1];   // colourfulness
      const keep = c.filter((q, i) => ch[i] < med + 90);   // patterns (camo: dark and light) stay; a bright trim on muted fabric goes
      if (keep.length >= 4) return keep;
    }
    return c.length ? c : null; })() : null;
  if (pantsUV) uvAt = (x, y, z) => {
    const top = pb.edge - 0.02, yy = y > top ? top - (y - top) * 0.8 : y; let best = null, bd = Infinity;
    for (const q of pantsUV) { const d = (q[0] - x) ** 2 + ((q[1] - yy) * 1.5) ** 2 + (q[2] - z) ** 2; if (d < bd) { bd = d; best = q; } }
    return [best[3], best[4]];
  };
  const pos = [], nor = [], uv = [], idx = [];
  for (const side of [1, -1]) {   // outside and inside, so it's solid from every angle
    const ring = [];
    for (const [y, r, inset] of rings) { const row = []; for (let k = 0; k <= SEG; k++) {
      const a = k / SEG * TAU, rad = r[k % SEG] * inset * width - (side < 0 ? 0.004 : 0), p = [cx + rad * Math.cos(a), y, cz + rad * Math.sin(a)];
      row.push({ p, n: [side * Math.cos(a), 0, side * Math.sin(a)], t: uvAt ? uvAt(p[0], p[1], p[2]) : [0.5, 0.5] }); } ring.push(row); }
    for (let i = 0; i < rings.length - 1; i++) for (let k = 0; k < SEG; k++) {
      const quad = [ring[i][k], ring[i][k + 1], ring[i + 1][k], ring[i + 1][k + 1]];
      let span = 0; for (const a of quad) for (const b of quad) span = Math.max(span, Math.abs(a.t[0] - b.t[0]) + Math.abs(a.t[1] - b.t[1]));
      const base = pos.length / 3;
      for (const v of quad) { pos.push(...v.p); nor.push(...v.n); uv.push(...(span > 0.08 ? quad[0].t : v.t)); }
      const [q, b, c, d] = [base, base + 1, base + 2, base + 3];
      if (side > 0) idx.push(q, c, b, b, c, d); else idx.push(q, b, c, b, d, c);
    }
  }
  const n = pos.length / 3, bi = boneIndexFor(A, onPart || host, 'root');
  const J = new Float32Array(n * 4), W = new Float32Array(n * 4); for (let i = 0; i < n; i++) { J[i * 4] = bi; W[i * 4] = 1; }
  if (uvAt && !pantsSrc) { const lk = partTexture(A, pants); pantsSrc = lk && lk.tex ? texToCanvas(lk.tex) : null; }
  let src = uvAt && pantsSrc;
  if (!src) { src = new OffscreenCanvas(8, 8); const g = src.getContext('2d'); g.fillStyle = /^#[0-9a-f]{6}$/i.test(f.color || '') ? f.color : '#0a0a0b'; g.fillRect(0, 0, 8, 8); }
  return {
    host,
    geo: { positions: Float32Array.from(pos), normals: Float32Array.from(nor), uvs: Float32Array.from(uv), joints: J, weights: W, groups: [{ mat: 0, indices: Uint32Array.from(idx) }], bone: 'root' },
    entries: [{ src, color: [1, 1, 1, 1], verts: new Set(Array.from({ length: n }, (_, i) => i)) }],
    matched: !!(uvAt && pantsSrc), uvMatched: !!uvAt,
  };
}
/* ---- the game's on-screen display (HUD), switchable while you play ----
   Uses only Unity's own UI parts: each item gets a "filled" Image and a Mask (its own image if it has one, else an invisible one),
   so setting the image's fill to 0 hides the item and everything inside it. The page does that through
   unityInstance.SendMessage('SSM_HUD_<item>_<n>', 'set_fillAmount', 0 | 1). recipe.hud = { speed: false, ... } (false = hidden). */
const HUD_ITEMS = {
  speed: /^Speedometer\d*$/,                                // the speed number(s): an invisible mask is added to it
  settings: /^(Web|Mobile)_LeftNav_MenuBtn$/,                // the orange gear (Esc still opens the menu): wrapped in a holder with the mask
  chat: /^(WebShowChatBtn|MobileShowChatBtn)$/,              // the chat button: wrapped too. The chat window itself fades live by its own script (main.js)
};
// these can't be switched live (they have their own picture; making it switchable spoils its look, and adding new objects crashes the game):
// they're shrunk to nothing when the game data is built, so they change on the next reload
const HUD_SCALE = {};   // nothing needs a reload any more (kept for items that can only be hidden when the data is built)
const HUD_WRAP = { settings: true, chat: true };
// room kept around a wrapped item, so things that hang over its edge aren't cut off by the mask (the chat button's red unread badge)
const HUD_PAD = { chat: 30 };
const HUD_SPLIT = { chat: 2 };   // its unread badge gets its own holder, numbered this many after the button's (see hudMasks)
function gameObjectsOf(sf) {   // [{pid, name, comps:[{fileId, pathId}]}]
  const u8 = sf.u8, dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength), le = sf.le, out = [];
  for (const [pid, o] of sf.byPid) {
    if (o.classId !== 1) continue;
    try {
      let p = o.start; const n = dv.getInt32(p, le); if (n < 0 || n > 64) continue; p += 4; const comps = [];
      for (let i = 0; i < n; i++) { comps.push({ fileId: dv.getInt32(p, le), pathId: dv.getBigInt64(p + 4, le) }); p += 12; }
      p += 4; const len = dv.getInt32(p, le); p += 4; if (len < 0 || len > 256) continue;
      out.push({ pid, o, name: new TextDecoder().decode(u8.subarray(p, p + len)), comps, nameEnd: p + len });
    } catch (e) { /* not a plain GameObject */ }
  }
  return out;
}
function monoScriptPids(A, names) {   // class name -> [pathId] of its MonoScript (in any file)
  const out = {};
  for (const sf of A.sfs) { const dv = new DataView(sf.u8.buffer, sf.u8.byteOffset, sf.u8.byteLength);
    for (const [pid, o] of sf.byPid) { if (o.classId !== 115) continue; const len = dv.getInt32(o.start, sf.le); if (len <= 0 || len > 64) continue;
      const nm = new TextDecoder().decode(sf.u8.subarray(o.start + 4, o.start + 4 + len)); if (names.includes(nm)) (out[nm] = out[nm] || []).push(pid); } }
  return out;
}
/* ---- sky: the game's day and night skyboxes are Cubemaps (6 square faces). We wrap your own 360° panorama image
   onto new faces and write them back as plain RGBA.
   sky = { source:'game'|'image', image:fileId, rotation, brightness, saturation, tint:'#rrggbb', matchFog, night } */
const SKY_DEFAULT = { source: 'game', rotation: 0, brightness: 100, saturation: 100, tint: '#ffffff', matchFog: true, night: 'same' };
const SKY_FACE = 512;
const SKY_FIX = { flipRows: false, swapX: false };   // how Unity lays out cubemap faces in memory (checked in the game: rows top-down)
const hex3 = (h, d = [1, 1, 1]) => { const m = /^#?([0-9a-f]{6})$/i.exec(h || ''); if (!m) return d; const v = parseInt(m[1], 16); return [(v >> 16 & 255) / 255, (v >> 8 & 255) / 255, (v & 255) / 255]; };
function sfExternals(sf) {
  if (sf._ext) return sf._ext;
  const u = sf.u8, dv = new DataView(u.buffer, u.byteOffset, u.byteLength), TD = new TextDecoder(); let p = sf.tableEnd;
  const n = dv.getInt32(p, sf.le); p += 4; for (let i = 0; i < n; i++) { p += 4; p = (p + 3) & ~3; p += 8; }
  const m = dv.getInt32(p, sf.le); p += 4; const out = [];
  const cstr = () => { let e = p; while (u[e]) e++; const v = TD.decode(u.subarray(p, e)); p = e + 1; return v; };
  for (let i = 0; i < m; i++) { cstr(); p += 20; out.push(cstr()); }
  return (sf._ext = out);
}
function resolvePPtr(A, sf, fileId, pathId) {
  if (fileId === 0) return { sf, obj: sf.byPid.get(pathId) };
  const path = (sfExternals(sf)[fileId - 1] || '').toLowerCase(), t = A.sfs.find(x => path.endsWith(x.name.toLowerCase()));
  return t ? { sf: t, obj: t.byPid.get(pathId) } : null;
}
function readCube(sf, o) {
  const u = sf.u8, dv = new DataView(u.buffer, u.byteOffset, u.byteLength), TD = new TextDecoder(); let p = o.start;
  const al = () => { p = o.start + ((p - o.start + 3) & ~3); }, i32 = () => { const v = dv.getInt32(p, true); p += 4; return v; };
  const str = () => { const l = i32(); const v = TD.decode(u.subarray(p, p + l)); p += l; al(); return v; };
  const t = { sf, obj: o }; t.name = str(); p += sf.u6 ? 1 : 6; al();
  t.wPos = p; t.width = i32(); t.height = i32(); i32(); i32(); t.format = i32(); t.mipCount = i32();
  t.afterMip = p; p += 3; al(); str(); p += 1; al(); i32();
  t.imgCountPos = p; t.imageCount = i32(); i32(); p += 24; i32(); i32();
  t.blobPos = p; const pb = i32(); p += pb; al(); const ds = i32(); p += ds; al(); p += 12; str();
  t.srcPos = p; const n = i32(); p += n * 12;
  if (p !== o.start + o.size || t.imageCount !== 6) throw new Error('Cubemap layout mismatch');
  return t;
}
function writeCube(t, faces) {   // faces: [6][mips {w,h,data RGBA}]
  const s = t.sf.u8, o = t.obj, faceBytes = faces[0].reduce((a, m) => a + m.data.length, 0), total = faceBytes * 6;
  const w = new Writer(total + 4096);
  w.bytes(s.subarray(o.start, t.wPos));
  w.i32(faces[0][0].w); w.i32(faces[0][0].h); w.i32(faceBytes); w.i32(0); w.i32(4); w.i32(faces[0].length);
  w.bytes(s.subarray(t.afterMip, t.imgCountPos)); w.i32(6); w.bytes(s.subarray(t.imgCountPos + 4, t.blobPos));
  w.i32(0); w.i32(total); for (const f of faces) for (const m of f) w.bytes(m.data); w.align(4);
  w.i64(0); w.u32(0); w.str('');
  w.bytes(s.subarray(t.srcPos, o.start + o.size));
  return w.out();
}
// where the game keeps its skies: the AtmosphereHandler (day sky, night sky, fog colours)
function skyTargets(A) {
  const pids = (monoScriptPids(A, ['AtmosphereHandler']).AtmosphereHandler || []);
  for (const sf of A.sfs) { const dv = new DataView(sf.u8.buffer, sf.u8.byteOffset, sf.u8.byteLength);
    for (const o of sf.objs) { if (o.classId !== 114 || !pids.includes(dv.getBigInt64(o.start + 20, sf.le))) continue;
      const base = 32 + ((dv.getInt32(o.start + 28, sf.le) + 3) & ~3), b0 = o.start + base;   // fields start after m_Name
      const cubes = [];
      for (const [kind, off] of [['day', 12], ['night', 24]]) {
        const mat = resolvePPtr(A, sf, dv.getInt32(b0 + off, sf.le), dv.getBigInt64(b0 + off + 4, sf.le)); if (!mat || !mat.obj || mat.obj.classId !== 21) continue;
        let m; try { m = readMaterial(mat.sf, mat.obj); } catch (e) { continue; }
        const env = m.texEnvs.find(e => e.key === '_Tex' && e.pathId); if (!env) continue;
        const tex = resolvePPtr(A, mat.sf, env.fileId, env.pathId); if (!tex || !tex.obj || tex.obj.classId !== 89) continue;
        cubes.push({ kind, sf: tex.sf, obj: tex.obj });
      }
      return { atm: { sf, obj: o, base }, cubes };
    } }
  return null;
}
// direction for texel (x, y) of face f (y = 0 top row), Unity's +X, -X, +Y, -Y, +Z, -Z
function cubeDir(f, x, y, n) {
  let s = 2 * (x + 0.5) / n - 1; const t = 2 * (y + 0.5) / n - 1; if (SKY_FIX.swapX) s = -s;
  const d = f === 0 ? [1, -t, -s] : f === 1 ? [-1, -t, s] : f === 2 ? [s, 1, t] : f === 3 ? [s, -1, -t] : f === 4 ? [s, -t, 1] : [-s, -t, -1];
  const l = Math.hypot(d[0], d[1], d[2]); return [d[0] / l, d[1] / l, d[2] / l];
}
// your sky: returns colour (0..1 rgb) for a direction. img = {w,h,data}: the panorama
function skySampler(sky0, img) {
  const k = Object.assign({}, SKY_DEFAULT, sky0 || {});
  const tint = hex3(k.tint);
  const rot = (+k.rotation || 0) * Math.PI / 180, cr = Math.cos(rot), sr = Math.sin(rot);
  const bright = (+k.brightness || 100) / 100, sat = (+k.saturation === 0 ? 0 : (+k.saturation || 100)) / 100;
  const sampleImg = (d) => {   // equirectangular: middle of the image = straight ahead (+Z)
    const u = 0.5 + Math.atan2(d[0], d[2]) / (2 * Math.PI), v = 0.5 - Math.asin(Math.max(-1, Math.min(1, d[1]))) / Math.PI;
    const fx = u * img.w - 0.5, fy = v * img.h - 0.5, x0 = Math.floor(fx), y0 = Math.max(0, Math.min(img.h - 1, Math.floor(fy))), y1 = Math.min(img.h - 1, y0 + 1), ax = fx - x0, ay = Math.max(0, Math.min(1, fy - y0));
    const px = (x, y) => { x = ((x % img.w) + img.w) % img.w; const i = (y * img.w + x) * 4; return [img.data[i] / 255, img.data[i + 1] / 255, img.data[i + 2] / 255]; };
    const a = px(x0, y0), b = px(x0 + 1, y0), c = px(x0, y1), e = px(x0 + 1, y1);
    return [0, 1, 2].map(j => (a[j] * (1 - ax) + b[j] * ax) * (1 - ay) + (c[j] * (1 - ax) + e[j] * ax) * ay);
  };
  return d0 => {
    const d = [d0[0] * cr - d0[2] * sr, d0[1], d0[0] * sr + d0[2] * cr];
    const c = img ? sampleImg(d) : [0.5, 0.5, 0.5];
    // brightness / saturation / tint
    const l = 0.299 * c[0] + 0.587 * c[1] + 0.114 * c[2];
    return [0, 1, 2].map(j => Math.max(0, Math.min(1, (l + (c[j] - l) * sat) * bright * tint[j])));
  };
}
function skyFaces(sampler, n = SKY_FACE) {
  const faces = [];
  for (let f = 0; f < 6; f++) {
    const data = new Uint8Array(n * n * 4);
    for (let y = 0; y < n; y++) { const row = SKY_FIX.flipRows ? n - 1 - y : y;
      for (let x = 0; x < n; x++) { const c = sampler(cubeDir(f, x, y, n)), i = (row * n + x) * 4; data[i] = c[0] * 255 + 0.5; data[i + 1] = c[1] * 255 + 0.5; data[i + 2] = c[2] * 255 + 0.5; data[i + 3] = 255; } }
    const mips = [{ w: n, h: n, data }];
    for (let m = n; m > 1;) { const p = mips[mips.length - 1], h = m >> 1, d2 = new Uint8Array(h * h * 4);
      for (let y = 0; y < h; y++) for (let x = 0; x < h; x++) for (let j = 0; j < 4; j++) { const a = ((2 * y) * m + 2 * x) * 4 + j; d2[(y * h + x) * 4 + j] = (p.data[a] + p.data[a + 4] + p.data[a + m * 4] + p.data[a + m * 4 + 4] + 2) >> 2; }
      mips.push({ w: h, h, data: d2 }); m = h; }
    faces.push(mips);
  }
  return faces;
}
// the horizon colour (for fog that melts into the sky)
function skyHorizon(sampler) { const acc = [0, 0, 0]; let n = 0; for (let a = 0; a < 32; a++) for (const e of [0.02, 0.06]) { const az = a / 32 * Math.PI * 2, d = [Math.cos(e) * Math.sin(az), Math.sin(e), Math.cos(e) * Math.cos(az)], c = sampler(d); acc[0] += c[0]; acc[1] += c[1]; acc[2] += c[2]; n++; } return acc.map(v => v / n); }
async function applySky(A, add, report, sky, getFile) {
  const tg = skyTargets(A); if (!tg || !tg.cubes.length) { report.push('sky: not found in this game version'); return; }
  let img = null;
  if (sky.source === 'image' && sky.image) { const f = await getFile(sky.image); if (f) { const cv = await imageFileToCanvas(new Uint8Array(f.data), f.type); const g = cv.getContext('2d'); img = { w: cv.width, h: cv.height, data: g.getImageData(0, 0, cv.width, cv.height).data }; } }
  if (!img) { report.push('sky: your sky image is missing'); return; }
  const sampler = skySampler(sky, img), faces = skyFaces(sampler);
  for (const c of tg.cubes) { if (c.kind === 'night' && sky.night === 'game') continue;
    let t; try { t = readCube(c.sf, c.obj); } catch (e) { report.push('sky: ' + e.message); continue; }
    add(c.sf, c.obj, writeCube(t, faces)); }
  if (sky.matchFog !== false) {   // fog colour = the sky at the horizon (day), a darker version at night
    const h = skyHorizon(sampler), o = tg.atm.obj, sf = tg.atm.sf, b = sf.u8.slice(o.start, o.start + o.size), dv = new DataView(b.buffer), base = tg.atm.base;
    for (let j = 0; j < 3; j++) { dv.setFloat32(base + 64 + j * 4, h[j], true); if (sky.night !== 'game') dv.setFloat32(base + 96 + j * 4, h[j] * 0.3, true); }
    add(sf, o, b);
  }
  report.push('sky: your panorama' + (sky.night === 'game' ? ' (day)' : ' (day and night)'));
}
function hudMasks(A, add, report, allowWrap = false) {
  const scripts = monoScriptPids(A, ['Image', 'Mask']);
  for (const sf of A.sfs) {
    if (!/^level\d+$/.test(sf.name || '')) continue;
    const u8 = sf.u8, dvS = new DataView(u8.buffer, u8.byteOffset, u8.byteLength), le = sf.le;
    const isScript = (o, nm) => o && o.classId === 114 && (scripts[nm] || []).includes(dvS.getBigInt64(o.start + 20, le));
    const gos = gameObjectsOf(sf);
    const targets = []; for (const g of gos) for (const [k, re] of Object.entries(HUD_ITEMS)) if (re.test(g.name) && (allowWrap || !HUD_WRAP[k])) targets.push([k, g]);
    if (!targets.length) continue;
    const objs = [...sf.byPid.values()];
    const imgT = objs.find(o => isScript(o, 'Image') && o.size === 136 && dvS.getInt32(o.start + 0x54, le) === 0);
    const maskT = objs.find(o => isScript(o, 'Mask') && o.size === 36);
    if (!imgT || !maskT) { report.push('hud: the game changed, game screen switches unavailable in ' + sf.name); continue; }
    const rtOf = g => { const c = g.comps.find(c => { const o = sf.byPid.get(c.pathId); return o && o.classId === 224; }); return c && sf.byPid.get(c.pathId); };
    const crOf = g => { const c = g.comps.find(c => { const o = sf.byPid.get(c.pathId); return o && o.classId === 222; }); return c && sf.byPid.get(c.pathId); };
    const pending = new Map();   // edited objects (a parent can have more than one wrapped child)
    const bytesOf = o => pending.get(o) || u8.slice(o.start, o.start + o.size);
    const put = (o, b) => { pending.set(o, b); };
    const newObj = (classId, bytes, typeIndex) => { const pid = newPathId(sf); sf.adds.push({ pathId: pid, classId, typeIndex, bytes }); return pid; };
    const maskImage = goPid => { const b = u8.slice(imgT.start, imgT.start + imgT.size), dv = new DataView(b.buffer); dv.setInt32(0, 0, le); dv.setBigInt64(4, goPid, le);
      dv.setUint8(0x3c, 0); dv.setInt32(0x64, 3, le); dv.setInt32(0x70, 0, le); dv.setFloat32(0x74, 1, le); dv.setInt32(0x7c, 0, le); return b; };   // invisible, no clicks, Filled, full
    const maskComp = goPid => { const b = u8.slice(maskT.start, maskT.start + maskT.size), dv = new DataView(b.buffer); dv.setInt32(0, 0, le); dv.setBigInt64(4, goPid, le); dv.setUint8(32, 0); return b; };
    const goBytes = (comps, layerSrc, name, tailSrc) => {   // a GameObject with these components and name
      const nb = new TextEncoder().encode(name), b = new Uint8Array(4 + comps.length * 12 + 4 + 4 + ((nb.length + 3) & ~3) + tailSrc.length), dv = new DataView(b.buffer); let p = 0;
      dv.setInt32(p, comps.length, le); p += 4; for (const c of comps) { dv.setInt32(p, 0, le); dv.setBigInt64(p + 4, c, le); p += 12; }
      b.set(layerSrc, p); p += 4; dv.setInt32(p, nb.length, le); p += 4; b.set(nb, p); p += (nb.length + 3) & ~3; b.set(tailSrc, p); return b;
    };
    const goByPid = new Map(gos.map(x => [x.pid, x]));
    const rtBytes = (goPid, kids, father, anchors, tailSrc) => {   // a RectTransform at the origin (no turn, scale 1)
      const b = new Uint8Array(56 + kids.length * 12 + 12 + tailSrc.length), d = new DataView(b.buffer);
      d.setInt32(0, 0, le); d.setBigInt64(4, goPid, le); d.setFloat32(24, 1, le); d.setFloat32(40, 1, le); d.setFloat32(44, 1, le); d.setFloat32(48, 1, le);
      d.setInt32(52, kids.length, le); kids.forEach((c, i) => { d.setInt32(56 + i * 12, 0, le); d.setBigInt64(60 + i * 12, c, le); });
      const f = 56 + kids.length * 12; d.setInt32(f, 0, le); d.setBigInt64(f + 4, father, le);
      b.set(tailSrc, f + 12); anchors.forEach((v, i) => d.setFloat32(f + 12 + i * 4, v, le)); return b;
    };
    // the chat button: in its holder exactly as before (cropped like the gear), but its unread badge moves out of the
    // button into a holder of its own next to it, so the crop can't cut it off. That holder is a game screen switch too
    // (named after the button's, numbered on from them), with room on the badge's side; inside it, a frame the button's
    // size puts the badge on the same corner as before.
    //   parent -> SSM_HUD_chat_n (switch, crop) -> button
    //          -> SSM_HUD_chat_n+2 (switch, roomy) -> frame -> unread badge
    function splitOut(rt, wRt, parent, crb, layer, wTail, pad, piv, badgeName) {
      const rb = bytesOf(rt), rdv = new DataView(rb.buffer), n = rdv.getInt32(52, le), kids = [];
      for (let i = 0; i < n; i++) kids.push(rdv.getBigInt64(60 + i * 12, le));
      const dvU = new DataView(u8.buffer, u8.byteOffset);
      const badgePid = kids.find(c => { const o = sf.byPid.get(c), x = o && goByPid.get(dvU.getBigInt64(o.start + 4, le)); return x && /badge/i.test(x.name); });
      const badge = badgePid !== undefined && sf.byPid.get(badgePid); if (!badge) return;
      const tailSrc = rb.slice(56 + n * 12 + 12);
      const bhGo = newPathId(sf), bhRt = newPathId(sf), fGo = newPathId(sf), fRt = newPathId(sf);
      // the button, without the badge
      const nb = rtBytes(0n, kids.filter(c => c !== badgePid), 0n, [], tailSrc); nb.set(rb.subarray(0, 52)); new DataView(nb.buffer).setBigInt64(56 + (n - 1) * 12 + 4, rdv.getBigInt64(56 + n * 12 + 4, le), le); put(rt, nb);
      // the badge: in the frame, switched off until the game shows it for unread messages (it used to vanish with the
      // button when the game hides the button, as in singleplayer)
      const bb = bytesOf(badge), bdv = new DataView(bb.buffer), bn = bdv.getInt32(52, le); bdv.setInt32(56 + bn * 12, 0, le); bdv.setBigInt64(56 + bn * 12 + 4, fRt, le); put(badge, bb);
      const bGo = goByPid.get(dvU.getBigInt64(badge.start + 4, le));
      if (bGo) { const gb = bytesOf(bGo.o), act = ((bGo.nameEnd - bGo.o.start + 3) & ~3) + 2; if (act < gb.length) { gb[act] = 0; put(bGo.o, gb); } }
      // badge holder: the button holder's place and size, grown by pad away from its pivot (toward the badge)
      const h = sf.adds.find(a => a.pathId === wRt).bytes, hdv = new DataView(h.buffer), hn = hdv.getInt32(52, le), hTail = h.slice(56 + hn * 12 + 12);
      const bh = rtBytes(bhGo, [fRt], parent.pathId, [], hTail), bhd = new DataView(bh.buffer); bh.set(h.subarray(12, 52), 12);
      for (const ax of [0, 1]) bhd.setFloat32(56 + 12 + 12 + 24 + ax * 4, bhd.getFloat32(56 + 12 + 12 + 24 + ax * 4, le) + pad, le);
      sf.adds.push({ pathId: bhRt, classId: 224, bytes: bh });
      sf.adds.push({ pathId: fRt, classId: 224, bytes: rtBytes(fGo, [badgePid], bhRt, [0, 0, 1, 1, 0, 0, -pad, -pad, piv[0], piv[1]], tailSrc) });
      // the parent lists it right after the button's holder (drawn after it, so the badge is on top)
      const pb = bytesOf(parent), pdv = new DataView(pb.buffer), pk = pdv.getInt32(52, le), pl = [];
      for (let i = 0; i < pk; i++) { const c = pdv.getBigInt64(60 + i * 12, le); pl.push(c); if (c === wRt) pl.push(bhRt); }
      const np = rtBytes(0n, pl, pdv.getBigInt64(56 + pk * 12 + 4, le), [], pb.slice(56 + pk * 12 + 12)); np.set(pb.subarray(0, 52)); put(parent, np);
      const c2 = crb.slice(); new DataView(c2.buffer).setBigInt64(4, bhGo, le);
      const bCr = newObj(222, c2), bImg = newObj(114, maskImage(bhGo), imgT.typeIndex), bMask = newObj(114, maskComp(bhGo), maskT.typeIndex);
      sf.adds.push({ pathId: bhGo, classId: 1, bytes: goBytes([bhRt, bCr, bImg, bMask], layer, badgeName, wTail) });
      sf.adds.push({ pathId: fGo, classId: 1, bytes: goBytes([fRt], layer, 'SSM_badge_frame', wTail) });
    }
    const count = {};
    for (const [k, g] of targets) {
      const n = count[k] = (count[k] || 0) + 1, newName = 'SSM_HUD_' + k + '_' + n;
      const layerPos = g.o.start + 4 + g.comps.length * 12, layer = u8.slice(layerPos, layerPos + 4);
      const tail = u8.slice(((g.nameEnd - g.o.start + 3) & ~3) + g.o.start, g.o.start + g.o.size);   // tag, active
      if (!HUD_WRAP[k]) {
        // add an invisible filled mask image to the object itself (it must have no picture of its own)
        if (g.comps.some(c => isScript(sf.byPid.get(c.pathId), 'Image'))) continue;
        const img = newObj(114, maskImage(g.pid), imgT.typeIndex), mask = newObj(114, maskComp(g.pid), maskT.typeIndex);
        put(g.o, goBytes([...g.comps.map(c => c.pathId), img, mask], layer, newName, tail));
        continue;
      }
      // wrap: a new holder takes the object's place and layout; the object fills the holder, untouched otherwise
      const rt = rtOf(g), cr = crOf(g) || objs.find(o => o.classId === 222); if (!rt || !cr) continue;   // no renderer of its own: borrow any as a template
      const rb = u8.slice(rt.start, rt.start + rt.size), rdv = new DataView(rb.buffer), nKids = rdv.getInt32(52, le), fOff = 56 + nKids * 12, aOff = fOff + 12;
      const parentPid = rdv.getBigInt64(fOff + 4, le), parent = sf.byPid.get(parentPid); if (!parent || parent.classId !== 224) continue;
      const wGo = newPathId(sf), wRt = newPathId(sf);
      // holder RectTransform: the object's position, rotation, scale and anchors; one child (the object)
      const hb = new Uint8Array(56 + 12 + 12 + (rb.length - aOff)), hdv = new DataView(hb.buffer);
      hb.set(rb.subarray(0, 52)); hdv.setInt32(0, 0, le); hdv.setBigInt64(4, wGo, le);
      hdv.setInt32(52, 1, le); hdv.setInt32(56, 0, le); hdv.setBigInt64(60, rt.pathId, le);
      hb.set(rb.subarray(fOff, fOff + 12), 68); hb.set(rb.subarray(aOff), 80);
      // extra room for things that hang over the edge (the chat button's unread badge). The holder grows away from
      // its pivot, so the object keeps its place with its position at 0 (the game resets that position as it runs)
      const pad = HUD_SPLIT[k] ? 0 : HUD_PAD[k] || 0;   // (split: the room goes to the badge's own holder instead)
      if (pad) for (const ax of [0, 1]) hdv.setFloat32(80 + 24 + ax * 4, hdv.getFloat32(80 + 24 + ax * 4, le) + pad, le);
      sf.adds.push({ pathId: wRt, classId: 224, bytes: hb });
      // the object: fills its holder (anchors 0..1, no offset), sits at the holder's origin
      rdv.setFloat32(12, 0, le); rdv.setFloat32(16, 0, le); rdv.setFloat32(20, 0, le); rdv.setFloat32(24, 1, le);   // rotation
      rdv.setFloat32(28, 0, le); rdv.setFloat32(32, 0, le); rdv.setFloat32(36, 0, le);                               // position
      rdv.setFloat32(40, 1, le); rdv.setFloat32(44, 1, le); rdv.setFloat32(48, 1, le);                               // scale
      rdv.setInt32(fOff, 0, le); rdv.setBigInt64(fOff + 4, wRt, le);
      const piv = [rdv.getFloat32(aOff + 32, le), rdv.getFloat32(aOff + 36, le)];
      [0, 0, 1, 1, 0, 0, 0, 0].forEach((v, i) => rdv.setFloat32(aOff + i * 4, v, le)); rdv.setFloat32(aOff + 32, piv[0], le); rdv.setFloat32(aOff + 36, piv[1], le);
      if (pad) for (const ax of [0, 1]) { rdv.setFloat32(aOff + 16 + ax * 4, 0, le); rdv.setFloat32(aOff + 24 + ax * 4, -pad, le); }   // the object: the holder minus the extra room, position 0
      put(rt, rb);
      // the parent lists the holder where the object was
      const pb = bytesOf(parent), pdv = new DataView(pb.buffer), pk = pdv.getInt32(52, le);
      for (let i = 0; i < pk; i++) if (pdv.getBigInt64(56 + i * 12 + 4, le) === rt.pathId) { pdv.setInt32(56 + i * 12, 0, le); pdv.setBigInt64(56 + i * 12 + 4, wRt, le); }
      put(parent, pb);
      // holder: CanvasRenderer, invisible filled Image, Mask; active
      const crb = u8.slice(cr.start, cr.start + cr.size), cdv = new DataView(crb.buffer); cdv.setInt32(0, 0, le); cdv.setBigInt64(4, wGo, le);
      const wCr = newObj(222, crb), wImg = newObj(114, maskImage(wGo), imgT.typeIndex), wMask = newObj(114, maskComp(wGo), maskT.typeIndex);
      const wTail = tail.slice(); if (wTail.length >= 3) wTail[2] = 1;
      sf.adds.push({ pathId: wGo, classId: 1, bytes: goBytes([wRt, wCr, wImg, wMask], layer, newName, wTail) });
      if (HUD_SPLIT[k]) splitOut(rt, wRt, parent, crb, layer, wTail, HUD_PAD[k] || 0, piv, 'SSM_HUD_' + k + '_' + (n + HUD_SPLIT[k]));
    }
    for (const [o, b] of pending) add(sf, o, b);
    report.push('hud: game screen switches for ' + Object.entries(count).map(([k, n]) => k + ' (' + n + ')').join(', '));
  }
}
/* ---- the finished game data, read back before the game gets it ----
   Everything is looked up again from the finished bytes alone, the way the game does it: the package, each file's table of
   objects, and everything that was changed. Only tables are read and only a few untouched objects compared, so it takes a
   moment, not seconds. Throws with the reason when anything doesn't hold. */
function checkBuild(out, files, bundle, repl) {
  const bad = why => { throw new Error(why); }, eq = (a, b, n) => { for (let i = 0; i < n; i++) if (a[i] !== b[i]) return false; return true; };
  const got = readWebData(out); if (got.length !== files.length) bad('files are missing');
  got.forEach((f, i) => { if (f.name !== files[i].name || f.data.length !== files[i].data.length) bad(f.name + ' has the wrong size'); });
  // the package: read in place (it's written uncompressed)
  const u8 = got.find(f => f.name === 'data.unity3d').data, r = new Reader(u8, false);
  if (r.cstr() !== 'UnityFS' || r.u32() !== bundle.version || r.cstr() !== bundle.uv || r.cstr() !== bundle.rev || r.i64() !== u8.length) bad('the package\'s header is wrong');
  r.u32(); r.u32(); r.u32(); r.align(16); r.p += 16; let total = 0; for (let n = r.i32(); n > 0; n--) { total += r.u32(); r.p += 6; }
  const nodes = []; for (let n = r.i32(); n > 0; n--) nodes.push({ off: r.i64(), size: r.i64(), flags: r.u32(), name: r.cstr() });
  r.align(16); const base = r.p; if (base + total !== u8.length || nodes.length !== bundle.nodes.length) bad('the package\'s list is wrong');
  let end = 0; nodes.forEach((n, i) => { const b = bundle.nodes[i]; if (n.name !== b.name || n.flags !== b.flags || n.size !== b.data.length || n.off !== end) bad(n.name + ' is in the wrong place'); end += n.size; }); if (end !== total) bad('the package\'s size is wrong');
  for (const [sf, map] of repl) {
    const i = bundle.nodes.indexOf(sf.node), d = u8.subarray(base + nodes[i].off, base + nodes[i].off + nodes[i].size), g = readSF(d, sf.name), adds = new Map(sf.adds.map(a => [a.pathId, a]));
    if (g.objs.length !== sf.objs.length + adds.size || g.byPid.size !== g.objs.length || g.types.length !== sf.types.length) bad(sf.name + ' has the wrong number of objects');
    // no object overlaps another or runs past the end
    let at = g.dataOffset; for (const o of g.objs.slice().sort((a, b) => a.start - b.start || a.size - b.size)) { if (o.start < at || o.start % 8 || o.start + o.size > d.length) bad(sf.name + ' has objects in each other\'s way'); at = o.start + o.size; }
    const step = Math.max(1, Math.floor(sf.objs.length / 200));
    g.objs.forEach((o, k) => {
      const was = sf.objs[k], add = was ? null : adds.get(o.pathId), put = was ? map.get(was) : add && add.bytes; if (!was && !add) bad(sf.name + ' has an unknown object');
      const src = put || sf.u8.subarray(was.start, was.start + was.size), cls = was ? was.classId : add.classId;
      if (was && o.pathId !== was.pathId || o.classId !== cls || o.size !== src.length) bad('object ' + o.pathId + ' in ' + sf.name + ' is wrong');
      if (!put) { if (k % step === 0 && !eq(d.subarray(o.start, o.start + o.size), src, Math.min(64, o.size))) bad('an untouched object in ' + sf.name + ' changed'); return; }
      // what was changed is read the way the game reads it
      if (cls === 43) {
        const m = readMesh(g, o), L = streamLayout(m.channels, m.vertexCount), wide = m.indexFormat ? 4 : 2, ix = new (m.indexFormat ? Uint32Array : Uint16Array)(m.indexBuffer.buffer, 0, m.indexBuffer.length / wide);
        if (L.size !== m.vertexData.length || m.indexBuffer.length % wide) bad('the shape ' + m.name + ' is incomplete');
        for (const s of m.subMeshes) if (s.firstByte + s.indexCount * wide > m.indexBuffer.length || s.indexCount % 3) bad('the shape ' + m.name + ' has a broken list of triangles');
        let mx = -1; for (let i2 = 0; i2 < ix.length; i2++) if (ix[i2] > mx) mx = ix[i2]; if (mx >= m.vertexCount) bad('the shape ' + m.name + ' uses points it doesn\'t have');
      } else if (cls === 137) { const s = readSMR(g, o), mo = s.mesh.fileId === 0 && g.byPid.get(s.mesh.pathId); if (s.mesh.fileId === 0 && s.mesh.pathId !== 0n && (!mo || mo.classId !== 43)) bad('a renderer lost its shape');
        const dv = new DataView(d.buffer, d.byteOffset, d.byteLength), p = o.start + smrMats(g); for (let k2 = 0; k2 < dv.getInt32(p, g.le); k2++) { const pid = dv.getBigInt64(p + 8 + k2 * 12, g.le), mt = g.byPid.get(pid); if (dv.getInt32(p + 4 + k2 * 12, g.le) === 0 && pid !== 0n && (!mt || mt.classId !== 21)) bad('a renderer lost its material'); }
      } else if (cls === 21 && add) { for (const e of readMaterial(g, o).texEnvs) if (e.fileId === 0 && e.pathId !== 0n && !g.byPid.has(e.pathId) && MAIN_TEX_RE.test(e.key)) bad('a material lost its picture'); }
      else if (cls === 28 && add) { const t = readTex(g, o); let n = 0; for (let w = t.width, h = t.height, k2 = 0; k2 < t.mipCount; k2++) { n += w * h * 4; w = Math.max(1, w >> 1); h = Math.max(1, h >> 1); } if (n !== t.data.length) bad('the picture ' + t.name + ' is incomplete'); }
    });
  }
}
// what the player is told when models can't work with this version of the game (window.__ssmHealth.models)
const trouble = { rider: false, parts: false, build: false }; let said = null;
const KNOWN = ['body_head', 'eyes', 'hoodie', 'tshirt', 'pants', 'shorts', 'helmet', 'beanie', 'goggles', 'left_ski', 'right_ski'];   // the game's own names for the rider's parts
function modelsHealth(k, on) {
  if (inside) return; trouble[k] = on;
  const H = window.__ssmHealth = window.__ssmHealth || {}, was = said;
  said = trouble.rider || trouble.parts ? 'Models and clothes don\'t work with this version of Shredsauce yet. The normal game still runs.' : trouble.build ? 'Your changes didn\'t fit into the game\'s files, so the normal game was loaded instead.' : null;
  if (said === was && (!said || H.models)) return; if (said) H.models = said; else if (H.models === was) delete H.models; else return;   // (main.js can have its own to say here: that one stays)
  window.dispatchEvent(new Event('ssm-health'));
}
// the game's cheats are switched on by name: are those names still in it? (its list of names comes with the game data)
function cheatsHealth(files) {
  const K = window.SSModKeys, f = files.find(x => /global-metadata\.dat$/i.test(x.name)); if (inside || !K || !K.gone || !window.ssmHealth || !f) return;
  const t = new TextDecoder('latin1').decode(f.data), has = n => t.includes('\0' + n + '\0'); if (!has('MonoBehaviour') || !has('GameObject')) return;   // (can't be read this way: say nothing)
  const cheater = has('Cheater'); K.gone.clear(); for (const c of K.CHEATS) if (!cheater || !has(c.m)) K.gone.add(c.m);
  window.ssmHealth('cheats', K.gone.size && K.gone.size === K.CHEATS.length ? 'Cheats don\'t work with this version of Shredsauce yet. Everything else still does.' : null);
}
/* One item that can't be used (a broken or missing model, a belt with no pants under it…) is left off and named in `problems`;
   the rest still goes on. Trouble that may be gone next time (a dropped connection, storage, memory) stops the build instead,
   so a half-dressed rider is never kept. */
async function applyRecipe(webBytes, recipe, getFile0, log = () => {}) {
  const A = analyze(webBytes), problems = [];
  const getFile = async id => { try { return await getFile0(id); } catch (e) { if (e && typeof e === 'object') e.ssmStop = true; throw e; } };
  const left = (what, e) => { if (!e || e.ssmStop || /alloc|out of memory/i.test(e.message || '')) throw e; console.warn('[ReSauce] left off: ' + what, e); problems.push(what + ' (' + e.message + ')'); report.push(what + ': left off, ' + e.message); };
  const repl = new Map(); const add = (sf, o, bytes) => { if (!repl.has(sf)) repl.set(sf, new Map()); repl.get(sf).set(o, bytes); };
  const report = [], plans = {};
  const whole = async f => { const held = [], n = report.length; try { await f((...a) => held.push(a)); } catch (e) { report.length = n; throw e; } for (const a of held) add(...a); };   // (all of it or nothing)
  const accs = (recipe.accessories || []).filter(a => a && a.model && !a.off), filler = recipe.filler || null;
  // a filler wearing the pants' fabric goes inside the pants mesh, so it shows whatever the pants show (outfit, wardrobe design…)
  const ps0 = (recipe.parts || {}).pants, pantsPart = A.parts.find(p => p.id === 'pants');
  const fillerOnPants = !!(filler && filler.match === 'pants' && pantsPart && !(ps0 && (ps0.mode === 'hide' || ps0.mode === 'replace' || ps0.mode === 'generated')));
  const host = accs.length || (filler && !fillerOnPants) ? accessoryHost(A) : null;
  const ids = new Set(Object.keys(recipe.parts || {})); if (host) ids.add(host.id); if (fillerOnPants) ids.add('pants');
  const skiOn = recipe.skis && Object.keys(recipe.skis).length; if (skiOn) { ids.add('left_ski'); ids.add('right_ski'); }
  for (const [a, b] of Object.entries(TWIN)) { const t = (recipe.parts || {})[b]; if (t && t.mode === 'replace') ids.add(a); }
  const missing = [];
  for (const pid of ids) {
    const slot = slotFor(recipe.parts, pid, recipe.skis);
    const part = A.parts.find(p => p.id === pid); if (!part) { missing.push(pid); report.push(pid + ': not found in this game version'); problems.push(pid.replace(/_/g, ' ') + ' (not in this version of the game)'); continue; }
    const myAccs = part === host ? accs : [], myFiller = (fillerOnPants ? part === pantsPart : part === host) ? filler : null;
    if (slot && slot.mode === 'hide' && !myAccs.length && !myFiller) { add(part.sf, part.obj, writeMesh(part.mesh, hiddenGeo())); report.push(pid + ': hidden'); continue; }
    let built, own = slot;
    try { built = await buildSlotGeo(A, part, slot, getFile, log, recipe.parts || {}); }
    catch (e) { left(pid.replace(/_/g, ' '), e); if (!myAccs.length && !myFiller) continue; own = null; built = await buildSlotGeo(A, part, null, getFile, log, recipe.parts || {}); }   // (the game's own part stays)
    let { geo, entries, info, look, texT } = built;
    if (geo && own && own.xf) geo = applyXf(geo, own.xf);
    for (const acc of myAccs) {
      log('Attaching accessory…');
      let b; try { b = await buildAccGeo(A, part, acc, getFile, recipe.parts || {}, log); } catch (e) { left(acc.name || 'an accessory', e); continue; }
      const a = acc.xf ? applyXf(b.geo, acc.xf) : b.geo;
      const merged = mergeGeo(geo, a); geo = merged.geo;
      entries.push(...shiftEntries(b.entries, merged.offset));
      info.push('accessory on ' + a.bone + ' (' + a.positions.length / 3 + ' verts)');
    }
    if (myFiller) try {
      let ps = null;
      if (myFiller.match === 'pants' && !fillerOnPants) { const id = recipe.wear && recipe.wear.pants, wf = id && await getFile(id).catch(() => null);
        if (wf) ps = await imageFileToCanvas(new Uint8Array(wf.data), 'image/png').catch(() => null); }
      const b = buildFillerGeo(A, myFiller, recipe.parts || {}, ps, fillerOnPants ? part : null), a = myFiller.xf ? applyXf(b.geo, myFiller.xf) : b.geo;
      const merged = mergeGeo(geo, a); geo = merged.geo;
      const orig = fillerOnPants && b.uvMatched && entries.find(e => e.original);
      if (orig) { orig.verts = new Set(orig.verts); for (let i = 0; i < a.positions.length / 3; i++) orig.verts.add(merged.offset + i); }   // same texture cell as the pants
      else entries.push(...shiftEntries(b.entries, merged.offset));
      info.push('waist gap filler' + (orig ? ' (pants fabric, follows the pants texture)' : b.matched ? ' (pants fabric)' : myFiller.color ? ' (' + myFiller.color + ')' : ''));
    } catch (e) { left('waist gap filler', e); }
    if (!geo) { add(part.sf, part.obj, writeMesh(part.mesh, hiddenGeo())); continue; }
    if (geo.positions.length / 3 > HEAVY) await breath();
    // pack textures first: it rewrites geo.uvs into the atlas
    const atlas = entries.length && texT ? packAtlas(entries, geo.uvs) : null;
    add(part.sf, part.obj, writeMesh(part.mesh, geo));
    if (geo.positions.length / 3 > HEAVY) await breath();
    let smr = part.smrObj ? smrWithBigBounds(part) : null;
    // own copy of material + texture: the game's original textures stay exactly as they were
    if (atlas && smr) smr = cloneLook(part, look, canvasToMips(atlas), smr);
    // runtime gear textures (signed-in outfits) replace this part's texture: remember the layout so they can be merged in
    if (atlas) {
      const oi = entries.findIndex(e => e.original);
      plans[part.name] = { kind: oi >= 0 ? 'keep' : 'replace', cell: oi >= 0 ? atlas.rects[oi] : null, w: atlas.width, h: atlas.height, png: await canvasToPNG(atlas) };
    }
    if (smr) add(part.sf, part.smrObj, smr);
    report.push(pid + ': ' + info.join('; ') + (atlas ? ', own texture (copy of "' + texT.name + '")' : texT ? '' : ', no texture found'));
  }
  if (recipe.sky && recipe.sky.source === 'image' && recipe.sky.image) { log('Putting up your sky…'); try { await whole(put => applySky(A, put, report, recipe.sky, getFile)); } catch (e) { left('the sky', e); } }
  modelsHealth('parts', missing.length > 1 && missing.length === ids.size);   // (one that's missing is just left off)
  const had = A.sfs.map(sf => sf.adds.slice()), hudDone = new Set();
  try { hudMasks(A, (sf, o, b) => { hudDone.add(sf); add(sf, o, b); }, report, true); }   // always: the live switches start switched on, so nothing changes until the page uses one
  catch (e) { console.warn('[ReSauce] game screen switches', e); report.push('hud: not available in this game version (' + e.message + ')'); A.sfs.forEach((sf, i) => { if (sf.adds.length > had[i].length && !hudDone.has(sf)) sf.adds = had[i]; }); }   // (take a half-made one back out)
  if (recipe.hud) {
    for (const sf of A.sfs) { if (!/^level\d+$/.test(sf.name || '')) continue;
      for (const g of gameObjectsOf(sf)) { const k = Object.keys(HUD_SCALE).find(k => recipe.hud[k] === false && HUD_SCALE[k].test(g.name)); if (!k) continue;
        const tc = g.comps.find(c => c.fileId === 0 && sf.byPid.get(c.pathId) && sf.byPid.get(c.pathId).classId === 224); if (!tc) continue;
        const to = sf.byPid.get(tc.pathId), b = sf.u8.slice(to.start, to.start + to.size), dv = new DataView(b.buffer);
        for (let a = 0; a < 3; a++) dv.setFloat32(40 + a * 4, 0, sf.le);   // m_LocalScale = 0: not drawn, not clickable
        add(sf, to, b); report.push('hud: ' + k + ' button hidden (' + g.name + ')'); } }
  }
  if (problems.length) { log('Left off: ' + problems.join(', ')); await new Promise(r => setTimeout(r, 3500)); }   // (long enough to read)
  if (!repl.size) return { bytes: webBytes, report, plans, problems };
  log('Rebuilding game data…');
  for (const sf of A.sfs) if (sf.adds.length && !repl.has(sf)) repl.set(sf, new Map());
  await breath();
  for (const [sf, map] of repl) { sf.node.data = writeSF(sf, map); await breath(); }
  const newBundle = writeBundle(A.bundle);
  const files = A.files.map(f => f.name === 'data.unity3d' ? { name: f.name, data: newBundle } : f);
  await breath(); const bytes = writeWebData(files); await breath();
  // (thrown, not returned: whoever asked then loads the normal game and doesn't keep this one)
  try { checkBuild(bytes, files, A.bundle, repl); } catch (e) { modelsHealth('build', true); console.warn('[ReSauce] the finished game data doesn\'t hold up', e); throw new Error('the changes didn\'t fit into the game\'s files (' + e.message + ')'); }
  modelsHealth('build', false);
  return { bytes, report, plans, problems };
}

/* =========================================================== template export (GLB) */
async function canvasToPNG(cv) { return new Uint8Array(await (await cv.convertToBlob({ type: 'image/png' })).arrayBuffer()); }
async function buildTemplate(A, partIds) {
  const json = { asset: { version: '2.0', generator: 'ReSauce' }, scene: 0, scenes: [{ nodes: [] }], nodes: [], meshes: [], skins: [], accessors: [], bufferViews: [], buffers: [], materials: [], textures: [], images: [], samplers: [{}] };
  const chunks = []; let off = 0;
  const view = (u8, target) => { const pad = (4 - (off % 4)) % 4; if (pad) { chunks.push(new Uint8Array(pad)); off += pad; } json.bufferViews.push({ buffer: 0, byteOffset: off, byteLength: u8.byteLength, ...(target ? { target } : {}) }); chunks.push(u8); off += u8.byteLength; return json.bufferViews.length - 1; };
  const accessor = (arr, type, ct, target, minmax) => {
    const u8 = new Uint8Array(arr.buffer, arr.byteOffset, arr.byteLength); const comps = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 }[type];
    const a = { bufferView: view(u8, target), componentType: ct, count: arr.length / comps, type };
    if (minmax) { const mn = new Array(comps).fill(Infinity), mx = new Array(comps).fill(-Infinity); for (let i = 0; i < arr.length; i++) { const c = i % comps; if (arr[i] < mn[c]) mn[c] = arr[i]; if (arr[i] > mx[c]) mx[c] = arr[i]; } a.min = mn; a.max = mx; }
    json.accessors.push(a); return json.accessors.length - 1;
  };
  // skeleton nodes
  const bones = [...A.skel.values()], idx = new Map();
  const armature = { name: 'ShredsauceRider', children: [] }; json.nodes.push(armature); json.scenes[0].nodes.push(0);
  bones.forEach(b => { idx.set(b.name, json.nodes.length); json.nodes.push({ name: b.name }); });
  const glW = new Map(bones.map(b => [b.name, M.flipX(b.world)]));
  for (const b of bones) {
    const n = json.nodes[idx.get(b.name)], pw = b.parent ? glW.get(b.parent) : M.ident();
    const local = M.mul(M.inv(pw), glW.get(b.name)); n.matrix = Array.from(local, v => Math.abs(v) < 1e-7 ? 0 : +v.toFixed(7));
    if (b.parent) { const pn = json.nodes[idx.get(b.parent)]; (pn.children = pn.children || []).push(idx.get(b.name)); } else armature.children.push(idx.get(b.name));
  }
  const ibm = new Float32Array(bones.length * 16); bones.forEach((b, i) => ibm.set(M.inv(glW.get(b.name)), i * 16));
  json.skins.push({ name: 'RiderSkeleton', joints: bones.map(b => idx.get(b.name)), inverseBindMatrices: accessor(ibm, 'MAT4', 5126) });
  const jIndex = new Map(bones.map((b, i) => [b.name, i]));
  for (const pid of partIds) {
    const part = A.parts.find(p => p.id === pid); if (!part) continue;
    const d = decodeMesh(part.mesh), n = d.count;
    const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), uv = new Float32Array(n * 2), jo = new Uint16Array(n * 4), we = new Float32Array(n * 4);
    for (let i = 0; i < n; i++) {
      pos[i * 3] = -d.positions[i * 3]; pos[i * 3 + 1] = d.positions[i * 3 + 1]; pos[i * 3 + 2] = d.positions[i * 3 + 2];
      if (d.normals) { nor[i * 3] = -d.normals[i * 3]; nor[i * 3 + 1] = d.normals[i * 3 + 1]; nor[i * 3 + 2] = d.normals[i * 3 + 2]; }
      if (d.uvs) { uv[i * 2] = d.uvs[i * 2]; uv[i * 2 + 1] = 1 - d.uvs[i * 2 + 1]; }
      let s = 0; for (let k = 0; k < 4; k++) s += d.weights[i * 4 + k];
      for (let k = 0; k < 4; k++) { const w = d.weights[i * 4 + k] / (s || 1); we[i * 4 + k] = w; jo[i * 4 + k] = w > 0 ? jIndex.get(part.boneNames[d.joints[i * 4 + k]]) || 0 : 0; }
    }
    const prims = d.groups.map(g => {
      const ix = new Uint32Array(g.length); for (let i = 0; i + 2 < g.length; i += 3) { ix[i] = g[i]; ix[i + 1] = g[i + 2]; ix[i + 2] = g[i + 1]; }
      return ix;
    });
    const attrs = { POSITION: accessor(pos, 'VEC3', 5126, 34962, true), NORMAL: accessor(nor, 'VEC3', 5126, 34962), TEXCOORD_0: accessor(uv, 'VEC2', 5126, 34962), JOINTS_0: accessor(jo, 'VEC4', 5123, 34962), WEIGHTS_0: accessor(we, 'VEC4', 5126, 34962) };
    let mat;
    const look = partTexture(A, part), tex = (look && look.tex) || guessTexture(A, part.name), img = tex && decodeTex(tex);
    if (img) {
      const cv = new OffscreenCanvas(img.w, img.h); cv.getContext('2d').putImageData(new ImageData(img.data, img.w, img.h), 0, 0);
      json.images.push({ name: tex.name, mimeType: 'image/png', bufferView: view(await canvasToPNG(cv)) });
      json.textures.push({ source: json.images.length - 1, sampler: 0 });
      json.materials.push({ name: part.name, pbrMetallicRoughness: { baseColorTexture: { index: json.textures.length - 1 }, metallicFactor: 0, roughnessFactor: 1 } });
    } else json.materials.push({ name: part.name, pbrMetallicRoughness: { baseColorFactor: [0.8, 0.8, 0.8, 1], metallicFactor: 0, roughnessFactor: 1 } });
    mat = json.materials.length - 1;
    json.meshes.push({ name: part.name, primitives: prims.map(ix => ({ attributes: attrs, indices: accessor(ix, 'SCALAR', 5125, 34963), material: mat })) });
    json.nodes.push({ name: part.name, mesh: json.meshes.length - 1, skin: 0 }); armature.children.push(json.nodes.length - 1);
  }
  const pad4 = (n) => (4 - (n % 4)) % 4;
  const bin = new Uint8Array(off + pad4(off)); let p = 0; for (const c of chunks) { bin.set(c, p); p += c.byteLength; }
  json.buffers.push({ byteLength: bin.length });
  let js = TE.encode(JSON.stringify(json)); const jsPad = pad4(js.length); const jsBuf = new Uint8Array(js.length + jsPad).fill(0x20); jsBuf.set(js);
  const total = 12 + 8 + jsBuf.length + 8 + bin.length, out = new Uint8Array(total), dv = new DataView(out.buffer);
  dv.setUint32(0, 0x46546C67, true); dv.setUint32(4, 2, true); dv.setUint32(8, total, true);
  dv.setUint32(12, jsBuf.length, true); dv.setUint32(16, 0x4E4F534A, true); out.set(jsBuf, 20);
  dv.setUint32(20 + jsBuf.length, bin.length, true); dv.setUint32(24 + jsBuf.length, 0x004E4942, true); out.set(bin, 28 + jsBuf.length);
  return out;
}

const FEATURES = { gameplay: false };   // ReSauce: no gameplay / physics changes
window.SSModCore = {
  slotFor, TWIN, transferWeights, importReport, BIG, triangles, trianglesOf, clip,
  analyze, applyRecipe, FEATURES, SKY_DEFAULT, skySampler, skiStock, shapeSki, partTexture, texToCanvas, buildSlotGeo, addHood, stripHoodDown, adjustLength, LENGTH_FROM, buildAccGeo, buildFillerGeo, HUD_ITEMS, gameObjectsOf, HEADWEAR, adjustSleeves, packAtlas, applyXf, pairPivots, mirrorR, xfPivot, xfRotation, eulerFromR, isIdentityXf, boneIndexFor, loadModel, prepareSlot, prepareAccessory, accessoryHost, riderFrame, buildTemplate, decodeMesh, decodeTex, guessTexture, riderParts, targetFrame,
  MODEL_EXT, IMAGE_EXT,
  _internals: { readMaterial, partMaterials, readWebData, writeWebData, readBundle, writeBundle, readSF, writeSF, readMesh, writeMesh, readTex, writeTex, checkBuild, findClip, mapJointName, M, V, R3 },
};
})(window);
