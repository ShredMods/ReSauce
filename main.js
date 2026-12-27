/*
 * ReSauce — page script (runs in the page's MAIN world at document_start)
 * 1) Local override: intercepts the game's .data download and serves a patched copy.
 * 2) Remembers the outfit the game shows you, so the editor can paint your rider with it.
 * 3) A small "ReSauce" button; the menu itself is editor.js.
 */
(() => {
'use strict';
if (window.__reSauce) return; window.__reSauce = true;
const VERSION = '1.0.1';
const Core = () => window.SSModCore;
const DATA_RE = /\/Build\/[^?#]*\.data(\.gz|\.br|\.unityweb)?([?#]|$)/i;
const state = { dataUrl: null, A: null, recipe: null, models: new Map() };

const icon = (name, size) => window.SSModIcon(name, size);
const gunzip = u8 => new Response(new Blob([u8]).stream().pipeThrough(new DecompressionStream('gzip')));
const b64 = buf => { let s = ''; const u = new Uint8Array(buf); for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000)); return btoa(s); };
const unb64 = s => { const b = atob(s), u = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); return u; };

/* ------------------------------------------------------------------ storage */
const db = (() => {
  let p;
  const open = () => p || (p = new Promise((res, rej) => {
    const r = indexedDB.open('resauce', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('kv');
    r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
  }));
  const run = async (mode, fn) => {
    const d = await open();
    return new Promise((res, rej) => { const t = d.transaction('kv', mode); const req = fn(t.objectStore('kv')); t.oncomplete = () => res(req && req.result); t.onerror = t.onabort = () => rej(t.error); });
  };
  return { get: k => run('readonly', s => s.get(k)), put: (k, v) => run('readwrite', s => s.put(v, k)), del: k => run('readwrite', s => s.delete(k)) };
})();
const newRecipe = () => ({ enabled: true, rev: 1, parts: {}, accessories: [], files: {} });
async function loadRecipe() {
  if (!state.recipe) state.recipe = (await db.get('recipe').catch(() => null)) || newRecipe();
  state.recipe.parts = state.recipe.parts || {}; state.recipe.accessories = state.recipe.accessories || []; state.recipe.files = state.recipe.files || {};
  return state.recipe;
}
async function saveRecipe() { await db.put('recipe', state.recipe); }
async function storeFile(file) {
  const id = Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  await db.put('file:' + id, { name: file.name, type: file.type, data: await file.arrayBuffer() });
  state.recipe.files[id] = { name: file.name }; return id;
}
// Collect files from a drop (folders included) or a file input
async function gatherFiles(src) {
  const out = [];
  const walk = async (entry) => {
    if (!entry) return;
    if (entry.isFile) { out.push(await new Promise((res, rej) => entry.file(res, rej))); return; }
    if (entry.isDirectory) {
      const reader = entry.createReader();
      for (;;) { const batch = await new Promise((res, rej) => reader.readEntries(res, rej)); if (!batch.length) break; for (const e of batch) await walk(e); }
    }
  };
  if (src && src.items) {
    const entries = [...src.items].map(it => it.webkitGetAsEntry && it.webkitGetAsEntry()).filter(Boolean);
    if (entries.length) { for (const e of entries) await walk(e); return out; }
  }
  return [...((src && src.files) || src || [])];
}
// Store a model + its companion files. Returns {model, extras, name}
async function storeModelFiles(files) {
  const C = Core();
  const models = files.filter(f => C.MODEL_EXT.test(f.name));
  if (!models.length) throw new Error('No model found. Use a .glb, .gltf or .obj file.');
  const main = models.find(f => /\.glb$/i.test(f.name)) || models.find(f => /\.gltf$/i.test(f.name)) || models[0];
  let companions = files.filter(f => f !== main && (/\.(bin|mtl)$/i.test(f.name) || C.IMAGE_EXT.test(f.name)) && f.size < 64 * 1024 * 1024);
  // the game only uses color textures: drop normal/gloss/specular/etc. maps when a color one is present
  const AUX = /norm|nrm|gloss|rough|metal|spec|_ao\b|ao\.|occl|emis|height|bump|disp/i;
  if (companions.some(f => C.IMAGE_EXT.test(f.name) && !AUX.test(f.name))) companions = companions.filter(f => !(C.IMAGE_EXT.test(f.name) && AUX.test(f.name)));
  const model = await storeFile(main), extras = [];
  for (const f of companions) extras.push(await storeFile(f));
  return { model, extras, name: main.name, count: companions.length };
}

const getFileAny = id => db.get('file:' + id);
/* ------------------------------------------------------------------ the override */
const origFetch = window.fetch.bind(window);
// a dropped connection ("Failed to fetch") gets two more tries before we give up
async function fetchRetry(url, opts) {
  for (let n = 0; ; n++) { try { return await origFetch(url, opts); } catch (e) { if (n >= 2) throw e; await new Promise(r => setTimeout(r, 600 * (n + 1))); } }
}
async function fetchOriginalBytes(url) {
  const r = await fetchRetry(url, { credentials: 'same-origin' });
  if (!r.ok) throw new Error('HTTP ' + r.status + ' fetching game data');
  let u8 = new Uint8Array(await r.arrayBuffer());
  if (u8[0] === 0x1f && u8[1] === 0x8b) u8 = new Uint8Array(await gunzip(u8).arrayBuffer());
  return u8;
}
const hasMods = r => r && r.enabled && (Object.keys(r.parts || {}).length || (r.accessories || []).length || r.filler || r.hud || (r.sky && r.sky.source === 'image' && r.sky.image) || (r.skis && Object.keys(r.skis).length));
// What a finished build depends on. Apply and the next page load must use the same key, or the game gets built twice.
function buildKey(url, recipe) {
  const pants = recipe.filler && recipe.filler.match === 'pants' && recipe.wear && recipe.wear.pants;
  return (pants ? '|fpw' + pants : '') + url + '|' + recipe.rev + '|' + VERSION;
}
async function buildMods(url, recipe) {
  const res = await Core().applyRecipe(await fetchOriginalBytes(url), recipe, getFileAny);
  console.log('[ReSauce]\n' + res.report.join('\n'));
  return { key: buildKey(url, recipe), bytes: res.bytes, plans: res.plans || {} };
}
async function serveData(url, input, init) {
  const abs = new URL(url, location.href).href; state.dataUrl = abs;
  const recipe = await db.get('recipe').catch(() => null), modded = hasMods(recipe);
  await loader.show(modded ? 'Loading your mods' : 'Loading game'); loader.hideWhenGameStarts();
  if (!modded) return origFetch(input, init);
  try {
    let built = await db.get('built').catch(() => null);
    if (!built || built.key !== buildKey(abs, recipe)) {
      built = await buildMods(abs, recipe);
      db.put('built', built).catch(e => console.warn('[ReSauce] cache', e));
    }
    state.plans = built.plans || {};
    state.hudLive = true;   // every build has the handles for the live game-screen switches
    toast('Mods applied', 'ok', 3500);
    await loader.show('Starting game');
    return new Response(built.bytes, { status: 200, headers: { 'Content-Type': 'application/octet-stream', 'Content-Length': String(built.bytes.byteLength) } });
  } catch (e) {
    console.error('[ReSauce]', e);
    toast(e.message === 'Failed to fetch' ? 'Connection dropped. Refresh to load your mods.' : 'Mods failed: ' + e.message + '. Loading the normal game.', 'err', 9000);
    return origFetch(input, init);
  }
}
/* --- smooth shapes (shapes.js): the level's reply is changed on its way to the game, and the meshes it then asks for come from here --- */
const LEVEL_RE = /\/api\/v1\/level\/getLevelInfo\.php/i, SHAPE_RE = /\/assets\/features\/[^?#]*\/(resauce-shape-[\w-]+)$/, SAVE_RE = /\/api\/v1\/level\/[^?#]*save/i;
const shapeFiles = new Map();
const gzip = text => new Response(new Blob([text]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer();
async function serveLevel(input, init) {
  const r = await loadRecipe().catch(() => null), game = (/\/builds\/webgl\/(\d+)\//.exec(state.dataUrl || '') || [])[1];
  if (!r || !r.shapes || r.enabled === false || !window.SSModShapes.GAMES[game]) return origFetch(input, init);
  const res = await origFetch(input, init);
  try {
    // your own levels keep their boxes: you could save them, and the meshes only exist here
    const me = new URLSearchParams(await new Response(init.body).text()).get('uid'), list = JSON.parse(await gunzip(unb64(await res.clone().text())).text());
    let changed = false;
    for (const level of list) {
      if (!level.levelData || !me || !level.uid || String(level.uid) === me) continue;
      const done = window.SSModShapes.smooth(unb64(level.levelData), game); if (!done) continue;
      level.levelData = b64(done.bytes); done.files.forEach((file, name) => shapeFiles.set(name, file)); changed = true;
    }
    if (changed) return new Response(b64(await gzip(JSON.stringify(list))), { status: res.status, headers: { 'Content-Type': res.headers.get('Content-Type') || 'text/html' } });
  } catch (e) { console.warn('[ReSauce] smooth shapes', e); }
  return res;
}
// a copy with our meshes in it would be missing those parts for everyone, so it never leaves the page
async function saveLevel(input, init) {
  const body = init && init.body ? new TextDecoder('latin1').decode(await new Response(init.body).arrayBuffer()) : '';
  if (!body.includes('/resauce-shape-')) return origFetch(input, init);
  toast('Not saved. Turn off Smooth shapes, reload and try again.', 'err', 9000);
  return new Response('', { status: 409 });
}
/* --- gear textures (signed-in outfits and preset outfits): the game downloads a texture per part and puts it on that part.
       For modded parts we merge it into the mod's texture layout so custom models/accessories keep their look. --- */
const GEAR_INFO_RE = /\/gearPacks\/getGearPackInfo\.php/i, GEAR_IMG_RE = /^https?:\/\/images\.shredsauce\.com\/gear\/([A-Za-z0-9_-]+)\.png/i;
state.packPending = new Set(); state.gearOf = new Map(); state.packOf = new Map(); state.packGears = new Map(); state.gearDone = new Map();
/* Which piece of gear each texture belongs to. Learned from every outfit list the game loads (from the website or
   sent between players in multiplayer), and remembered between visits, because an unknown texture can't be put in
   the right place on a modded part and scrambles that rider's look. */
const GEARMAP_MAX = 6000;
state.gearMapReady = db.get('gearmap').then(m => { if (m && typeof m === 'object') for (const [id, g] of Object.entries(m)) if (!state.gearOf.has(id)) state.gearOf.set(id, g); }).catch(() => {});
let gearMapT = 0, gearMapDirty = false;
function learnGear(id, gear) {
  if (!id || !gear || !/^[A-Za-z0-9_-]{3,24}$/.test(id) || !/^[a-z][a-z0-9_]{1,23}$/.test(gear) || state.gearOf.get(id) === gear) return;
  state.gearOf.set(id, gear); gearMapDirty = true;
  clearTimeout(gearMapT); gearMapT = setTimeout(() => {
    if (!gearMapDirty) return; gearMapDirty = false;
    const all = [...state.gearOf.entries()].slice(-GEARMAP_MAX);
    db.put('gearmap', Object.fromEntries(all)).catch(e => console.warn('[ReSauce] gear map', e));
  }, 1500);
}
// find {"id":"…","gear":"…"} pairs in any text (also inside gzip+base64 blobs, the way the game sends outfits)
const PAIR_RES = [/"id"\s*:\s*"([A-Za-z0-9_-]{3,24})"[^{}]{0,300}?"gear"\s*:\s*"([a-z][a-z0-9_]{1,23})"/g, /"gear"\s*:\s*"([a-z][a-z0-9_]{1,23})"[^{}]{0,300}?"id"\s*:\s*"([A-Za-z0-9_-]{3,24})"/g];
async function learnFromText(t, depth = 0) {
  if (!t || t.length > 4e6) return 0; let n = 0;
  if (t.indexOf('"gear"') >= 0) {
    for (const m of t.matchAll(PAIR_RES[0])) { learnGear(m[1], m[2]); n++; }
    for (const m of t.matchAll(PAIR_RES[1])) { learnGear(m[2], m[1]); n++; }
  }
  if (depth < 2 && t.indexOf('H4sI') >= 0) for (const m of t.matchAll(/H4sI[A-Za-z0-9+/=]{20,}/g)) {
    try {
      n += await learnFromText(await gunzip(unb64(m[0])).text(), depth + 1);
    } catch (e) { /* not ours */ }
  }
  return n;
}
// multiplayer: other riders' outfits can arrive over the game's live connection instead of from the website
(function sniffSockets() {
  const WS = window.WebSocket; if (!WS || WS.__ssm) return;
  const scan = data => {
    try {
      if (typeof data === 'string') { if (data.indexOf('gear') >= 0 || data.indexOf('H4sI') >= 0) learnFromText(data); return; }
      const u = data instanceof ArrayBuffer ? new Uint8Array(data) : ArrayBuffer.isView(data) ? new Uint8Array(data.buffer, data.byteOffset, data.byteLength) : null;
      if (!u || u.length < 20 || u.length > 2e6) return;
      const t = new TextDecoder('latin1').decode(u); if (t.indexOf('gear') >= 0 || t.indexOf('H4sI') >= 0) learnFromText(t);
    } catch (e) { /* ignore */ }
  };
  const P = WS.prototype, desc = Object.getOwnPropertyDescriptor(P, 'onmessage'), add = P.addEventListener;
  P.addEventListener = function (type, fn, opts) {
    if (type === 'message' && typeof fn === 'function' && !fn.__ssm) { const w = function (ev) { scan(ev.data); return fn.apply(this, arguments); }; w.__ssm = true; return add.call(this, type, w, opts); }
    return add.call(this, type, fn, opts);
  };
  if (desc && desc.set) Object.defineProperty(P, 'onmessage', { configurable: true, enumerable: desc.enumerable, get: desc.get, set(fn) { desc.set.call(this, typeof fn === 'function' ? function (ev) { scan(ev.data); return fn.apply(this, arguments); } : fn); } });
  WS.__ssm = true;
})();
async function decodePackInfo(text) {
  let t = text.trim();
  if (/^H4sI/.test(t)) t = await gunzip(unb64(t)).text();
  const packs = [].concat(JSON.parse(t)).filter(Boolean); state.lastPacks = packs;
  if (ownPage() && !state.ownGearPack && packs[0] && packs[0].Name !== undefined) state.ownGearPack = packs[0];
  for (const p of packs) {
    const configs = (p.gearConfig && p.gearConfig.configs) || [], key = String(p.urlid || p.id || 'pack');
    state.packGears.set(key, configs.map(c => c.gear).filter(Boolean));
    for (const c of configs) if (c.id && c.gear) { learnGear(c.id, c.gear); state.packOf.set(c.id, key); }
  }
  // the outfit your rider now shows on the menu: remember which parts it wears
  if (ownPage() && packs.length) { const key = String(packs[0].urlid || packs[0].id || 'pack'); await setOutfit(key, state.packGears.get(key) || []); }
}
/* --- the outfit your rider wears: remember each part's texture so the editor shows your real look --- */
// Only on the menu / singleplayer page: in multiplayer rooms other riders' outfits load too.
const ownPage = () => !/^\/room\//i.test(location.pathname);
let lookT = 0;
function saveLook() {
  state.look.time = Date.now();
  clearTimeout(lookT); lookT = setTimeout(() => db.put('look', state.look).catch(e => console.warn('[ReSauce] look', e)), 600);
  window.dispatchEvent(new CustomEvent('ssm-look'));
}
async function setOutfit(pack, worn) {
  if (state.look === undefined) state.look = await db.get('look').catch(() => null);
  if (!state.look || state.look.pack !== pack) state.look = { pack, worn, parts: {} }; else state.look.worn = worn;
  saveLook();
}
async function rememberGear(id, blob) {
  try {
    if (!ownPage()) return;
    if (state.packPending.size) await Promise.allSettled([...state.packPending]);
    const gear = state.gearOf.get(id); if (!gear) return;
    const pack = state.packOf.get(id) || '';
    if (state.look === undefined) state.look = await db.get('look').catch(() => null);
    if (!state.look || state.look.pack !== pack) state.look = { pack, worn: state.packGears.get(pack) || [], parts: {} };
    state.look.parts[gear] = { id, png: await blob.arrayBuffer() };
    saveLook();
  } catch (e) { console.warn('[ReSauce] remember outfit', e); }
}
/* Signed out, the game dresses your rider from the gear saved in its own settings (not your account): read that, so
   the editor shows the same gear. Settings files are per page; the newest one with a gear setup is the one in use. */
async function localGear() {
  try {
    const idb = await new Promise((res, rej) => { const r = indexedDB.open('/idbfs'); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
    let best = null;
    await new Promise(res => {
      let c; try { c = idb.transaction('FILE_DATA', 'readonly').objectStore('FILE_DATA').openCursor(); } catch (e) { return res(); }
      c.onsuccess = () => { const cur = c.result; if (!cur) return res(); const v = cur.value;
        if (/\/PlayerPrefs$/.test(String(cur.key)) && v && v.contents && (!best || v.timestamp > best.t)) {
          let t = ''; const b = v.contents; for (let i = 0; i < b.length; i++) t += String.fromCharCode(b[i]);
          if (t.includes('GearConfig')) best = { t: v.timestamp, text: t, bytes: b };
        }
        cur.continue(); };
      c.onerror = () => res();
    });
    idb.close(); if (!best) return null;
    const json = key => { const i = best.text.indexOf(key); if (i < 0) return null; const j = best.text.indexOf('{', i); let d = 0, e = j;
      for (; e < best.text.length; e++) { if (best.text[e] === '{') d++; else if (best.text[e] === '}' && !--d) break; }
      try { return JSON.parse(best.text.slice(j, e + 1)); } catch (x) { return null; } };
    let rig = null; const ri = best.text.indexOf('rigType');   // (an int: 2 = skier)
    if (ri >= 0 && best.bytes[ri + 7] === 0xFE) rig = best.bytes[ri + 8] === 2 ? 'Skier' : 'Snowboarder';
    const sk = json('GearConfigSkier'), sb = json('GearConfigSnowboarder'), cfg = (rig === 'Snowboarder' ? sb || sk : sk || sb);
    if (!cfg || !Array.isArray(cfg.configs)) return null;
    return { rig: cfg === sb ? 'Snowboarder' : 'Skier', configs: cfg.configs.filter(c => c && c.gear) };
  } catch (e) { return null; }
}
async function learnLocalGear() {
  if (state.lastPacks && state.lastPacks.length) return null;   // (the game loaded an outfit from your account: that one counts)
  const lg = await localGear(); if (!lg) return null;
  const worn = lg.configs.map(c => c.gear);
  for (const c of lg.configs) if (c.id) { learnGear(c.id, c.gear); state.packOf.set(c.id, 'local'); }
  state.packGears.set('local', worn);
  return { worn, rig: lg.rig };
}
learnLocalGear().catch(() => {});   // early, so the textures the game downloads for that gear are recognised
async function getLook() {
  if (state.look === undefined) state.look = await db.get('look').catch(() => null);
  const lg = await learnLocalGear().catch(() => null);
  if (lg) {
    if (!state.look || state.look.pack !== 'local') state.look = { pack: 'local', worn: lg.worn, parts: {} }; else state.look.worn = lg.worn;
    state.look.rig = lg.rig;
  }
  return state.look;
}
// which piece of gear is this texture? Waits for every outfit list that's still loading; if it's still unknown
// (its outfit list may be on its way), waits a little longer, because the wrong layout scrambles that rider's textures.
async function gearFor(id) {
  await state.gearMapReady;
  for (let t = 0; t < 120 && !state.gearOf.has(id); t++) {
    if (state.packPending.size) await Promise.allSettled([...state.packPending]);
    else if (state.plans && Object.keys(state.plans).length) await new Promise(r => setTimeout(r, 100)); else break;
  }
  if (!state.gearOf.has(id) && state.plans && Object.keys(state.plans).length) console.warn('[ReSauce] gear texture with no outfit info:', id);
  return state.gearOf.get(id);
}
async function serveGearImage(id, input, init) {
  const gear = await gearFor(id), plan = gear && state.plans && state.plans[gear];
  const worn = gear && await isMine(id) ? await wornPng(gear).catch(() => null) : null;   // a wardrobe design you chose for this piece
  if (!plan) {
    const p = origFetch(input, init); p.then(r => r.ok && r.clone().blob()).then(b => b && rememberGear(id, b)).catch(() => {});
    return worn ? new Response(worn, { status: 200, headers: { 'Content-Type': 'image/png', 'Content-Length': String(worn.byteLength) } }) : p;
  }
  if (!state.gearDone.has(id)) state.gearDone.set(id, (async () => {
    const gearBlob = await origFetch(input, init).then(r => { if (!r.ok) throw new Error('HTTP ' + r.status); return r.blob(); });
    rememberGear(id, gearBlob);
    if (plan.kind === 'replace') return plan.png;            // custom model replaces the part: keep its own texture
    const [atlas, gearImg] = await Promise.all([createImageBitmap(new Blob([plan.png], { type: 'image/png' })), createImageBitmap(worn ? new Blob([worn], { type: 'image/png' }) : gearBlob)]);
    const cv = new OffscreenCanvas(plan.w, plan.h), g = cv.getContext('2d');
    g.drawImage(atlas, 0, 0); g.imageSmoothingQuality = 'high';
    g.drawImage(gearImg, plan.cell.x, plan.cell.y, plan.cell.w, plan.cell.h);   // the player's own texture goes where the original one was
    return new Uint8Array(await (await cv.convertToBlob({ type: 'image/png' })).arrayBuffer());
  })());
  try {
    const png = await state.gearDone.get(id);
    return new Response(png, { status: 200, headers: { 'Content-Type': 'image/png', 'Content-Length': String(png.byteLength) } });
  } catch (e) { console.warn('[ReSauce] gear texture', id, e); state.gearDone.delete(id); return origFetch(input, init); }
}
/* --- wardrobe: your own textures for gear pieces (images you add).
       db 'wardrobe': [{id, gear, name, file, from, time}]; recipe.wear: {gear: design id}.
       A worn design is served in place of the game's texture for that piece of YOUR outfit, so only you see it. --- */
async function getWardrobe() { if (!state.wardrobe) state.wardrobe = (await db.get('wardrobe').catch(() => null)) || []; return state.wardrobe; }
async function saveWardrobe() { await db.put('wardrobe', state.wardrobe); window.dispatchEvent(new CustomEvent('ssm-wardrobe')); }
const GEAR_NAME_RE = /^[a-z][a-z0-9_]{1,23}$/;
async function addDesign({ gear, name, png, from = 'upload', wear = false }) {
  if (!GEAR_NAME_RE.test(gear || '')) throw new Error('Unknown piece of gear: ' + gear);
  const bytes = png instanceof ArrayBuffer ? png : png.buffer ? png.buffer : await png.arrayBuffer();
  const u = new Uint8Array(bytes, 0, 8); if (u[0] !== 0x89 || u[1] !== 0x50 || u[2] !== 0x4e || u[3] !== 0x47) throw new Error('Designs must be PNG images');
  await loadRecipe(); const w = await getWardrobe();
  const base = String(name || gear).replace(/[\u0000-\u001f]/g, '').trim().slice(0, 40) || gear;
  let nm = base, n = 2; while (w.some(d => d.gear === gear && d.name === nm)) nm = base + ' ' + n++;
  const file = await storeFile(new File([bytes], nm + '.png', { type: 'image/png' }));
  const d = { id: file, gear, name: nm, file, from, time: Date.now() }; w.push(d);
  if (wear) { state.recipe.wear = state.recipe.wear || {}; state.recipe.wear[gear] = d.id; state.recipe.enabled = true; }
  await saveRecipe(); await saveWardrobe(); return d;
}
async function removeDesign(id) {
  await loadRecipe(); const w = await getWardrobe(), i = w.findIndex(d => d.id === id); if (i < 0) return;
  const [d] = w.splice(i, 1);
  if (state.recipe.wear && state.recipe.wear[d.gear] === id) delete state.recipe.wear[d.gear];
  delete state.recipe.files[d.file]; await db.del('file:' + d.file).catch(() => {});
  await saveRecipe(); await saveWardrobe();
}
async function wearDesign(gear, id) {   // id null = the game's own texture again
  await loadRecipe(); state.recipe.wear = state.recipe.wear || {};
  if (id) { state.recipe.wear[gear] = id; state.recipe.enabled = true; } else delete state.recipe.wear[gear];
  await saveRecipe(); window.dispatchEvent(new CustomEvent('ssm-wardrobe'));
}
async function wornPng(gear) {
  const r = await db.get('recipe').catch(() => null), id = r && r.enabled && r.wear && r.wear[gear];
  if (!id) return null;
  const f = await db.get('file:' + id).catch(() => null); return f ? new Uint8Array(f.data) : null;
}
// is this gear texture part of your own outfit? (multiplayer rooms load everyone's gear)
async function isMine(id) {
  const look = await getLook();
  if (!look) return ownPage();
  if (ownPage() && state.packOf.get(id) === look.pack) return true;
  return Object.values(look.parts || {}).some(p => p && p.id === id);
}
/* GitHub builds: "update available" notice (once per new version) */
window.addEventListener('message', e => {
  if (e.source !== window || !e.data || e.data.__ssm !== 'remote' || !e.data.info) return;
  const r = e.data.info; if (typeof r.repo !== 'string' || !/^[\w.-]+\/[\w.-]+$/.test(r.repo)) return;   // the link can only ever point at a GitHub repo
  state.remote = r; window.dispatchEvent(new CustomEvent('ssm-remote'));
  if (!r.update || state.remoteShown) return;
  let seen = null; try { seen = localStorage.getItem('resauce-update-seen'); } catch (x) { /* ignore */ }
  if (seen === r.latest) return; state.remoteShown = true;
  const b = document.createElement('div');
  b.style.cssText = 'position:fixed;left:16px;bottom:64px;z-index:2147483646;background:#1b1e23;color:#e9e9ea;border:1px solid #3a3f47;border-radius:10px;padding:10px 12px;font:13px system-ui,sans-serif;max-width:320px;box-shadow:0 6px 24px #0008';
  b.innerHTML = '<b>ReSauce update available</b> (<span></span>)<div style="margin:6px 0 8px;color:#b9bec7">Run <b>Update ReSauce.bat</b> and reload, or download it from GitHub.</div><div style="display:flex;gap:12px"><a target="_blank" rel="noopener" style="display:flex;align-items:center;gap:5px;color:#8fb0ff">Open GitHub' + icon('external', 14) + '</a><a href="#" style="color:#b9bec7">Not now</a></div>';
  b.querySelector('span').textContent = 'v' + r.current + ' to v' + r.latest;
  const [gh, no] = b.querySelectorAll('a'); gh.href = 'https://github.com/' + r.repo;
  no.onclick = ev => { ev.preventDefault(); try { localStorage.setItem('resauce-update-seen', r.latest); } catch (x) { /* ignore */ } b.remove(); };
  (document.body || document.documentElement).appendChild(b);
});
/* --- game screen switches, live: the build gives the speed display, the gear and the chat a filled mask image, named SSM_HUD_<item>_<n>
       (see core.js hudMasks); here we empty or fill it through Unity's SendMessage. Scenes reload their UI, so while anything is hidden
       it's applied again every few seconds. --- */
const HUD_KEYS = { speed: 2, settings: 2, chat: 2 };   // live: the speed display (mask), the chat window (its own fade). The gear and chat button change on reload (core.js HUD_SCALE)
const HUD_CHAT_WINDOWS = ['Main Dock', 'Chatbox'];   // the chat's own panels: faded by their own script (ChatBehaviourUI.SetCanvasGroupAlpha)
function applyHud(r = state.recipe, force = false) {
  const u = window.unityInstance; if (!u || !state.hudLive || !r) return;
  for (const [k, n] of Object.entries(HUD_KEYS)) {
    const hide = r.enabled !== false && r.hud && r.hud[k] === false;
    if (!hide && !force && !(state.hudShown && state.hudShown[k] === false)) continue;   // nothing to undo
    for (let i = 1; i <= n; i++) try { u.SendMessage('SSM_HUD_' + k + '_' + i, 'set_fillAmount', hide ? 0 : 1); } catch (e) { /* not in this scene */ }
    if (k === 'chat') for (const w of HUD_CHAT_WINDOWS) try { u.SendMessage(w, 'SetCanvasGroupAlpha', hide ? 0 : 1); } catch (e) { /* chat not open */ }
    (state.hudShown = state.hudShown || {})[k] = !hide;
  }
}
setInterval(() => { const r = state.recipe; if (r && r.hud && Object.values(r.hud).includes(false) && /\/(level|room)\//.test(location.pathname)) applyHud(r); }, 3000);
window.addEventListener('ssm-hud', () => applyHud(state.recipe, true));
// Alt+H: hide or show the whole game screen (speed, gear, chat) at once
window.addEventListener('keydown', async e => {
  if (!window.SSModKeys.is(e, 'hud') || e.repeat) return;
  const t = e.composedPath()[0]; if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA')) return;
  e.preventDefault(); e.stopImmediatePropagation(); await loadRecipe(); const r = state.recipe;
  const keys = ['speed', 'settings', 'chat'], anyShown = keys.some(k => !(r.hud && r.hud[k] === false));
  r.hud = Object.assign({}, r.hud); for (const k of keys) { if (anyShown) r.hud[k] = false; else delete r.hud[k]; }
  r.enabled = true; await saveRecipe(); applyHud(r, true); window.dispatchEvent(new CustomEvent('ssm-hud-changed'));
  toast(!state.hudLive ? 'Saved. Reload the game to see it.' : anyShown ? 'Game screen hidden (' + window.SSModKeys.label('hud') + ' to show)' : 'Game screen shown', 'info', 2500);
}, true);

window.fetch = function (input, init) {
  try {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input && input.url;
    if (url && DATA_RE.test(url)) return serveData(url, input, init);
    if (url && LEVEL_RE.test(url)) return serveLevel(input, init);
    const shape = url && SHAPE_RE.exec(url);
    if (shape && shapeFiles.has(shape[1])) return Promise.resolve(new Response(shapeFiles.get(shape[1]), { headers: { 'Content-Type': 'application/octet-stream' } }));
    if (url && shapeFiles.size && SAVE_RE.test(url)) return saveLevel(input, init);
    if (url && GEAR_INFO_RE.test(url)) {
      const p = origFetch(input, init);
      // several riders' outfits can load at once (multiplayer): keep every pending one, not just the last
      const parse = p.then(r => r.clone().text()).then(decodePackInfo).catch(e => console.warn('[ReSauce] gear pack', e));
      state.packPending.add(parse); parse.finally(() => state.packPending.delete(parse));
      return p;
    }
    const m = url && GEAR_IMG_RE.exec(url);
    if (m) return serveGearImage(m[1], input, init);
    if (url && /shredsauce\.com\/(api|gearPacks|gear)\//i.test(url)) {   // other outfit lists (default fits, profiles, …)
      const p = origFetch(input, init);
      p.then(r => r.ok && r.clone().text()).then(t => t && learnFromText(t)).catch(() => {});
      return p;
    }
  } catch (e) { /* fall through */ }
  return origFetch(input, init);
};

/* ------------------------------------------------------------------ page UI: one button + toasts (the menu is editor.js) */
const CSS = `
:host{all:initial}
*{box-sizing:border-box;font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif}
.fab{position:fixed;left:16px;bottom:16px;z-index:2147483000;background:#111;color:#fff;border:1px solid #444;border-radius:999px;padding:10px 16px;font-size:14px;font-weight:600;cursor:pointer;box-shadow:0 4px 18px rgba(0,0,0,.4)}
.fab:hover{background:#222}
.hidden{display:none!important}
.ic{display:block;flex:none}
.toast{display:flex;align-items:center;gap:8px;position:fixed;left:50%;transform:translateX(-50%);bottom:22px;z-index:2147483005;background:#1d2433;color:#fff;border:1px solid #3d6bff;padding:10px 16px;border-radius:10px;font-size:13px;box-shadow:0 6px 24px rgba(0,0,0,.4)}
.toast.ok{border-color:#3fbf6f}.toast.ok .ic{color:#3fbf6f}.toast.err{border-color:#ff5d5d}.toast.err .ic{color:#ff8a8a}
.load{position:fixed;inset:0;z-index:2147483006;display:flex;align-items:center;justify-content:center;pointer-events:none}
.load:not(.dim){padding-top:28vh}   /* below the game's own loading bar */
.load.dim{background:rgba(0,0,0,.55);pointer-events:auto}
.load .box{width:260px;background:#15171b;color:#e9e9ea;border:1px solid #2c2f36;border-radius:14px;padding:16px 18px;box-shadow:0 16px 50px rgba(0,0,0,.5)}
.load .top{display:flex;align-items:center;gap:10px;font-size:14px;font-weight:600}
.load .bar{margin-top:14px;height:4px;border-radius:4px;background:#2a2e35;overflow:hidden}
.load .bar i{display:block;width:40%;height:100%;border-radius:4px;background:#3d6bff;animation:slide 1.3s ease-in-out infinite;will-change:transform}
.spin{display:block;flex:none;animation:spin .8s linear infinite;will-change:transform}
@keyframes spin{to{transform:rotate(360deg)}}
@keyframes slide{from{transform:translateX(-100%)}to{transform:translateX(250%)}}
@media (prefers-reduced-motion:reduce){.spin{animation-duration:3s}.load .bar i{animation-duration:4s}}
`;
let root;
function toast(msg, kind = 'info', ms = 3000) {
  if (!root) { console.log('[ReSauce]', msg); return; }
  let t = root.querySelector('.toast'); if (!t) { t = document.createElement('div'); root.appendChild(t); }
  t.className = 'toast ' + kind; t.innerHTML = (kind === 'ok' ? icon('check') : kind === 'err' ? icon('warning') : '') + '<span></span>'; t.lastChild.textContent = msg; clearTimeout(t._h);
  if (ms) t._h = setTimeout(() => t.remove(), ms);
}
// Building mods blocks the page for seconds, so the loader only animates transforms (those keep moving while the page is
// busy), and show() waits until the browser has really drawn it. dim: cover the page too.
const loader = {
  async show(text, dim = false) {
    loader.want = [text, dim]; if (!root) return;   // (level pages can start loading before the page UI exists: buildUI shows it then)
    let l = root.querySelector('.load');
    if (!l) { l = document.createElement('div'); l.setAttribute('role', 'status'); l.innerHTML = '<div class="box"><div class="top"><span class="spin">' + icon('loader', 18) + '</span><span class="msg"></span></div><div class="bar"><i></i></div></div>'; root.appendChild(l); }
    l.className = 'load' + (dim ? ' dim' : ''); l.querySelector('.msg').textContent = text;
    await new Promise(r => { requestAnimationFrame(() => requestAnimationFrame(r)); setTimeout(r, 100); });   // (the timeout is for background tabs, which don't draw)
  },
  hide() { loader.want = null; clearInterval(loader.timer); const l = root && root.querySelector('.load'); if (l) l.remove(); },
  hideWhenGameStarts() {
    const giveUp = Date.now() + 90000; clearInterval(loader.timer);
    loader.timer = setInterval(() => { if (window.unityInstance || Date.now() > giveUp) loader.hide(); }, 200);
  },
};
function buildUI() {
  const host = document.createElement('div'); host.id = 'resauce';
  document.documentElement.appendChild(host);
  root = host.attachShadow({ mode: 'open' });
  root.innerHTML = `<style>${CSS}</style><div class="fab" id="fab">ReSauce</div>`;
  root.querySelector('#fab').onclick = () => { if (window.SSModUI.openEditor) window.SSModUI.openEditor(); else toast('Still loading. Try again in a second.'); };
  // keep the game from grabbing keys while typing in the menu
  root.addEventListener('keydown', e => e.stopPropagation(), true);
  // fullscreen only draws the element that went fullscreen (the game's box, see weather.js), so the button and the
  // menu move into it while fullscreen and back onto the page afterwards
  const place = () => {
    const fe = document.fullscreenElement || document.webkitFullscreenElement, to = fe && fe.tagName !== 'CANVAS' ? fe : document.documentElement;
    if (host.parentNode !== to) to.appendChild(host);
    const fab = root.querySelector('#fab'); if (fab) fab.style.display = fe ? 'none' : '';   // no button over the game in fullscreen (Alt+M still opens the menu)
  };
  document.addEventListener('fullscreenchange', () => setTimeout(place, 0)); document.addEventListener('webkitfullscreenchange', () => setTimeout(place, 0));
  place();
  if (loader.want) loader.show(...loader.want);
}

/* ------------------------------------------------------------------ actions (used by the menu) */
function findDataUrl() {
  if (state.dataUrl) return state.dataUrl;
  try { if (window.config && window.config.dataUrl) return new URL(window.config.dataUrl, location.href).href; } catch (e) { /* ignore */ }
  const e = performance.getEntriesByType('resource').map(r => r.name).find(n => DATA_RE.test(n));
  return e || null;
}
// (the wind sound asks for this while the page is still loading, before the game's address is known)
async function dataBytes() {
  for (let n = 0; n < 120 && !findDataUrl(); n++) await new Promise(r => setTimeout(r, 500));
  const url = findDataUrl(); if (!url) throw new Error('Game not loaded yet');
  return fetchOriginalBytes(url);
}
async function ensureAnalysis() {
  if (state.A) return state.A;
  const url = findDataUrl(); if (!url) throw new Error('Game not loaded yet. Try again in a moment.');
  const A = Core().analyze(await fetchOriginalBytes(url));
  if (!A.parts.length) throw Object.assign(new Error('This version of the game isn\'t supported yet. Use shredsauce.com instead of the beta.'), { unsupported: true });
  return (state.A = A);
}
function bodyPart(A) {
  const rp = Core().riderParts(A);
  return rp.find(p => p.id === 'body_head') || rp.slice().sort((a, b) => b.boneNames.length - a.boneNames.length)[0];
}
async function getModel(main, extras = []) {
  const key = main + '|' + extras.join(',');
  if (state.models.has(key)) return state.models.get(key);
  const f = await db.get('file:' + main); if (!f) throw new Error('Model file missing. Add it again.');
  const ex = new Map(); for (const id of extras) { const e = await db.get('file:' + id); if (e) ex.set(e.name.toLowerCase(), e); }
  const m = await Core().loadModel(f.name, f.data, ex); state.models.set(key, m); return m;
}
// Replace the whole rider with one model (other parts hidden). Returns the changed part id.
async function setFullCharacter(files) {
  const A = await ensureAnalysis(); await loadRecipe();
  const s = await storeModelFiles(files); await getModel(s.model, s.extras); // validates
  const body = bodyPart(A);
  state.recipe.parts = {};
  state.recipe.parts[body.id] = { mode: 'replace', model: s.model, extras: s.extras, cfg: {} };
  for (const p of Core().riderParts(A)) if (p.id !== body.id) state.recipe.parts[p.id] = { mode: 'hide' };
  state.recipe.enabled = true; await saveRecipe(); return body.id;
}
async function setPartModel(pid, files) {
  await ensureAnalysis(); await loadRecipe();
  const s = await storeModelFiles(files); await getModel(s.model, s.extras);
  state.recipe.parts[pid] = { mode: 'replace', model: s.model, extras: s.extras, cfg: {} };
  state.recipe.enabled = true; await saveRecipe(); return s.name;
}
async function addAccessory(files, bone = 'back') {
  await ensureAnalysis(); await loadRecipe();
  const s = await storeModelFiles(files); await getModel(s.model, s.extras);
  state.recipe.accessories.push({ model: s.model, extras: s.extras, name: s.name, bone, cfg: { size: 1 } });
  state.recipe.enabled = true; await saveRecipe();
  return state.recipe.accessories.length - 1;
}
async function applyAndReload() {
  await loader.show('Applying mods', true);
  try {
    await loadRecipe(); state.recipe.rev = (state.recipe.rev || 0) + 1; await saveRecipe(); await db.del('built');
    const url = hasMods(state.recipe) && findDataUrl();
    if (url) await db.put('built', await buildMods(url, state.recipe));
    await loader.show('Reloading', true);
    location.reload();
  } catch (e) { loader.hide(); throw e; }
}
async function setEnabled(on) { await loadRecipe(); state.recipe.enabled = !!on; await saveRecipe(); }
async function removeAll() { state.recipe = newRecipe(); await saveRecipe(); await db.del('built'); state.models.clear(); }
function download(bytes, name, type = 'application/octet-stream') {
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([bytes], { type })); a.download = name;
  document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 2000);
}
async function downloadTemplate() {
  const A = await ensureAnalysis();
  const glb = await Core().buildTemplate(A, Core().riderParts(A).map(p => p.id));
  download(glb, 'shredsauce_rider_template.glb', 'model/gltf-binary');
}
function usedFileIds(r) {
  const ids = new Set();
  for (const s of Object.values(r.parts || {})) { if (s.model) ids.add(s.model); if (s.texture) ids.add(s.texture); (s.extras || []).forEach(i => ids.add(i)); }
  for (const a of r.accessories || []) { ids.add(a.model); if (a.texture) ids.add(a.texture); (a.extras || []).forEach(i => ids.add(i)); }
  return ids;
}
async function exportPack() {
  await loadRecipe(); const files = {};
  for (const id of usedFileIds(state.recipe)) { const f = await db.get('file:' + id); if (f) files[id] = { name: f.name, type: f.type, data: b64(f.data) }; }
  download(JSON.stringify({ format: 'resauce', version: 1, recipe: state.recipe, files }), 'resauce-mods.json', 'application/json');
}
async function importPack(file) {
  const pack = JSON.parse(await file.text()); if (pack.format !== 'resauce' && pack.format !== 'shredsauce-rider-mod') throw new Error('Not a ReSauce mod file.');
  const r = pack.recipe || {}; delete r.physics; if (r.sky && r.sky.source !== 'image') delete r.sky; r.accessories = (r.accessories || []).filter(a => !a.builtin); for (const k of Object.keys(r.parts || {})) if (r.parts[k] && r.parts[k].mode === 'generated') delete r.parts[k];
  for (const [id, f] of Object.entries(pack.files || {})) await db.put('file:' + id, { name: f.name, type: f.type, data: unb64(f.data).buffer });
  state.recipe = Object.assign(newRecipe(), pack.recipe, { enabled: true }); state.models.clear(); await loadRecipe(); await saveRecipe();
}

/* ------------------------------------------------------------------ boot */
const boot = () => { if (!document.body) return setTimeout(boot, 50); buildUI(); };
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
window.SSModUI = { state, db, toast,
  api: { version: VERSION, loadRecipe, saveRecipe, ensureAnalysis, applyAndReload, recipe: () => state.recipe, getFile: getFileAny,
    storeFile, storeModelFiles, gatherFiles, setFullCharacter, setPartModel, addAccessory, setEnabled, removeAll, downloadTemplate, exportPack, importPack, getLook, dataBytes, applyHud: (r, f) => applyHud(r, f), hudLive: () => !!state.hudLive, getWardrobe, addDesign, removeDesign, wearDesign, toast } };
})();
