/*
 * ReSauce smooth shapes. Levels can only hold boxes, so ramps and other slanted shapes are made of many of them.
 * When a level loads, this finds boxes that together form one solid shape and gives the game a real mesh with a
 * matching collider instead. Only this player gets it: the level itself keeps its boxes.
 *
 *   1) geometry   reads the shape back from its boxes
 *   2) level      reads and rewrites the objects in a level file
 *   3) game file  writes a mesh as a file the game can load (a Unity asset bundle)
 *   4) smooth()   puts it together; main.js calls it for the level download
 */
(() => {
'use strict';

/* ------------------------------------------------------------------ 1) geometry (points are [x, y, z] in the game's own space) */
const add = (a, b, k = 1) => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = a => { const l = Math.hypot(...a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const mid = pts => pts.reduce((s, p) => add(s, p, 1 / pts.length), [0, 0, 0]);
// the three axes a rotation [x, y, z, w] turns x, y and z into
function axesOf([x, y, z, w]) {
  const l = Math.hypot(x, y, z, w) || 1; x /= l; y /= l; z /= l; w /= l;
  return [[1 - 2 * (y * y + z * z), 2 * (x * y + z * w), 2 * (x * z - y * w)], [2 * (x * y - z * w), 1 - 2 * (x * x + z * z), 2 * (y * z + x * w)], [2 * (x * z + y * w), 2 * (y * z - x * w), 1 - 2 * (x * x + y * y)]];
}
const local = (b, p) => { const d = add(p, b.c, -1); return b.ax.map(a => dot(a, d)); };
const inBox = (b, p, slack) => { const d = add(p, b.c, -1); return b.ax.every((a, k) => Math.abs(dot(a, d)) <= b.s[k] / 2 + slack); };
function cornersOf(b) {
  const out = [];
  for (const i of [-.5, .5]) for (const j of [-.5, .5]) for (const k of [-.5, .5]) out.push(add(add(add(b.c, b.ax[0], i * b.s[0]), b.ax[1], j * b.s[1]), b.ax[2], k * b.s[2]));
  return out;
}
function touching(a, b, slack = .01) {
  const d = add(b.c, a.c, -1);
  if (Math.hypot(...d) > (Math.hypot(...a.s) + Math.hypot(...b.s)) / 2 + slack) return false;
  const lines = [...a.ax, ...b.ax];
  for (const u of a.ax) for (const v of b.ax) { const c = cross(u, v); if (dot(c, c) > 1e-10) lines.push(unit(c)); }
  const half = (x, n) => x.ax.reduce((s, u, k) => s + Math.abs(dot(u, n)) * x.s[k] / 2, 0);
  return lines.every(n => Math.abs(dot(d, n)) <= half(a, n) + half(b, n) + slack);
}
const boundsOf = pts => [0, 1, 2].map(k => { let lo = Infinity, hi = -Infinity; for (const p of pts) { if (p[k] < lo) lo = p[k]; if (p[k] > hi) hi = p[k]; } return [lo, hi]; });
// two directions across a plane, with t1 x t2 = n
function across(n) { const t1 = unit(cross(Math.abs(n[1]) < .9 ? [0, 1, 0] : [1, 0, 0], n)); return [t1, unit(cross(n, t1))]; }

/* The flat sides of a convex point set: { n: outward, d, idx: corners in order }. Tries every three points, which
   copes with points in one plane and is fine for the few corners shapes have. */
function hull(pts) {
  const size = Math.hypot(...boundsOf(pts).map(([a, b]) => b - a)), tol = Math.max(1e-5, size * 4e-6), faces = [];
  for (let i = 0; i < pts.length; i++) for (let j = i + 1; j < pts.length; j++) for (let k = j + 1; k < pts.length; k++) {
    let n = cross(add(pts[j], pts[i], -1), add(pts[k], pts[i], -1)); const l = Math.hypot(...n); if (l < tol * 1e-3) continue;
    n = n.map(v => v / l); let d = dot(n, pts[i]), hi = -Infinity, lo = Infinity;
    for (const p of pts) { const s = dot(n, p) - d; if (s > hi) hi = s; if (s < lo) lo = s; }
    if (hi > tol) { if (lo < -tol) continue; n = n.map(v => -v); d = -d; }
    if (faces.some(f => dot(f.n, n) > 1 - 1e-7 && Math.abs(f.d - d) < tol * 4)) continue;
    faces.push({ n, d, idx: outline(pts, pts.map((_, a) => a).filter(a => Math.abs(dot(n, pts[a]) - d) <= tol * 4), n, tol) });
  }
  return faces.filter(f => f.idx.length >= 3);
}
// corners around a flat side, without points in the middle of an edge
function outline(pts, idx, n, tol) {
  const [t1, t2] = across(n), P = idx.map(i => ({ i, x: dot(pts[i], t1), y: dot(pts[i], t2) })).sort((a, b) => a.x - b.x || a.y - b.y);
  const half = list => { const o = []; for (const p of list) { while (o.length > 1) { const a = o[o.length - 2], b = o[o.length - 1]; if ((b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x) > tol * Math.hypot(p.x - a.x, p.y - a.y)) break; o.pop(); } o.push(p); } return o.slice(0, -1); };
  const ring = [...half(P), ...half(P.slice().reverse())];
  return ring.filter((p, k) => { const q = ring[(k + 1) % ring.length]; return Math.hypot(p.x - q.x, p.y - q.y) > tol; }).map(p => p.i);
}
// cuts everything in front of the plane n.p = d off a convex shape, given as the corner lists of its sides
function cut(sides, n, d) {
  const rim = [], out = [];
  for (const side of sides) {
    const s = side.map(p => dot(n, p) - d), keep = [];
    side.forEach((p, i) => {
      const j = (i + 1) % side.length;
      if (s[i] <= 1e-5) keep.push(p); if (Math.abs(s[i]) <= 1e-5) rim.push(p);
      if (s[i] > 1e-5 && s[j] < -1e-5 || s[i] < -1e-5 && s[j] > 1e-5) { const q = add(p, add(side[j], p, -1), s[i] / (s[i] - s[j])); keep.push(q); rim.push(q); }
    });
    if (keep.length > 2) out.push(keep);
  }
  const lid = outline(rim, rim.map((_, i) => i), n, 1e-4).map(i => rim[i]);
  return lid.length > 2 ? [...out, lid] : out;
}

/* Every side of the shape has boxes lying flat in it, so its planes are among the sides of the boxes: the ones with
   (nearly) nothing in front of them. Cutting space along those planes gives the shape back exactly. Boxes may stick
   out OUT and be pulled back BACK, that's how SauceEditor makes them. Null when it isn't one solid shape. */
const OUT = .052, BACK = .021;
function findShape(boxes) {
  const corners = boxes.flatMap(cornersOf), sides = [];
  for (const b of boxes) for (let k = 0; k < 3; k++) for (const sign of [1, -1]) {
    const n = b.ax[k].map(v => v * sign), d = dot(n, b.c) + b.s[k] / 2, area = b.s[(k + 1) % 3] * b.s[(k + 2) % 3];
    const same = sides.find(s => dot(s.n, n) > 1 - 1e-6 && Math.abs(s.d - d) < BACK + 1e-3);
    if (same) { same.d = Math.max(same.d, d); same.area += area; } else sides.push({ n, d, area });
  }
  const outer = sides.filter(s => corners.every(p => dot(s.n, p) <= s.d + OUT)).sort((a, b) => b.area - a.area);
  if (outer.length < 4) return null;
  const bounds = boundsOf(corners);
  const room = []; for (const x of bounds[0]) for (const y of bounds[1]) for (const z of bounds[2]) room.push([x, y, z].map((v, k) => v + (v === bounds[k][0] ? -1 : 1)));
  let left = hull(room).map(f => f.idx.map(i => room[i]));
  for (const s of outer) {
    if (Math.max(...left.flat().map(p => dot(s.n, p))) - s.d <= OUT) continue;   // only shaves off a corner: the end of a small box
    left = cut(left, s.n, s.d); if (left.length < 4) return null;
  }
  let pts = left.flat().filter((p, i, all) => all.findIndex(q => Math.hypot(...add(p, q, -1)) < 1e-4) === i); if (pts.length > 80) return null;   // (so many corners: a pile, not a shape)
  let faces = hull(pts); pts = [...new Set(faces.flatMap(f => f.idx))].map(i => pts[i]); faces = hull(pts); if (faces.length < 4) return null;
  if (pts.some(p => p.some((v, k) => v < bounds[k][0] - OUT * 4 || v > bounds[k][1] + OUT * 4))) return null;   // a side is missing
  if (!isSolid(boxes, pts, faces)) return null;
  // On something small, a few centimeters are a different shape (a pumpkin made of blocks isn't a cut gem). And blocks
  // that only make a bigger block have nothing to smooth.
  const big = boxes.reduce((a, b) => Math.hypot(...b.s) > Math.hypot(...a.s) ? b : a), size = boundsOf(pts.map(p => local(big, p))).map(([a, b]) => b - a).sort((a, b) => a - b);
  const gap = p => Math.min(...boxes.map(b => { const l = local(b, p); return Math.hypot(...l.map((v, k) => Math.max(0, Math.abs(v) - b.s[k] / 2))); }));
  let off = Math.max(...corners.map(p => Math.max(...faces.map(f => dot(f.n, p) - f.d)))); const N = 10;
  for (const { idx } of faces) for (let k = 1; k + 1 < idx.length; k++) for (let i = 0; i <= N; i++) for (let j = 0; i + j <= N; j++) {
    const [a, b, c] = [pts[idx[0]], pts[idx[k]], pts[idx[k + 1]]]; off = Math.max(off, gap(a.map((v, x) => v + (b[x] - v) * i / N + (c[x] - v) * j / N)));
  }
  if (off > size[1] * .05 || faces.length === 6 && faces.every(f => faces.every(g => { const c = Math.abs(dot(f.n, g.n)); return c < 1e-4 || c > 1 - 1e-4; }))) return null;
  return { pts, faces, size: size[1] * size[2] };
}
// boxes all over its surface, and not hollow like a room
function isSolid(boxes, pts, faces) {
  const covered = (p, slack) => boxes.some(b => inBox(b, p, slack));
  if (!covered(mid(pts), 0)) return false;
  const bounds = boundsOf(pts), N = 14; let all = 0, full = 0;
  for (let i = 0; i < N ** 3; i++) {
    const p = [i % N, Math.floor(i / N) % N, Math.floor(i / N / N)].map((v, k) => bounds[k][0] + (bounds[k][1] - bounds[k][0]) * (v + .5) / N);
    if (faces.some(f => dot(f.n, p) - f.d > -.01)) continue;
    all++; if (covered(p, 1e-3)) full++;
  }
  const filled = all ? full / all : 0; if (filled < .2) return false;
  return faces.every(f => {
    const [t1, t2] = across(f.n), P = f.idx.map(i => [dot(pts[i], t1), dot(pts[i], t2)]), [[x0, x1], [y0, y1]] = boundsOf(P.map(p => [...p, 0])), M = 24;
    let n = 0, open = 0; const rim = Math.min(OUT, .15 * Math.min(x1 - x0, y1 - y0));
    for (let i = 0; i < M; i++) for (let j = 0; j < M; j++) {
      const x = x0 + (x1 - x0) * (i + .5) / M, y = y0 + (y1 - y0) * (j + .5) / M;
      if (P.some((a, k) => { const b = P[(k + 1) % P.length]; return (b[0] - a[0]) * (y - a[1]) - (b[1] - a[1]) * (x - a[0]) < rim * Math.hypot(b[0] - a[0], b[1] - a[1]); })) continue;
      n++; if (!covered(add(add(f.n.map(v => v * f.d), t1, x), t2, y), BACK + 1e-3)) open++;
    }
    return open <= n * .01 || (f.n[1] < -.7 && filled > .6);   // the side it rests on is left out when it was in the ground
  });
}

/* ------------------------------------------------------------------ 2) level files (SauceEditor's docs/FORMAT.md) */
function readLevel(u8) {
  const v = new DataView(u8.buffer, u8.byteOffset, u8.byteLength), i32 = o => v.getInt32(o, true), f32 = (o, n) => Array.from({ length: n }, (_, i) => v.getFloat32(o + i * 4, true));
  if (u8[0] !== 5) throw new Error('level version ' + u8[0]);
  let p = 21; p += 8 + i32(p) * i32(p + 4) * 4;                              // heights
  const layers = i32(p + 12); p += 16 + layers * 4 + i32(p) * i32(p + 4) * layers * 4;   // paint
  p += 4 + i32(p) * 48;                                                     // trees
  const at = p, count = i32(p); p += 4; const objects = [];
  for (let i = 0; i < count; i++) {
    const start = p, id = i32(p); p += 4;
    let len = 0, b, sh = 0; do { b = u8[p++]; len |= (b & 127) << sh; sh += 7; } while (b & 128);
    const prefab = new TextDecoder().decode(u8.subarray(p, p + len)); p += len;
    const o = { id, prefab, pos: f32(p, 3), rot: f32(p + 12, 4), scale: f32(p + 28, 3), color: null, type: 0, start }; p += 41;
    if (u8[p++]) { o.color = f32(p, 3); p += 12; }
    o.type = i32(p); p += 4;
    if (u8[p++]) { len = 0; sh = 0; do { b = u8[p++]; len |= (b & 127) << sh; sh += 7; } while (b & 128); p += len; }
    o.end = p; objects.push(o);
  }
  if (!(p <= u8.length)) throw new Error('level is cut short');
  return { u8, at, objects, end: p };
}
// the same level with some objects left out and others added; everything else keeps its bytes
function writeLevel(L, gone, extra) {
  const w = writer(); w.raw(L.u8.subarray(0, L.at)); w.i32(L.objects.length - gone.size + extra.length);
  let from = L.at + 4; for (const o of L.objects) if (gone.has(o)) { w.raw(L.u8.subarray(from, o.start)); from = o.end; }
  w.raw(L.u8.subarray(from, L.end));
  for (const o of extra) {
    const name = new TextEncoder().encode(o.prefab); w.i32(o.id); w.u8(name.length & 127 | (name.length > 127 ? 128 : 0)); if (name.length > 127) w.u8(name.length >> 7); w.raw(name);
    w.f32(...o.pos, ...o.rot, ...o.scale); w.u8(1); w.u8(o.color ? 1 : 0); if (o.color) w.f32(...o.color); w.i32(0); w.u8(0);
  }
  w.raw(L.u8.subarray(L.end)); return w.done();
}
function writer() {
  let a = new Uint8Array(1 << 16), v = new DataView(a.buffer), n = 0;
  const room = k => { if (n + k > a.length) { const b = new Uint8Array(Math.max(a.length * 2, n + k)); b.set(a); a = b; v = new DataView(b.buffer); } };
  const num = (size, set) => (x, le = true) => { room(size); v[set](n, x, le); n += size; };
  return { get n() { return n; }, u8: num(1, 'setUint8'), u16: num(2, 'setUint16'), i32: num(4, 'setInt32'), i64: num(8, 'setBigInt64'), f32: (...xs) => { for (const x of xs) { room(4); v.setFloat32(n, x, true); n += 4; } },
    raw(b) { room(b.length); a.set(b, n); n += b.length; }, pad(k) { room(k); while (n % k) a[n++] = 0; }, text(s) { this.raw(new TextEncoder().encode(s)); this.u8(0); },
    at(pos, fn) { const m = n; n = pos; fn(this); n = m; }, done: () => a.slice(0, n) };
}

/* ------------------------------------------------------------------ 3) the game file
   A Unity asset bundle holds objects plus a description of their fields, and Unity matches those by name. So each kind
   of object is described once here, with only the fields that matter, and that is used to write both. */
const field = (type, name, size, kids = [], o = {}) => ({ type, name, size, kids, ...o });
const int = (name, type = 'int', o) => field(type, name, { UInt8: 1, bool: 1, UInt16: 2, SInt64: 8 }[type] || 4, [], o);
const group = (type, name, kids, o) => field(type, name, kids.every(k => k.size > 0) ? kids.reduce((s, k) => s + k.size, 0) : -1, kids, o);
const END = { align: true };   // padding to 4 bytes follows
const list = (name, item) => group('vector', name, [field('Array', 'Array', -1, [int('size'), item], { array: true, align: true })]);
const text = name => group('string', name, [field('Array', 'Array', -1, [int('size'), int('data', 'char', { size: 1 })], { array: true, align: true })]);
const ref = (type, name) => group('PPtr<' + type + '>', name, [int('m_FileID'), int('m_PathID', 'SInt64')]);
const floats = (type, name, axes) => group(type, name, [...axes].map(a => int(a, 'float')));
const vec3 = name => floats('Vector3f', name, 'xyz'), box3 = name => group('AABB', name, [vec3('m_Center'), vec3('m_Extent')]);
const asset = (type, name) => group(type, name, [int('preloadIndex'), int('preloadSize'), ref('Object', 'asset')]);
const owner = ref('GameObject', 'm_GameObject');
const KINDS = {
  1: group('GameObject', 'Base', [list('m_Component', group('ComponentPair', 'data', [ref('Component', 'component')])), int('m_Layer', 'unsigned int'), text('m_Name'), int('m_Tag', 'UInt16'), int('m_IsActive', 'bool')], { version: 6 }),
  4: group('Transform', 'Base', [owner, floats('Quaternionf', 'm_LocalRotation', 'xyzw'), vec3('m_LocalPosition'), vec3('m_LocalScale'), list('m_Children', ref('Transform', 'data')), ref('Transform', 'm_Father')]),
  23: group('MeshRenderer', 'Base', [owner, ...['m_Enabled', 'm_CastShadows', 'm_ReceiveShadows', 'm_LightProbeUsage', 'm_ReflectionProbeUsage'].map((n, i) => int(n, i ? 'UInt8' : 'bool', i === 4 ? END : {})), list('m_Materials', ref('Material', 'data'))]),
  33: group('MeshFilter', 'Base', [owner, ref('Mesh', 'm_Mesh')]),
  43: group('Mesh', 'Base', [text('m_Name'), list('m_SubMeshes', group('SubMesh', 'data', [...['firstByte', 'indexCount', 'topology', 'baseVertex', 'firstVertex', 'vertexCount'].map(n => int(n, n === 'topology' ? 'int' : 'unsigned int')), box3('localAABB')], { version: 2 })),
    int('m_IsReadable', 'bool'), int('m_KeepVertices', 'bool'), int('m_KeepIndices', 'bool', END), int('m_IndexFormat'), list('m_IndexBuffer', int('data', 'UInt8')),
    group('VertexData', 'm_VertexData', [int('m_VertexCount', 'unsigned int'), list('m_Channels', group('ChannelInfo', 'data', ['stream', 'offset', 'format', 'dimension'].map(n => int(n, 'UInt8')))), field('TypelessData', 'm_DataSize', -1, [int('size'), int('data', 'UInt8')], { array: true, align: true })], { version: 3 }), box3('m_LocalAABB')], { version: 10 }),
  64: group('MeshCollider', 'Base', [owner, ref('PhysicMaterial', 'm_Material'), int('m_IsTrigger', 'bool'), int('m_Enabled', 'bool', END), int('m_Convex', 'bool', END), int('m_CookingOptions'), ref('Mesh', 'm_Mesh')], { version: 4 }),
  114: group('MonoBehaviour', 'Base', [owner, int('m_Enabled', 'UInt8', END), ref('MonoScript', 'm_Script'), text('m_Name'), int('m_isWithColorProperty', 'UInt8', END)]),
  115: group('MonoScript', 'Base', [text('m_Name'), int('m_ExecutionOrder'), text('m_ClassName'), text('m_Namespace'), text('m_AssemblyName')], { version: 5 }),
  142: group('AssetBundle', 'Base', [text('m_Name'), list('m_PreloadTable', ref('Object', 'data')), group('map', 'm_Container', [field('Array', 'Array', -1, [int('size'), group('pair', 'data', [text('first'), asset('AssetInfo', 'second')])], { array: true })]), asset('AssetInfo', 'm_MainAsset'), int('m_RuntimeCompatibility', 'unsigned int'), text('m_AssetBundleName'), int('m_PathFlags')], { version: 3 }),
};
function put(w, f, v) {
  if (f.type === 'string') { const b = new TextEncoder().encode(v); w.i32(b.length); w.raw(b); w.pad(4); return; }
  if (f.array) { w.i32(v.length); if (v instanceof Uint8Array) w.raw(v); else for (const x of v) put(w, f.kids[1], x); }
  else if (f.kids.length === 1 && f.kids[0].array) put(w, f.kids[0], v);
  else if (f.kids.length) f.kids.forEach((k, i) => put(w, k, v[i]));
  else if (f.type === 'float') w.f32(v); else if (f.size === 1) w.u8(v); else if (f.size === 2) w.u16(v); else if (f.size === 8) w.i64(BigInt(v)); else w.i32(v);
  if (f.align) w.pad(4);
}
function putType(w, id) {
  const nodes = [], names = writer(), seen = new Map(), at = s => { if (!seen.has(s)) { seen.set(s, names.n); names.text(s); } return seen.get(s); };
  const inner = f => f.align || f.kids.some(inner), walk = (f, level) => { nodes.push([f, level]); f.kids.forEach(k => walk(k, level + 1)); }; walk(KINDS[id], 0);
  w.i32(id); w.u8(0); w.u16(id === 114 ? 0 : 0xffff); w.raw(new Uint8Array(id === 114 ? 32 : 16));   // (no checksums: Unity then goes by the names)
  const rows = writer(); nodes.forEach(([f, level], i) => { rows.u16(f.version || 1); rows.u8(level); rows.u8(f.array ? 1 : 0); rows.i32(at(f.type)); rows.i32(at(f.name)); rows.i32(f.size); rows.i32(i); rows.i32((f.align ? 0x4000 : 0) | (f.kids.some(inner) ? 0x8000 : 0)); rows.i64(0n); });
  w.i32(nodes.length); w.i32(names.n); w.raw(rows.done()); w.raw(names.done()); w.i32(0);
}
/* The game's own materials, so shapes look like the blocks they replace: [file, number in it]. Checked per game version;
   smooth() leaves other versions alone. */
const GAMES = { 824: { snow: ['sharedassets0.assets', 4], concrete: ['resources.assets', 32] } };
// mesh: { pos, normal, index }; look: { material, layer, tag, tint }
function gameFile(name, mesh, look) {
  const [GO, TR, FILTER, RENDER, HIT, OBJECT, SCRIPT, MESH] = [2, 3, 4, 5, 6, 7, 8, 9], here = id => [0, id];
  const n = mesh.pos.length, bounds = boundsOf(mesh.pos), box = [bounds.map(([a, b]) => (a + b) / 2), bounds.map(([a, b]) => (b - a) / 2)], verts = writer(); mesh.pos.forEach((p, i) => verts.f32(...p, ...mesh.normal[i], 0, 0));
  const objs = [
    [142, 1, ['features/' + name, [...[GO, TR, FILTER, RENDER, HIT, OBJECT, SCRIPT, MESH].map(here), [1, look.material[1]]], [['assets/' + name + '.prefab', [0, 9, here(GO)]]], [0, 0, here(0)], 1, 'features/' + name, 7]],
    [1, GO, [[TR, FILTER, RENDER, HIT, OBJECT].map(id => [here(id)]), look.layer, name, look.tag, 1]],
    [4, TR, [here(GO), [0, 0, 0, 1], [0, 0, 0], [1, 1, 1], [], here(0)]],
    [33, FILTER, [here(GO), here(MESH)]],
    [23, RENDER, [here(GO), 1, 1, 1, 0, 0, [[1, look.material[1]]]]],
    [64, HIT, [here(GO), here(0), 0, 1, 0, 30, here(MESH)]],
    [114, OBJECT, [here(GO), 1, here(SCRIPT), '', look.tint ? 1 : 0]],
    [115, SCRIPT, ['LE_Object', 0, 'LE_Object', 'LE_LevelEditor.Core', 'Assembly-CSharp.dll']],
    [43, MESH, [name, [[0, mesh.index.length, 0, 0, 0, n, box]], 1, 1, 1, 0, new Uint8Array(new Uint16Array(mesh.index).buffer),
      [n, Array.from({ length: 14 }, (_, i) => i === 0 ? [0, 0, 0, 3] : i === 1 ? [0, 12, 0, 3] : i === 4 ? [0, 24, 0, 2] : [0, 0, 0, 0]), verts.done()], box]],
  ];
  const kinds = [...new Set(objs.map(o => o[0]))], w = writer(), data = writer(), rows = writer();
  for (const [kind, id, v] of objs) { data.pad(8); const at = data.n; put(data, KINDS[kind], v); rows.i64(BigInt(id)); rows.i64(BigInt(at)); rows.i32(data.n - at); rows.i32(kinds.indexOf(kind)); }
  w.raw(new Uint8Array(48)); w.text(ENGINE); w.i32(20); w.u8(1); w.i32(kinds.length); for (const k of kinds) putType(w, k);
  w.i32(objs.length); w.pad(4); w.raw(rows.done());
  w.i32(1); w.i32(0); w.pad(4); w.i64(BigInt(SCRIPT));                      // the script the game object uses
  w.i32(1); w.u8(0); w.raw(new Uint8Array(16)); w.i32(0); w.text(look.material[0]);   // the game's file with the material
  w.i32(0); w.u8(0);
  const head = w.n - 48; w.pad(16); const start = w.n; w.raw(data.done());
  w.at(8, x => x.i32(22, false)); w.at(20, x => { x.i32(head, false); x.i64(BigInt(start + data.n), false); x.i64(BigInt(start), false); });
  return bundle('CAB-' + name, w.done());
}
const ENGINE = '2020.3.23f1';   // what the game's own feature files are made with
function bundle(name, file) {
  const info = writer(), w = writer(); info.raw(new Uint8Array(16)); info.i32(1, false); info.i32(file.length, false); info.i32(file.length, false); info.u16(0, false);
  info.i32(1, false); info.i64(0n, false); info.i64(BigInt(file.length), false); info.i32(4, false); info.text(name);
  w.text('UnityFS'); w.i32(7, false); w.text('5.x.x'); w.text(ENGINE); const at = w.n; w.i64(0n); w.i32(info.n, false); w.i32(info.n, false); w.i32(0x40, false); w.pad(16); w.raw(info.done()); w.raw(file);
  const total = w.n; w.at(at, x => x.i64(BigInt(total), false)); return w.done();
}

/* ------------------------------------------------------------------ 4) from boxes to shapes */
// each block's size, the layer that decides how it rides (0 snow, 10 rail, 11 box, 13 slide) and its look
const BLOCKS = {
  'Objects/Primitives/10x10x10 cube': { size: [10, 10, 10], layer: 0, tag: 20004, material: 'snow' },
  'Objects/Primitives/1x1x1 concrete block': { size: [1, 1, 1], layer: 13 },
  'Objects/Primitives/5x1x1 concrete block': { size: [1, 1, 5], layer: 11 },
  'Objects/Primitives/10x1x2 concrete block': { size: [1, 2, 10], layer: 11 },
  'Objects/Primitives/10x10x1 concrete block': { size: [10, 1, 10], layer: 13 },
};
const RIDE = { 1: 0, 2: 13, 3: 11, 4: 10 };   // the ride type a player picked for concrete
const PATH = 'assets/features/{version}/{platform}/', NAME = 'resauce-shape-', BOXES = 150, FILES = 60;   // at most: boxes in one shape, and shapes (the game loads them one by one)

// touching boxes that look and ride the same
function groupsOf(objects) {
  const byLook = new Map();
  for (const o of objects) {
    const kind = BLOCKS[o.prefab]; if (!kind || ![...o.pos, ...o.rot, ...o.scale].every(Number.isFinite)) continue;
    const s = kind.size.map((v, k) => Math.abs(v * o.scale[k])), b = { o, kind, c: o.pos, ax: axesOf(o.rot), s, r: Math.hypot(...s) / 2 }, key = [o.prefab, o.color, o.type].join();
    if (byLook.has(key)) byLook.get(key).push(b); else byLook.set(key, [b]);
  }
  const out = [];
  for (const list of byLook.values()) {
    list.sort((a, b) => (a.c[0] - a.r) - (b.c[0] - b.r));
    const up = list.map((_, i) => i), top = i => { while (up[i] !== i) i = up[i] = up[up[i]]; return i; }; let near = [];
    list.forEach((b, i) => { near = near.filter(j => list[j].c[0] + list[j].r > b.c[0] - b.r - .01); for (const j of near) if (top(i) !== top(j) && touching(b, list[j])) up[top(j)] = top(i); near.push(i); });
    const groups = new Map(); list.forEach((b, i) => { const t = top(i); if (groups.has(t)) groups.get(t).push(b); else groups.set(t, [b]); });
    for (const g of groups.values()) if (g.length > 1 && g.length <= BOXES) out.push(g);
  }
  return out;
}
/* Where a shape's middle is and how it's turned. The game steers a rider along the direction of the rail or box they're
   on, so that has to be right: up is out of the top you ride on, forward is along its long side. */
function frameOf(g, { faces }) {
  let best = null, most = 0;
  for (const b of g) for (let k = 0; k < 3; k++) {
    const n = b.ax[k][1] < 0 ? b.ax[k].map(v => -v) : b.ax[k], d = dot(n, b.c) + b.s[k] / 2, i = (k + 1) % 3, j = (k + 2) % 3, size = b.s[i] * b.s[j] * n[1];
    if (size <= most || !faces.some(f => dot(f.n, n) > 1 - 1e-6 && Math.abs(f.d - d) < BACK + 1e-3)) continue;
    const z = b.ax[b.s[i] > b.s[j] ? i : j]; most = size; best = { c: b.c, ax: [cross(n, z), n, z] };
  }
  return best || g[0];
}
function turnOf([x, y, z]) {   // back from three axes to [x, y, z, w]
  const w = Math.sqrt(Math.max(0, 1 + x[0] + y[1] + z[2])) / 2;
  if (w > .1) return [(y[2] - z[1]) / 4 / w, (z[0] - x[2]) / 4 / w, (x[1] - y[0]) / 4 / w, w];
  const m = [x, y, z], i = [0, 1, 2].reduce((a, b) => m[b][b] > m[a][a] ? b : a), j = (i + 1) % 3, k = (i + 2) % 3, s = Math.sqrt(1 + m[i][i] - m[j][j] - m[k][k]) * 2, q = [0, 0, 0, (m[j][k] - m[k][j]) / s];
  q[i] = s / 4; q[j] = (m[i][j] + m[j][i]) / s; q[k] = (m[i][k] + m[k][i]) / s; return q;
}
// flat-sided triangles, measured from the middle of the frame along its axes, so equal shapes share one file
function meshOf({ pts, faces }, frame) {
  const P = pts.map(p => local(frame, p).map(v => Math.round(v * 1e4) / 1e4)), m = { pos: [], normal: [], index: [] };
  for (const f of faces) {
    const n = frame.ax.map(a => dot(a, f.n)), at = m.pos.length;
    for (const i of f.idx) { m.pos.push(P[i]); m.normal.push(n); }
    for (let k = 1; k + 1 < f.idx.length; k++) m.index.push(at, at + k, at + k + 1);
  }
  return m;
}
let count = 0;   // the game remembers files by name, so a name is never used twice, also not for the next level
/* A level's bytes in, the changed bytes and the mesh files they need out. Null when there is nothing to change. */
function smooth(u8, game) {
  const materials = GAMES[game]; if (!materials) return null;
  const L = readLevel(u8), gone = new Set(), extra = [], files = new Map(), made = new Map();
  const found = groupsOf(L.objects).map(g => ({ g, shape: findShape(g) })).filter(x => x.shape).sort((a, b) => b.shape.size - a.shape.size).slice(0, FILES);
  for (const { g, shape } of found) {
    const { kind, o } = g[0], frame = frameOf(g, shape), mesh = meshOf(shape, frame), layer = RIDE[o.type] ?? kind.layer, key = [kind.material, layer, ...mesh.pos].join();
    let name = made.get(key);
    if (!name) { made.set(key, name = NAME + ++count); files.set(name, gameFile(name, mesh, { material: materials[kind.material || 'concrete'], layer, tag: kind.tag || 0, tint: !!o.color })); }
    for (const b of g) gone.add(b.o);
    extra.push({ id: o.id, prefab: PATH + name, pos: frame.c, rot: turnOf(frame.ax), scale: [1, 1, 1], color: o.color });
  }
  return extra.length ? { bytes: writeLevel(L, gone, extra), files, shapes: extra.length, boxes: gone.size } : null;
}
window.SSModShapes = { smooth, GAMES };
})();
