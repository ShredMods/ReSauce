/*
 * ReSauce — page script (runs in the page's MAIN world at document_start)
 * 1) Local override: intercepts the game's .data download and serves a patched copy.
 * 2) Remembers the outfit the game shows you, so the editor can paint your rider with it.
 * 3) A small "ReSauce" button; the menu itself is editor.js.
 */
(() => {
'use strict';
if (window.__reSauce) return;
if (window.__ssRiderMods) {   // both extensions are on: they share names on the page and would mod the game twice, so the one that comes second (this one) stays off
  const say = () => {
    const b = document.createElement('div'); b.id = 'ssm-both';
    b.style.cssText = 'position:fixed;left:16px;bottom:64px;z-index:2147483646;background:#1b1e23;color:#e9e9ea;border:1px solid #3a3f47;border-radius:10px;padding:10px 12px;font:13px system-ui,sans-serif;max-width:320px;box-shadow:0 6px 24px #0008';
    b.innerHTML = '<b>ReSauce and ReSauce Pro are both on</b><div style="margin:6px 0 8px;color:#b9bec7">Only ReSauce Pro is running here. Turn one of them off in chrome://extensions, then reload this page.</div><a href="#" style="color:#b9bec7">Close</a>';
    b.querySelector('a').onclick = e => { e.preventDefault(); b.remove(); }; document.body.appendChild(b);
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', say); else say();
  return;
}
window.__reSauce = true;
const VERSION = '1.5.2';
const Core = () => window.SSModCore;
const DATA_RE = /\/Build\/[^?#]*\.data(\.gz|\.br|\.unityweb)?([?#]|$)/i;
const state = { dataUrl: null, A: null, recipe: null, models: new Map() };

/* ------------------------------------------------------------------ storage */
const db = (() => {
  let p;
  const open = () => p || (p = new Promise((res, rej) => {
    const r = indexedDB.open('resauce', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('kv');
    r.onsuccess = () => { const d = r.result; d.onclose = () => { p = null; }; d.onversionchange = () => { d.close(); p = null; }; res(d); }; r.onerror = () => rej(r.error);
  }).catch(e => { p = null; throw e; }));   // (a failed or closed connection is opened again next time)
  const run = async (mode, fn) => {
    const d = await open(); let t; try { t = d.transaction('kv', mode); } catch (e) { p = null; t = (await open()).transaction('kv', mode); }
    return new Promise((res, rej) => { const req = fn(t.objectStore('kv')); t.oncomplete = () => res(req && req.result); t.onerror = t.onabort = e => rej(t.error || (e.target && e.target.error) || new Error('Chrome couldn\'t save this')); });
  };
  // read, change and write in one go, so another tab can't save in between
  const update = async (k, fn) => { let err = null; try { await run('readwrite', s => { const q = s.get(k); q.onsuccess = () => { try { s.put(fn(q.result), k); } catch (e) { err = e; s.transaction.abort(); } }; }); } catch (e) { throw err || e; } };
  return { run, get: k => run('readonly', s => s.get(k)), put: (k, v) => run('readwrite', s => s.put(v, k)), del: k => run('readwrite', s => s.delete(k)), update };
})();
const newRecipe = () => ({ enabled: true, rev: 1, parts: {}, accessories: [], files: {} });
async function loadRecipe() {
  if (!state.recipe) { let ok = true; const got = (await db.get('recipe').catch(() => { ok = false; return null; })) || newRecipe(); if (!state.recipe) { for (const [k, d] of [['parts', {}], ['accessories', []], ['files', {}]]) got[k] = got[k] || d; state.recipe = got; recipeBase = snapRecipe(got); unread = !ok; hold(got); setTimeout(tellWaiting, 0); } }
  else if (unread) { const cur = await db.get('recipe').catch(() => null); if (cur && unread) mergeRecipe(cur); }   // (Chrome couldn't read it before: try again, so your setup isn't replaced by an empty one)
  state.recipe.parts = state.recipe.parts || {}; state.recipe.accessories = state.recipe.accessories || []; state.recipe.files = state.recipe.files || {};
  return state.recipe;
}
/* Shredsauce can be open in several tabs, each with its own copy of your setup. Before saving, whatever this tab hasn't
   changed itself is taken from what's saved now, so one tab doesn't undo what you did in another. */
let recipeBase = null, unread = false, saveChain = Promise.resolve(), saveFailed = 0;   // (recipeBase: each part of the setup as this tab last read or saved it)
const snapRecipe = r => { const o = {}; for (const k of Object.keys(r || {})) o[k] = JSON.stringify(r[k]); return o; };
function mergeRecipe(cur) {
  const r = state.recipe; if (!cur || !r || !recipeBase) return;
  if (unread) {   // what you added before the saved setup could be read goes on top of it
    unread = false; if ((r.accessories || []).length) r.accessories = (cur.accessories || []).concat(r.accessories);
    for (const k of ['parts', 'wear']) if (Object.keys(r[k] || {}).length) r[k] = Object.assign({}, cur[k], r[k]);
  }
  const both = r.rev !== undefined && JSON.stringify(r.rev) !== recipeBase.rev && JSON.stringify(cur.rev) !== recipeBase.rev;
  for (const k of new Set([...Object.keys(r), ...Object.keys(cur)])) {
    if (JSON.stringify(r[k]) !== recipeBase[k]) continue;   // changed here: keep ours
    if (JSON.stringify(cur[k]) === recipeBase[k]) continue;
    if (cur[k] === undefined) { delete r[k]; delete recipeBase[k]; } else { r[k] = cur[k]; recipeBase[k] = JSON.stringify(cur[k]); }   // (it counts as read, even if the save after this fails)
  }
  if (Object.keys(r.files || {}).length) r.files = Object.assign({}, cur.files, r.files);
  r.rev = Math.max(r.rev || 0, cur.rev || 0) + (both ? 1 : 0);   // (applied in two tabs at once: a number of its own, so neither gets the other's build)
}
const recipeTabs = (() => { try { return new BroadcastChannel('resauce-recipe'); } catch (e) { return null; } })();
async function saveRecipe() {
  const p = saveChain.then(async () => {
    let saved;   // (exactly what went in: you may change more while it's saving, and that still counts as not saved yet)
    await db.update('recipe', cur => { mergeRecipe(cur); const out = structuredClone(state.recipe); saved = snapRecipe(out); return out; });
    recipeBase = saved; hold(state.recipe); if (recipeTabs) recipeTabs.postMessage(1); tellWaiting();
  });
  saveChain = p.catch(e => { console.warn('[ReSauce] save', e); if (Date.now() - saveFailed > 20000) { saveFailed = Date.now(); toast('Couldn\'t save your changes: ' + (e && e.name === 'QuotaExceededError' ? 'your disk or Chrome\'s storage is full' : (e && e.message) || 'Chrome blocked the storage'), 'err', 8000); } }); return p;
}
if (recipeTabs) recipeTabs.onmessage = e => {
  if (plain(e.data)) { if (e.data.ask) recipeTabs.postMessage({ held: [...held], to: e.data.ask }); return; }   // (a tab freeing up space asks what the others may still need; clearSpare hears the answers)
  if (e.data === 'wardrobe') { freshWardrobe().then(() => window.dispatchEvent(new CustomEvent('ssm-wardrobe'))); return; }
  saveChain = saveChain.then(async () => {   // another tab saved: take over what this tab hasn't changed
    if (!state.recipe) return; const cur = await db.get('recipe'); if (!cur) return;
    mergeRecipe(cur); hold(state.recipe);
    window.dispatchEvent(new CustomEvent('ssm-recipe')); tellWaiting();
  }).catch(() => {});
};
async function storeFile(file) {
  const id = Date.now().toString(36) + Math.random().toString(36).slice(2, 7); held.add(id);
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
  if (!models.length) throw new Error('No model found. Include a .glb, .gltf or .obj file (textures alongside are fine).');
  const main = models.find(f => /\.glb$/i.test(f.name)) || models.find(f => /\.gltf$/i.test(f.name)) || models[0];
  let companions = files.filter(f => f !== main && (/\.(bin|mtl)$/i.test(f.name) || C.IMAGE_EXT.test(f.name)) && f.size < 64 * 1024 * 1024);
  // the game only uses color textures: drop normal/gloss/specular/etc. maps when a color one is present
  // (whole words in the name, so "special.png" and "display.png" stay; and a map that also says it's the colour one stays)
  const AUX = { test: n => {
    const w = n.replace(/\.[^.]*$/, '').replace(/([a-z])([A-Z])/g, '$1 $2').replace(/([A-Z])([A-Z][a-z])/g, '$1 $2').toLowerCase().split(/[^a-z]+/);
    if (w.some(x => /^(colou?r|basecolou?r|albedo|diffuse|diff)$/.test(x))) return false;
    return w.some(x => /^(norm|normals?|nrm|gloss|rough|metal|spec|ao|occl|emis|emit|height|bump|disp)$|(normal|normalmap|gloss|glossiness|roughness|metallic|metalness|specular|occlusion|emissive|emission|heightmap|bumpmap|displacement)$/.test(x));
  } };
  if (companions.some(f => C.IMAGE_EXT.test(f.name) && !AUX.test(f.name))) companions = companions.filter(f => !(C.IMAGE_EXT.test(f.name) && AUX.test(f.name)));
  const model = await storeFile(main), extras = [];
  for (const f of companions) extras.push(await storeFile(f));
  return { model, extras, name: main.name, count: companions.length };
}

state.session = null;
function getFileAny(id) {
  return db.get('file:' + id);
}
/* ------------------------------------------------------------------ the override */
const origFetch = window.fetch.bind(window);
// a dropped connection ("Failed to fetch") gets two more tries before we give up
async function fetchRetry(url, opts) {
  for (let n = 0; ; n++) { try { return await origFetch(url, opts); } catch (e) { if (n >= 2) throw e; await new Promise(r => setTimeout(r, 600 * (n + 1))); } }
}
async function fetchOriginalBytes(url, fresh = false) {
  const r = await fetchRetry(url, fresh ? { credentials: 'same-origin', cache: 'reload' } : { credentials: 'same-origin' });
  if (!r.ok) throw new Error('HTTP ' + r.status + ' fetching game data');
  let u8 = new Uint8Array(await r.arrayBuffer());
  if (u8[0] === 0x1f && u8[1] === 0x8b) u8 = new Uint8Array(await new Response(new Blob([u8]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer());
  return u8;
}
const hasMods = r => r && r.enabled && (Object.keys(r.parts || {}).length || (r.accessories || []).some(a => a && !a.off) || r.filler || r.hud || (r.sky && r.sky.source === 'image' && r.sky.image) || (r.skis && Object.keys(r.skis).length));
// what the built copy depends on: a different key means it has to be built again
const buildKey = (recipe, url) => (recipe.filler && recipe.filler.match === 'pants' && recipe.wear && recipe.wear.pants ? '|fpw' + recipe.wear.pants : '') + url + '|' + recipe.rev + '|' + VERSION + (recipe.hud ? '|hud' + (recipe.hud.settings === false ? 's' : '') + (recipe.hud.chat === false ? 'c' : '') : '');
const within = (p, ms) => Promise.race([p, new Promise(r => setTimeout(r, ms, null))]);   // (Chrome's storage can hang: the game doesn't wait for it forever)
/* --- what's waiting for "Apply & reload" ---
   state.ran = the setup the running game was built from. waiting() names everything that's saved now and isn't in it,
   so changing something back takes its name off again. Things that change live (weather, light, the headlamp's beam…)
   aren't in here at all. Both sides are written the same way first, so leftovers that change nothing (a slider back at
   its normal place, a model that's switched off) don't count, and neither does
   what the menu works out by itself (`over` and `lower`: what a hood, headphones or a belt go over). */
const PART_NAMES = { body_head: 'Head', body_hands: 'Arms & hands', strap: 'Helmet strap', goggles_strap: 'Goggle strap', lens: 'Goggle lens', tshirt: 'T-shirt', beaniteWithDreads: 'Beanie with dreads', left_bindings: 'Left ski binding', right_bindings: 'Right ski binding' };   // (the same names as in the menu; the others are just the game's own, written nicely)
const partName = k => PART_NAMES[k] || (k = String(k).replace(/_/g, ' '), k.charAt(0).toUpperCase() + k.slice(1));
const even = v => {
  if (typeof v === 'number') return Math.round(v * 1e5) / 1e5 || 0;
  if (Array.isArray(v)) return v.map(even);
  if (!plain(v)) return v;
  const o = {}; for (const k of Object.keys(v).sort()) { const x = even(v[k]); if (x === undefined || x === null || (typeof x === 'object' && !Object.keys(x).length)) continue; o[k] = x; } return o;
};
const but = (o, D) => Object.fromEntries(Object.entries(o || {}).filter(([k, v]) => JSON.stringify(even(v)) !== JSON.stringify(even(D[k]))));   // (only what differs from normal)
const evenXf = x => x ? but(x, { t: [0, 0, 0], r: [0, 0, 0], s: 1 }) : undefined;
const evenCfg = c => but(c, { size: 1, scale: 1, pitch: 0, yaw: 0, roll: 0, lift: 0, side: 0, up: 0, out: 0 });
function evenPart(s) {
  if (!s) return null; if (s.mode === 'hide') return { hide: 1 };
  if (s.mode === 'replace' && s.model) return { model: s.model, extras: s.extras, texture: s.texture, cfg: evenCfg(s.cfg), xf: evenXf(s.xf) };
  if (s.mode === 'generated') { const G = window.SSModGear; return { item: s.item || 'pants', params: Object.assign({}, G && G.defaultsFor && G.defaultsFor(s.item), s.params), texture: s.texture, xf: evenXf(s.xf) }; }
  const p = but(s.params, { len: 1, sleeve: 1, hood: false }), h = s.params && s.params.hood;
  if (h) { p.hood = Object.assign({ on: 1 }, h === true ? {} : h); delete p.hood.over; }
  return { params: p, xf: evenXf(s.xf) };
}
function evenModel(a) {
  const o = Object.assign({}, a, { xf: evenXf(a.xf), cfg: evenCfg(a.cfg), belt: but(a.belt, { height: 0, fit: 0, width: 1, dip: 0, tail: 0.15 }), bend: a.bend || undefined, follow: a.follow || undefined, wrap: a.wrap || undefined });
  delete o.name; delete o.off; delete o.lamp; delete o.over; delete o.lower; if (a.builtin !== 'belt' && a.wrap !== 'belt') delete o.belt;
  if (a.builtin === 'headlamp') { delete o.cfg; const L = Core().LAMP_DEF || {}; o.lamp = but(Object.fromEntries(Object.keys(L).map(k => [k, a.lamp && a.lamp[k] !== undefined ? a.lamp[k] : L[k]])), L); }   // (its shape and colours; the light itself is live)
  return o;
}
const IMAGE_SKY = ['source', 'image', 'rotation', 'brightness', 'saturation', 'tint', 'matchFog', 'night'];
function builtOf(r) {   // each thing the game is built with: [its name, how it's set]
  const o = {}, add = (k, name, v) => { v = JSON.stringify(even(v)); if (v !== undefined && v !== '{}' && v !== 'null') o[k] = [name, v]; };
  if (!r) return o;
  for (const [pid, s] of Object.entries(r.parts || {})) add('part:' + pid, partName(pid), evenPart(s));
  for (const a of r.accessories || []) if (a && a.model && !a.off) {
    const v = evenModel(a); let k = 'model:' + JSON.stringify(even(v)); while (o[k]) k += '+';   // (the order they're in doesn't matter)
    add(k, String(a.name || 'Model').replace(/\.(glb|gltf|obj)$/i, '').slice(0, 40), v);
  }
  if (r.filler) add('filler', 'Waist gap filler', Object.assign({ on: 1 }, but(r.filler, { width: 1 }), { xf: evenXf(r.filler.xf), color: r.filler.match === 'pants' ? undefined : r.filler.color }));
  add('skis', 'Ski shape', r.skis);
  if (r.sky && r.sky.source === 'image' && r.sky.image) { const k = Object.assign({}, Core().SKY_DEFAULT, r.sky); if (k.source === 'image') { for (const x of Object.keys(k)) if (!IMAGE_SKY.includes(x)) delete k[x]; } else delete k.image; if (k.source !== 'image' || k.image) add('sky', 'Sky', k); }
  for (const [g, id] of Object.entries(r.wear || {})) add('wear:' + g, partName(g), id || undefined);
  return o;
}
// the game just got its data: `from` = the setup a kept build was made from (your textures always load fresh)
function setRan(saved, from) {
  try {
    const all = builtOf(saved), on = !saved || !!saved.enabled; let eff = on ? all : {};
    if (from) { eff = {}; for (const [k, v] of Object.entries(from)) if (!k.startsWith('wear:')) eff[k] = v; for (const [k, v] of Object.entries(all)) if (k.startsWith('wear:')) eff[k] = v; }
    state.ran = { on, all, eff };
  } catch (e) { console.warn('[ReSauce] waiting', e); state.ran = null; }
  loadRecipe().then(tellWaiting, () => {});
}
const differ = (a, b) => [...new Set([...Object.keys(a), ...Object.keys(b)])].filter(k => (a[k] || '')[1] !== (b[k] || '')[1]).map(k => (a[k] || b[k])[0]);
function waiting() {
  const r = state.recipe, was = state.ran; if (!r || !was) return [];
  try {
    const on = !!r.enabled, all = builtOf(r), names = differ(on ? all : {}, was.eff);
    if (!on) return names.length ? ['Mods off'] : [];
    if (!was.on && names.length && !differ(all, was.all).length) return ['Mods on'];   // (only the switch changed)
    if (!state.hudLive && Object.values(r.hud || {}).includes(false)) names.push('Game screen switches (just the first time)');   // (live once a modded build has loaded)
    return [...new Set(names)];
  } catch (e) { console.warn('[ReSauce] waiting', e); return []; }
}
const tellWaiting = () => window.dispatchEvent(new Event('ssm-waiting'));

/* --- what can't work with this version of the game: window.__ssmHealth, one plain sentence each. The menu shows them,
       and they go into the bug report with the other problems (keys.js keeps those). --- */
function health(id, text) {
  const h = window.__ssmHealth = window.__ssmHealth || {}; if ((h[id] || '') === (text || '')) return;
  if (text) h[id] = text; else delete h[id]; window.dispatchEvent(new Event('ssm-health'));
}
const sick = {}; window.addEventListener('ssm-health', () => { const h = window.__ssmHealth || {}; for (const k of Object.keys(sick)) if (!h[k]) delete sick[k]; for (const [k, t] of Object.entries(h)) if (typeof t === 'string' && sick[k] !== t) { sick[k] = t; console.warn('[ReSauce] health: ' + t); } });
const CANT = 'Clothes, 3D models and the sky don\'t work with this version of Shredsauce yet. The normal game still loads.';
const canAgain = () => { if ((window.__ssmHealth || {}).models === CANT) health('models', ''); };   // (core.js says and takes back its own findings there)
const noRoom = e => /alloc|out of memory/i.test((e && e.message) || '');   // (the computer's trouble, not the game's)
const gamePage = () => /^\/(beta|level|room)(\/|$)/i.test(location.pathname);
// put your mods in the game's data. If that fails, the data is downloaded once more (a bad copy in Chrome's cache)
async function buildGame(url, recipe, log) {
  for (let again = false; ; again = true) {
    const orig = await fetchOriginalBytes(url, again);
    try { const res = await Core().applyRecipe(orig, recipe, getFileAny, log); canAgain(); return res; }
    catch (e) {
      if (!Core() || (e && e.ssmStop) || noRoom(e)) throw e;
      const seen = '' + VERSION + '|' + url; let known = false; try { known = sessionStorage.getItem('ssm-unreadable') === seen; } catch (x) { /* ignore */ }
      if (!again && !known) { console.warn('[ReSauce] building failed, downloading the game data again', e); continue; }
      // sure it's the game and not something in your setup? Then an empty setup can't be built either
      const found = (window.__ssmHealth || {}).models, game = await Core().applyRecipe(orig, newRecipe(), getFileAny, () => {}).then(() => false, x => !noRoom(x));
      if (game && gamePage()) { health('models', CANT); try { sessionStorage.setItem('ssm-unreadable', seen); } catch (x) { /* ignore */ } }
      else if (!game && found) health('models', found);   // (what core.js found out about your setup, not about the empty one)
      throw e;
    }
  }
}
async function serveData(url, input, init) {
  let abs, recipe = null, saved = null;
  try {
    abs = new URL(url, location.href).href; state.dataUrl = abs;
    recipe = saved = await within(db.get('recipe').catch(() => null), 8000);
    if (!hasMods(recipe)) recipe = null;
  } catch (e) { console.error('[ReSauce]', e); recipe = null; }
  if (!recipe) { setRan(saved); return origFetch(input, init); }
  try {
    toast('Applying ReSauce…', 'info', 0);
    const key = buildKey(recipe, abs), cached = await db.get('built').catch(() => null);
    let bytes;
    state.hudLive = true;   // every build has the handles for the live game-screen switches
    if (cached && cached.key === key && cached.from && cached.bytes && cached.bytes.byteLength) { bytes = cached.bytes; state.plans = cached.plans || {}; setRan(saved, cached.from); if (cached.health) health('models', cached.health); }   // (made the last time you applied: anything you changed since isn't in it)
    else {
      const res = await buildGame(abs, recipe, m => toast(m, 'info', 0));
      console.log('[ReSauce]\n' + res.report.join('\n'));
      bytes = res.bytes; state.plans = res.plans || {};
      setRan(saved); db.put('built', { key, bytes, plans: state.plans, from: builtOf(recipe), health: (window.__ssmHealth || {}).models }).catch(e => console.warn('[ReSauce] cache', e));
    }
    toast('ReSauce applied', 'ok', 3500);
    return new Response(bytes, { status: 200, headers: { 'Content-Type': 'application/octet-stream', 'Content-Length': String(bytes.byteLength) } });
  } catch (e) {
    console.error('[ReSauce]', e);
    setRan(saved);   // (they were tried: pressing Apply again wouldn't change anything)
    if ((window.__ssmHealth || {}).models === CANT) toast(CANT, 'err', 9000);
    else toast('Mods failed: ' + (e.message === 'Failed to fetch' ? 'the connection dropped, refresh the page to try again' : e.message) + ' — loading the normal game', 'err', 9000);
    return origFetch(input, init);
  }
}
/* --- gear textures (signed-in outfits and preset outfits): the game downloads a texture per part and puts it on that part.
       For modded parts we merge it into the mod's texture layout so custom models/accessories keep their look. --- */
const GEAR_INFO_RE = /\/gearPacks\/getGearPackInfo\.php/i, GEAR_IMG_RE = /^https?:\/\/images\.shredsauce\.com\/gear\/([A-Za-z0-9_-]+)\.png/i;
state.packPending = new Set(); state.gearOf = new Map(); state.packOf = new Map(); state.packGears = new Map(); state.gearDone = new Map(); state.packParse = Promise.resolve();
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
      const b = atob(m[0]), u = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i);
      n += await learnFromText(await new Response(new Blob([u]).stream().pipeThrough(new DecompressionStream('gzip'))).text(), depth + 1);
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
  // (one listener of our own per connection; the game's and other extensions' listeners are passed on untouched, so they can still be removed)
  const P = WS.prototype, desc = Object.getOwnPropertyDescriptor(P, 'onmessage'), add = P.addEventListener, heard = new WeakSet();
  const listen = ws => { try { if (heard.has(ws)) return; heard.add(ws); add.call(ws, 'message', ev => scan(ev.data)); } catch (e) { /* not a connection */ } };
  P.addEventListener = function (type) { if (type === 'message') listen(this); return add.apply(this, arguments); };
  if (desc && desc.set) Object.defineProperty(P, 'onmessage', { configurable: true, enumerable: desc.enumerable, get: desc.get, set(fn) { listen(this); desc.set.call(this, fn); } });
  WS.__ssm = true;
})();
async function decodePackInfo(text) {
  let t = text.trim();
  if (/^H4sI/.test(t)) {
    const b = atob(t), u = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i);
    t = await new Response(new Blob([u]).stream().pipeThrough(new DecompressionStream('gzip'))).text();
  }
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
// the game's saved files, to read. Never made by us (an empty one would be in the game's way), and let go when the game needs it
const openGameFiles = () => new Promise((res, rej) => { const r = indexedDB.open('/idbfs'); r.onupgradeneeded = () => r.transaction.abort(); r.onerror = () => rej(r.error); r.onsuccess = () => { const d = r.result; d.onversionchange = () => d.close(); res(d); }; });
/* Signed out, the game dresses your rider from the gear saved in its own settings (not your account): read that, so
   the editor shows the same gear. Settings files are per page; the newest one with a gear setup is the one in use. */
async function localGear() {
  try {
    const idb = await openGameFiles();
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
  if (lg && !state.session) {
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
  const worn = gear && await isMine(id).catch(() => false) ? await wornPng(gear).catch(() => null) : undefined;   // a wardrobe design you chose for this piece
  if (!plan) {
    if (worn !== undefined) shows(gear, worn && worn.id);
    const p = origFetch(input, init); p.then(r => r.ok && r.clone().blob()).then(b => b && rememberGear(id, b)).catch(() => {});
    return worn ? new Response(worn.png, { status: 200, headers: { 'Content-Type': 'image/png', 'Content-Length': String(worn.png.byteLength) } }) : p;
  }
  if (!state.gearDone.has(id)) state.gearDone.set(id, (async () => {
    if (worn !== undefined) shows(gear, worn && worn.id);
    const gearBlob = await origFetch(input, init).then(r => { if (!r.ok) throw new Error('HTTP ' + r.status); return r.blob(); });
    rememberGear(id, gearBlob);
    if (plan.kind === 'replace') return plan.png;            // custom model replaces the part: keep its own texture
    const [atlas, gearImg] = await Promise.all([createImageBitmap(new Blob([plan.png], { type: 'image/png' })), createImageBitmap(worn ? new Blob([worn.png], { type: 'image/png' }) : gearBlob)]);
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
async function freshWardrobe() { const w = await db.get('wardrobe').catch(() => null); if (Array.isArray(w)) state.wardrobe = w; return state.wardrobe || (state.wardrobe = []); }
// change the saved list itself (another tab may have added designs since this one read it)
async function changeWardrobe(fn) {
  let w; await db.update('wardrobe', cur => { w = Array.isArray(cur) ? cur : []; fn(w); return w; }); state.wardrobe = w;
  if (recipeTabs) recipeTabs.postMessage('wardrobe'); window.dispatchEvent(new CustomEvent('ssm-wardrobe'));
}
const GEAR_NAME_RE = /^[a-z][a-z0-9_]{1,23}$/;
async function addDesign({ gear, name, png, from = 'upload', wear = false }) {
  if (!GEAR_NAME_RE.test(gear || '')) throw new Error('Unknown piece of gear: ' + gear);
  const bytes = png instanceof ArrayBuffer ? png : png.buffer ? png.slice().buffer : await png.arrayBuffer();
  const u = new Uint8Array(bytes); if (u[0] !== 0x89 || u[1] !== 0x50 || u[2] !== 0x4e || u[3] !== 0x47) throw new Error('Designs must be PNG images');
  await loadRecipe();
  const base = String(name || gear).replace(/[\u0000-\u001f]/g, '').trim().slice(0, 40) || gear;
  const file = await storeFile(new File([bytes], base + '.png', { type: 'image/png' }));
  const d = { id: file, gear, name: base, file, from, time: Date.now() };
  await changeWardrobe(w => { let n = 2; while (w.some(x => x.gear === gear && x.name === d.name)) d.name = base + ' ' + n++; w.push(d); });
  if (wear) { state.recipe.wear = state.recipe.wear || {}; state.recipe.wear[gear] = d.id; state.recipe.enabled = true; }
  await saveRecipe(); return d;
}
async function removeDesign(id) {
  await loadRecipe(); let d = null;
  await changeWardrobe(w => { const i = w.findIndex(x => x.id === id); if (i >= 0) [d] = w.splice(i, 1); }); if (!d) return;
  if (state.recipe.wear && state.recipe.wear[d.gear] === id) delete state.recipe.wear[d.gear];
  delete state.recipe.files[d.file]; const kept = await db.get('beforeImport').catch(() => null);
  if (!(kept && kept.recipe && usedFileIds(kept.recipe).has(d.file))) await db.del('file:' + d.file).catch(() => {});   // (undoing an import would need it)
  await saveRecipe(); window.dispatchEvent(new CustomEvent('ssm-wardrobe'));
}
async function wearDesign(gear, id) {   // id null = the game's own texture again
  await loadRecipe(); state.recipe.wear = state.recipe.wear || {};
  if (id) { state.recipe.wear[gear] = id; state.recipe.enabled = true; } else delete state.recipe.wear[gear];
  await saveRecipe(); window.dispatchEvent(new CustomEvent('ssm-wardrobe'));
}
async function wornPng(gear) {
  const r = await db.get('recipe').catch(() => null), id = r && r.enabled && r.wear && r.wear[gear];
  if (!id) return null;
  const f = await db.get('file:' + id).catch(() => null); return f && f.data ? { id, png: new Uint8Array(f.data) } : null;
}
// the game just downloaded your texture for this piece again, so it shows this pick now
function shows(gear, id) {
  if (!state.ran) return; const k = 'wear:' + gear, now = id ? [partName(gear), JSON.stringify(id)] : undefined, was = state.ran.eff[k];
  if ((was || '')[1] === (now || '')[1]) return; if (now) state.ran.eff[k] = now; else delete state.ran.eff[k]; tellWaiting();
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
  b.innerHTML = '<b>ReSauce update available</b> (<span></span>)<div style="margin:6px 0 8px;color:#b9bec7">Double-click <b>Update ReSauce.bat</b> in your ReSauce folder, then reload this page. Or download it from GitHub.</div><a target="_blank" rel="noopener" style="color:#8fb0ff;margin-right:12px">Open GitHub <i data-i="external-link" data-s="13"></i></a><a href="#" style="color:#b9bec7">Not now</a>';
  if (window.ssmIcon) window.ssmIcon.fill(b); b.querySelector('span').textContent = 'v' + r.current + ' → v' + r.latest;
  const [gh, no] = b.querySelectorAll('a'); gh.href = 'https://github.com/' + r.repo;
  no.onclick = ev => { ev.preventDefault(); try { localStorage.setItem('resauce-update-seen', r.latest); } catch (x) { /* ignore */ } b.remove(); };
  (document.body || document.documentElement).appendChild(b);
});
/* --- game screen switches, live: the build gives the speed display, the gear and the chat a filled mask image, named SSM_HUD_<item>_<n>
       (see core.js hudMasks); here we empty or fill it through Unity's SendMessage. Scenes reload their UI, so while anything is hidden
       it's applied again every few seconds. --- */
const HUD_KEYS = { speed: 2, settings: 2, chat: 4 };   // (chat 3 and 4: the unread badges' own holders, core.js HUD_SPLIT)
// live: the speed display (mask), the chat window (its own fade). The gear and chat button change on reload (core.js HUD_SCALE)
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
  if (!(window.SSModKeys ? SSModKeys.is(e, 'hud') : e.altKey && e.code === 'KeyH') || e.repeat) return;
  if (window.SSModKeys && SSModKeys.typing(e)) return;
  e.preventDefault(); e.stopImmediatePropagation(); await loadRecipe(); const r = state.recipe;
  const keys = ['speed', 'settings', 'chat'], anyShown = keys.some(k => !(r.hud && r.hud[k] === false));
  r.hud = Object.assign({}, r.hud); for (const k of keys) { if (anyShown) r.hud[k] = false; else delete r.hud[k]; }
  r.enabled = true; await saveRecipe(); applyHud(r, true); window.dispatchEvent(new CustomEvent('ssm-hud-changed'));
  toast(!state.hudLive ? 'Saved. Reload the game once to switch the game screen live.' : anyShown ? 'Game screen hidden (' + (window.SSModKeys ? SSModKeys.label('hud') : 'Alt+H') + ' to show)' : 'Game screen shown', 'info', 2500);
}, true);

window.fetch = function (input, init) {
  try {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input && input.url;
    if (url && DATA_RE.test(url)) return serveData(url, input, init);
    if (url && GEAR_INFO_RE.test(url)) {
      const p = origFetch(input, init);
      // several riders' outfits can load at once (multiplayer): keep every pending one, not just the last
      const parse = p.then(r => r.clone().text()).then(decodePackInfo).catch(e => console.warn('[ReSauce] gear pack', e));
      state.packPending.add(parse); parse.finally(() => state.packPending.delete(parse));
      state.packParse = parse;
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
.fab{position:fixed;left:16px;bottom:16px;z-index:2147483000;background:#111;color:#fff;border:1px solid #444;border-radius:999px;padding:10px 16px;font-size:14px;font-weight:600;line-height:normal;margin:0;cursor:pointer;box-shadow:0 4px 18px rgba(0,0,0,.4)}
.fab:hover{background:#222}
.fab:focus-visible{outline:3px solid #9db6ff;outline-offset:2px}
.hidden{display:none!important}
.toast{position:fixed;left:50%;transform:translateX(-50%);bottom:22px;z-index:2147483005;background:#1d2433;color:#fff;border:1px solid #3d6bff;padding:10px 16px;border-radius:10px;font-size:13px;box-shadow:0 6px 24px rgba(0,0,0,.4)}
.toast.ok{border-color:#3fbf6f}.toast.err{border-color:#ff5d5d}
`;
let root;
function toast(msg, kind = 'info', ms = 3000) {
  if (!root) { console.log('[ReSauce]', msg); return; }
  let t = root.querySelector('.toast'); if (!t) { t = document.createElement('div'); root.appendChild(t); }
  t.className = 'toast ' + kind; t.textContent = msg; clearTimeout(t._h);
  if (ms) t._h = setTimeout(() => t.remove(), ms);
}
function buildUI() {
  const host = document.createElement('div'); host.id = 'resauce';
  document.documentElement.appendChild(host);
  root = host.attachShadow({ mode: 'open' });
  root.innerHTML = `<style>${CSS}</style><button type="button" class="fab" id="fab">ReSauce</button>`;
  root.querySelector('#fab').onclick = e => { e.currentTarget.blur(); if (window.SSModUI.openEditor) window.SSModUI.openEditor(); else toast('Still loading — try again in a second.'); };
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
}

/* ------------------------------------------------------------------ actions (used by the menu) */
function findDataUrl() {
  if (state.dataUrl) return state.dataUrl;
  try { if (window.config && window.config.dataUrl) return new URL(window.config.dataUrl, location.href).href; } catch (e) { /* ignore */ }
  const e = performance.getEntriesByType('resource').map(r => r.name).find(n => DATA_RE.test(n));
  return e || null;
}
let analysing = null;   // (asked for several times at once: read once)
function ensureAnalysis() {
  if (state.A) return Promise.resolve(state.A);
  return analysing || (analysing = (async () => {
    let url = findDataUrl(); for (let i = 0; !url && i < 40; i++) { await new Promise(r => setTimeout(r, 500)); url = findDataUrl(); }   // (opened before the game got going: give it 20 seconds)
    if (!url) throw new Error('Could not find the game data yet. Open shredsauce.com/beta and try again.');
    try { state.A = Core().analyze(await fetchOriginalBytes(url)); canAgain(); }
    catch (e) { console.warn('[ReSauce] reading the rider failed, downloading the game data again', e); const u8 = await fetchOriginalBytes(url, true); try { state.A = Core().analyze(u8); canAgain(); } catch (x) { if (Core() && !noRoom(x) && gamePage()) health('models', CANT); throw x; } }   // (a bad copy in Chrome's cache)
    return state.A;
  })().finally(() => { analysing = null; }));
}
function bodyPart(A) {
  const rp = Core().riderParts(A);
  return rp.find(p => p.id === 'body_head') || rp.slice().sort((a, b) => b.boneNames.length - a.boneNames.length)[0];
}
async function getModel(main, extras = []) {
  const key = main + '|' + extras.join(',');
  if (state.models.has(key)) return state.models.get(key);
  const f = await db.get('file:' + main); if (!f) throw new Error('Model file missing — please add it again');
  const ex = new Map(); for (const id of extras) { const e = await db.get('file:' + id); if (e) ex.set(e.name.toLowerCase(), e); }
  const m = await Core().loadModel(f.name, f.data, ex); state.models.set(key, m); return m;
}
// store a model and make sure it can be read; one that can't doesn't stay behind in the browser's storage
async function storeChecked(files) {
  const s = await storeModelFiles(files);
  try { await getModel(s.model, s.extras); } catch (e) { for (const id of [s.model, ...s.extras]) { delete state.recipe.files[id]; await db.del('file:' + id).catch(() => {}); } throw e; }
  return s;
}
// Replace the whole rider with one model (other parts hidden). Returns the changed part id.
async function setFullCharacter(files) {
  const A = await ensureAnalysis(); await loadRecipe();
  const s = await storeChecked(files);
  const body = bodyPart(A);
  state.recipe.parts = {};
  state.recipe.parts[body.id] = { mode: 'replace', model: s.model, extras: s.extras, cfg: {} };
  for (const p of Core().riderParts(A)) if (p.id !== body.id) state.recipe.parts[p.id] = { mode: 'hide' };
  state.recipe.enabled = true; await saveRecipe(); return body.id;
}
async function setPartModel(pid, files) {
  await ensureAnalysis(); await loadRecipe();
  const s = await storeChecked(files);
  state.recipe.parts[pid] = { mode: 'replace', model: s.model, extras: s.extras, cfg: {} };
  state.recipe.enabled = true; await saveRecipe(); return s.name;
}
async function addAccessory(files, bone = 'back') {
  await ensureAnalysis(); await loadRecipe();
  const s = await storeChecked(files);
  state.recipe.accessories.push({ model: s.model, extras: s.extras, name: s.name, bone, cfg: { size: 1 } });
  state.recipe.enabled = true; await saveRecipe();
  return state.recipe.accessories.length - 1;
}
async function applyAndReload(log = m => toast(m, 'info', 0)) {
  await loadRecipe(); state.recipe.rev = (state.recipe.rev || 0) + 1; await saveRecipe(); await db.del('built').catch(() => {}); let off = [];
  const r = structuredClone(state.recipe);   // (as it is now: another tab can change ours while this builds)
  if (hasMods(r)) {
    const url = findDataUrl(); if (url) {
      log('Building modded game data…');
      const res = await buildGame(url, r, m => log(m)); off = res.problems || [];
      await db.put('built', { key: buildKey(r, url), bytes: res.bytes, plans: res.plans || {}, from: builtOf(r), health: (window.__ssmHealth || {}).models }).catch(e => console.warn('[ReSauce] cache', e));   // (no room to keep it: the game builds it again as it loads)
      console.log('[ReSauce]\n' + res.report.join('\n'));
    }
  }
  log(off.length ? 'Saved, but left off: ' + off.join(', ') + '. Reloading…' : 'Done! Reloading — press Play to see your rider.');
  setTimeout(() => location.reload(), off.length ? 4000 : 700);
}
async function setEnabled(on) { await loadRecipe(); state.recipe.enabled = !!on; await saveRecipe(); }
async function removeAll() { await loadRecipe(); state.recipe = newRecipe(); await saveRecipe(); await db.del('built'); state.models.clear(); }
function download(bytes, name, type = 'application/octet-stream') {
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([bytes], { type })); a.download = name;
  document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 2000);
}
async function downloadTemplate() {
  const A = await ensureAnalysis();
  const glb = await Core().buildTemplate(A, Core().riderParts(A).map(p => p.id));
  download(glb, 'shredsauce_rider_template.glb', 'model/gltf-binary');
}
const b64 = buf => { let s = ''; const u = new Uint8Array(buf); for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000)); return btoa(s); };
const unb64 = s => { const b = atob(s), u = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); return u.buffer; };
function usedFileIds(r) {
  const ids = new Set();
  for (const s of Object.values(r.parts || {})) { if (!s) continue; if (s.model) ids.add(s.model); if (s.texture) ids.add(s.texture); (s.extras || []).forEach(i => ids.add(i)); }
  for (const a of r.accessories || []) { if (!a) continue; if (a.model) ids.add(a.model); if (a.texture) ids.add(a.texture); (a.extras || []).forEach(i => ids.add(i)); }
  for (const id of Object.values(r.wear || {})) if (id) ids.add(id);   // the wardrobe designs you wear
  if (r.sky && r.sky.image) ids.add(r.sky.image);
  return ids;
}
async function exportPack() {
  await loadRecipe(); const files = {}, recipe = Object.assign({}, state.recipe, { files: {} }), designs = {}, w = await freshWardrobe();
  for (const id of usedFileIds(recipe)) { const f = await db.get('file:' + id); if (f) { files[id] = { name: f.name, type: f.type, data: b64(f.data) }; recipe.files[id] = { name: f.name }; } }   // (only the files in the pack: not the names of everything you ever added)
  for (const id of Object.values(recipe.wear || {})) { const d = w.find(x => x.id === id); if (d) designs[id] = { name: d.name }; }
  download(JSON.stringify({ format: 'resauce', version: 1, recipe, designs, files }), 'resauce-mods.json', 'application/json');
}
const plain = o => !!o && typeof o === 'object' && !Array.isArray(o);
// text from someone else's file: without the characters that could turn into page code in the menu
const cleanPack = v => typeof v === 'string' ? v.replace(/[<>"`]/g, '') : Array.isArray(v) ? v.map(cleanPack) : plain(v) ? Object.fromEntries(Object.entries(v).filter(([k]) => k !== '__proto__' && !/[<>"`]/.test(k)).map(([k, x]) => [k, cleanPack(x)])) : v;
async function importPack(file) {
  // everything is read and checked first: a bad file changes nothing
  const bad = () => new Error('That file is damaged, so nothing was changed. Ask for a new one.');
  let pack; try { pack = JSON.parse(await file.text()); } catch (e) { throw new Error('That file can\'t be read. Pick one made with "Export my mods".'); }
  if (!plain(pack) || (pack.format !== 'shredsauce-rider-mod' && pack.format !== 'resauce')) throw new Error('That isn\'t a ReSauce mod file.');
  const r = cleanPack(pack.recipe), files = new Map();
  if (!plain(r) || (r.accessories && !Array.isArray(r.accessories)) || (pack.files && !plain(pack.files))) throw bad();
  for (const k of ['parts', 'files', 'wear', 'sky', 'editor', 'hud', 'physics', 'weather', 'skis', 'filler']) if (r[k] !== undefined && r[k] !== null && !plain(r[k])) throw bad();
  for (const [id, f] of Object.entries(pack.files || {})) {
    if (!/^[\w-]{1,64}$/.test(id) || !plain(f) || typeof f.data !== 'string') throw bad();
    try { files.set(id, { name: cleanPack(String(f.name || id)), type: typeof f.type === 'string' ? f.type : '', data: unb64(f.data) }); } catch (e) { throw bad(); }
  }
  r.accessories = (r.accessories || []).filter(plain); for (const k of Object.keys(r.parts || {})) if (!plain(r.parts[k])) delete r.parts[k];
  delete r.physics; if (r.sky && r.sky.source !== 'image') delete r.sky; r.accessories = r.accessories.filter(a => !a.builtin); for (const k of Object.keys(r.parts || {})) if (r.parts[k].mode === 'generated') delete r.parts[k];
  r.files = Object.fromEntries([...files].map(([id, f]) => [id, { name: f.name }]));
  // the designs they wear go in your wardrobe too (older exports named them but left them out: those are skipped)
  const mine = await freshWardrobe(), add = [];
  for (const [gear, id] of Object.entries(r.wear || {})) {
    const f = files.get(id), d = mine.find(x => x.id === id);
    if (!GEAR_NAME_RE.test(gear) || (!f && !d)) { delete r.wear[gear]; continue; }
    if (!d) add.push({ id, gear, name: cleanPack(String(((pack.designs || {})[id] || {}).name || f.name.replace(/\.png$/i, ''))).slice(0, 40), file: id, from: 'import', time: Date.now() });
  }
  await loadRecipe();
  // what you have now is kept (one copy, until the next import), so the import can be undone
  const now = structuredClone(state.recipe); await db.put('beforeImport', { time: Date.now(), recipe: now, designs: mine.filter(d => Object.values(now.wear || {}).includes(d.id)) });
  await filesLock('shared', async () => {   // (nothing is cleared away in between)
  for (const [id, f] of files) { held.add(id); if (!await db.get('file:' + id)) await db.put('file:' + id, f); }   // (never over a file of yours)
  if (add.length) await changeWardrobe(w => { for (const d of add) if (!w.some(x => x.id === d.id)) w.push(d); });
  state.recipe = Object.assign(newRecipe(), r, { enabled: true }); state.models.clear(); await loadRecipe(); await saveRecipe();
  });
}
async function importBackup() { const b = await db.get('beforeImport').catch(() => null); return b && b.recipe ? { time: b.time } : null; }
// back to the setup from before the last import. Anything whose file is gone is left out, so the rest still works
async function undoImport() {
  const b = await db.get('beforeImport'); if (!b || !b.recipe) return false;
  await loadRecipe(); const r = Object.assign(newRecipe(), b.recipe), has = async id => !id || String(id).startsWith('builtin:') || !!await db.get('file:' + id);
  const fits = async x => { if (!x || !await has(x.model)) return false; if (!await has(x.texture)) delete x.texture; if (x.extras) { const ex = []; for (const id of x.extras) if (await has(id)) ex.push(id); x.extras = ex; } return true; };
  const acc = []; for (const a of r.accessories || []) if (await fits(a)) acc.push(a); r.accessories = acc;
  for (const k of Object.keys(r.parts || {})) if (!await fits(r.parts[k])) delete r.parts[k];
  for (const [g, id] of Object.entries(r.wear || {})) if (!await has(id)) delete r.wear[g];
  if (r.sky && r.sky.image && !await has(r.sky.image)) { delete r.sky.image; if (r.sky.source === 'image') r.sky.source = 'game'; }
  const worn = Object.values(r.wear || {}), back = (b.designs || []).filter(d => d && worn.includes(d.id));
  if (back.length) await changeWardrobe(w => { for (const d of back) if (!w.some(x => x.id === d.id)) w.push(d); });
  state.recipe = r; state.models.clear(); await loadRecipe(); await saveRecipe(); await db.del('beforeImport').catch(() => {}); return true;
}

/* --- free up space: stored files that nothing uses any more ---
   Kept: anything named in your setup, outfits, wardrobe, the import backup, a replay's look or anything else that's
   saved, and whatever an open tab has had in its setup since it opened, so Undo keeps working (`later`: how many of
   those can go after a refresh). */
const held = new Set();   // (files this tab has had in its setup, or just stored)
function hold(r) { try { for (const id of usedFileIds(r)) held.add(id); } catch (e) { /* a setup we can't read */ } }
const filesLock = (mode, fn) => navigator.locks ? navigator.locks.request('resauce-files', { mode }, fn) : fn();
const heldElsewhere = () => new Promise(res => {
  const all = new Set(); let ch; try { ch = new BroadcastChannel('resauce-recipe'); } catch (e) { return res(all); }
  const me = Math.random().toString(36).slice(2); ch.onmessage = e => { if (plain(e.data) && e.data.to === me && Array.isArray(e.data.held)) for (const id of e.data.held) all.add(id); };
  ch.postMessage({ ask: me }); setTimeout(() => { ch.close(); res(all); }, 400);
});
async function spareFiles(clear = false) {
  await loadRecipe(); await saveChain.catch(() => {}); const theirs = await heldElsewhere(), out = { count: 0, bytes: 0, later: 0 };
  await filesLock('exclusive', () => db.run(clear ? 'readwrite' : 'readonly', s => {   // (looked at and cleared in one go: nothing can start using a file in between)
    const named = new Set(), texts = []; hold(state.recipe);
    const look = v => {
      if (typeof v === 'string') { named.add(v); if (v.length > 64) texts.push(v); return; }
      if (!v || typeof v !== 'object' || v instanceof ArrayBuffer || ArrayBuffer.isView(v) || v instanceof Blob) return;
      if (Array.isArray(v)) { v.forEach(look); return; }
      for (const [k, x] of Object.entries(v)) if (k !== 'files') { named.add(k); look(x); }   // (`files` is only a list of names, with everything you ever added)
    };
    const drop = (k, size) => { out.count++; out.bytes += size; if (clear) s.delete(k); };
    s.getAllKeys().onsuccess = e => {
      const keys = e.target.result.map(String), files = keys.filter(k => k.startsWith('file:')), rest = keys.filter(k => !k.startsWith('file:') && k !== 'built' && k !== 'gearmap'); let left = rest.length, setup = null;
      const go = () => {
        const later = id => held.has(id) || theirs.has(id) || Math.abs(Date.now() - parseInt(id.slice(0, 8), 36)) < 12e4;   // (or stored a moment ago)
        for (const k of files) { const id = k.slice(5); if (named.has(id) || texts.some(t => t.includes(id))) continue; if (later(id)) { out.later++; continue; }
          s.get(k).onsuccess = q => { const f = q.target.result; drop(k, (f && f.data && f.data.byteLength) || 0); }; }
        // a built copy of the game that the next visit wouldn't use (whichever page it was for)
        if (keys.includes('built')) s.get('built').onsuccess = q => { const b = q.target.result, [a, z] = setup ? buildKey(setup, '\n').split('\n') : []; if (!b || !(hasMods(setup) && b.from && String(b.key).startsWith(a) && String(b.key).endsWith(z))) drop('built', (b && b.bytes && b.bytes.byteLength) || 0); };
      };
      if (!left) return go();
      for (const k of rest) s.get(k).onsuccess = q => { const v = q.target.result; if (k === 'recipe') setup = v; look(v); if (!--left) go(); };
    };
  })); return out;
}

/* ------------------------------------------------------------------ boot */
const boot = () => { if (!document.body) return setTimeout(boot, 50); buildUI(); };
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
window.SSModUI = { state, db, toast,
  api: { version: VERSION, loadRecipe, saveRecipe, ensureAnalysis, applyAndReload, recipe: () => state.recipe, getFile: getFileAny,
    storeFile, storeModelFiles, gatherFiles, setFullCharacter, setPartModel, addAccessory, setEnabled, removeAll, downloadTemplate, exportPack, importPack, undoImport, importBackup, waiting, health: () => Object.values(window.__ssmHealth || {}).filter(t => typeof t === 'string'), spareFiles: () => spareFiles(), clearSpare: () => spareFiles(true), getLook, dataBytes: async () => fetchOriginalBytes(findDataUrl()), applyHud: (r, f) => applyHud(r, f), hudLive: () => !!state.hudLive, getWardrobe, addDesign, removeDesign, wearDesign, toast } };
})();
