/* ReSauce: hotkeys. Every hotkey lives here so it can be changed in Settings → Keybinds, plus the extra
   actions (screenshot, weather cycling, open the menu) and the game's own cheats on keys.
   Saved in this browser (localStorage 'resauce-keys').
   Loads before the other scripts. */
(() => {
  'use strict';
  if (window.__ssRiderMods) return;   // (ReSauce Pro is on too: main.js says so)
  if (window.SSModKeys) return;
  /* What a game update has broken, in plain words: window.__ssmHealth.<id> = one sentence, and the event 'ssm-health' when it
     changes (the menu shows it on the card, the bug report includes it). ssmHealth(id, 'sentence'): sure it can't work;
     ssmHealth(id, null): it works. What has worked once with this build of the game is never called broken by a later map. */
  const HEALTH = window.__ssmHealth = window.__ssmHealth || {}, WORKED = 'ssm-worked', did = new Set();
  const gameBuild = () => { try { const e = performance.getEntriesByType('resource').find(x => /\.wasm/i.test(x.name)); return e && e.decodedBodySize > 0 ? e.name.split('?')[0].split('/').pop() + ':' + e.decodedBodySize : ''; } catch (e) { return ''; } };
  const workedOn = () => { try { const w = JSON.parse(localStorage.getItem(WORKED) || '{}'); return w.b && w.b === gameBuild() && Array.isArray(w.ids) ? w.ids : []; } catch (e) { return []; } };
  window.ssmHealth = (id, text) => {
    if (!text && !did.has(id)) { did.add(id); try { const b = gameBuild(), ids = workedOn(); if (b && !ids.includes(id)) localStorage.setItem(WORKED, JSON.stringify({ b, ids: [...ids, id] })); } catch (e) { /* ignore */ } }
    if (text && (did.has(id) || workedOn().includes(id))) return;
    if ((HEALTH[id] || null) === (text || null)) return;
    if (text) HEALTH[id] = text; else delete HEALTH[id];
    window.dispatchEvent(new Event('ssm-health'));
  };
  // Typing in a ReSauce text box (names, numbers): nothing else gets the key, the game included. The game swallows keys on
  // the whole page (so they can't type into the box), and this runs before it does: these scripts load before the game,
  // so this listener is the first in line.
  const TEXT = /^(text|search|number|email|url|tel|password)?$/i;
  const ourTextBox = e => {
    const path = e.composedPath ? e.composedPath() : [], t = path[0];
    if (!t || !(t.tagName === 'TEXTAREA' || (t.tagName === 'INPUT' && TEXT.test(t.type || '')) || t.isContentEditable)) return false;
    if (t.type === 'number' && (e.ctrlKey || e.metaKey) && /^[zy]$/i.test(e.key)) return false;   // (undo belongs to the menu there)
    return path.some(n => n && n.id === 'resauce');
  };
  const gameHas = new Set();   // keys pressed outside our boxes and still down
  for (const type of ['keydown', 'keypress', 'keyup']) window.addEventListener(type, e => {
    if (!ourTextBox(e)) { if (type === 'keydown') gameHas.add(e.code); else if (type === 'keyup') setTimeout(() => gameHas.delete(e.code), 0); return; }
    if (type === 'keyup' && gameHas.delete(e.code)) return;   // held since before you clicked the box: the game has to hear it's let go, or it stays pressed
    e.stopImmediatePropagation();
  }, true);
  window.addEventListener('blur', () => gameHas.clear());
  const STORE = 'resauce-keys';
  const k = (code, mods = {}) => Object.assign({ code }, mods);
  // id: [group, label, default combo or null, hint]. Group ride: any time on a map
  const ACTIONS = {
    menu: ['ride', 'Open ReSauce', k('KeyM', { alt: true }), ''],
    hud: ['ride', 'Hide / show speed, settings and chat', k('KeyH', { alt: true }), ''],
    weather: ['ride', 'Weather on / off', k('KeyW', { alt: true }), ''],
    weatherNext: ['ride', 'Next weather preset', null, 'Off → flurries → snowing → storm → whiteout'],
    screenshot: ['ride', 'Screenshot (no game UI)', k('KeyP', { alt: true }), 'Saves a PNG to your Downloads'],
  };
  const available = () => true;
  const GROUPS = { ride: 'On a map' };
  // the game's own cheats that can be switched on and off again (the ones that stay until a reload aren't offered)
  const CHEATS = [
    ['Low gravity', 'OnLowGravity'], ['Super spin', 'OnSuperSpin'], ['Don\'t crash', 'OnDontCrash'], ['Start boosted', 'OnStartBoosted', 'Takes effect the next time you start or restart'],
    ['Only rails', 'OnOnlyRails'], ['Stay put', 'OnStayPut', 'Cement feet: the rider doesn\'t slide'],
    ['Auto dance', 'OnAutoDance'], ['Invisible rider', 'OnInvisibleCharacter'], ['Hide usernames', 'OnNoUsernames'], ['Hide all UI', 'OnNoUI'],
    ['Slow-mo camera', 'OnMegaMoCam', 'Shows a message the first time; the game\'s own 1–4 keys pick the speed'], ['GoPro camera', 'OnToggleGoProMode'], ['Camera steeze', 'OnCameraSteeze'],
    ['Fog', 'OnToggleFog'], ['Mute game sounds', 'OnNoSounds'],
  ].map(([label, m, note = '']) => ({ label, m, note }));

  let user = {}, cheats = [], opts = {};
  try { const s = JSON.parse(localStorage.getItem(STORE) || '{}'); user = s.keys || {}; cheats = (Array.isArray(s.cheats) ? s.cheats : []).filter(b => b && CHEATS.some(c => c.m === b.m)); opts = s.opts || {}; } catch (e) { /* defaults */ }
  const save = () => { try { localStorage.setItem(STORE, JSON.stringify({ keys: user, cheats, opts })); } catch (e) { /* ignore */ } window.dispatchEvent(new CustomEvent('ssm-keys')); };
  const combo = id => (id in user ? user[id] : ACTIONS[id] && ACTIONS[id][2]) || null;
  const MOD_CODES = /^(Shift|Control|Alt|Meta)(Left|Right)$/;
  // a pressed key matches a binding: same key and the same Alt/Ctrl/Meta (Shift too, unless loose)
  function is(e, id, loose = false) {
    const c = typeof id === 'string' ? combo(id) : id; if (!c || !e || e.code !== c.code) return false;
    if (id !== 'menu' && e.key && e.key.length === 1 && !e.altKey && !e.ctrlKey && !e.metaKey && !inLevel()) return false;   // (a plain letter off the map: you're typing in the game's own boxes)
    if (!!e.altKey !== !!c.alt || !!e.ctrlKey !== !!c.ctrl || !!e.metaKey !== !!c.meta) return false;
    return loose || MOD_CODES.test(c.code) || !!e.shiftKey === !!c.shift;
  }
  // held keys (free camera): the key itself; Shift binds either Shift
  function holds(code, id) { const c = combo(id); if (!c) return false; if (/^Shift(Left|Right)$/.test(c.code)) return /^Shift/.test(code); if (/^Control/.test(c.code)) return /^Control/.test(code); if (/^Alt/.test(c.code)) return /^Alt/.test(code); return code === c.code; }
  const NAMES = { Space: 'Space', ArrowLeft: '←', ArrowRight: '→', ArrowUp: '↑', ArrowDown: '↓', Escape: 'Esc', Backquote: '`', Minus: '-', Equal: '=', BracketLeft: '[', BracketRight: ']', Backslash: '\\', Semicolon: ';', Quote: '\'', Comma: ',', Period: '.', Slash: '/', ShiftLeft: 'Shift', ShiftRight: 'Right Shift', ControlLeft: 'Ctrl', ControlRight: 'Right Ctrl', AltLeft: 'Alt', AltRight: 'Right Alt', PageUp: 'Page Up', PageDown: 'Page Down' };
  // hotkeys go by where a key sits; its name is what your own keyboard prints there (AZERTY, QWERTZ…)
  let printed = null; try { navigator.keyboard.getLayoutMap().then(m => { printed = m; }).catch(() => {}); } catch (e) { /* not in this browser */ }
  function keyName(code) { const own = printed && !/^(Digit|Numpad)/.test(code) && printed.get(code); if (own && own.trim()) return own.toUpperCase().length === 1 ? own.toUpperCase() : own; if (NAMES[code]) return NAMES[code]; let m; if ((m = /^Key(.)$/.exec(code))) return m[1]; if ((m = /^Digit(.)$/.exec(code))) return m[1]; if ((m = /^Numpad(.+)$/.exec(code))) return 'Num ' + m[1]; return code; }
  function fmt(c) { if (!c) return '—'; return [c.ctrl && 'Ctrl', c.alt && 'Alt', c.shift && !MOD_CODES.test(c.code) && 'Shift', c.meta && 'Meta', keyName(c.code)].filter(Boolean).join('+'); }
  const label = id => fmt(combo(id));
  const same = (a, b) => !!a && !!b && a.code === b.code && !!a.alt === !!b.alt && !!a.ctrl === !!b.ctrl && !!a.shift === !!b.shift && !!a.meta === !!b.meta;
  // which other bindings use this combo (only ones that can be active at the same time)
  function conflicts(c, selfId) {
    if (!c) return [];
    const out = [];
    for (const id of Object.keys(ACTIONS)) if (id !== selfId && same(combo(id), c)) out.push(ACTIONS[id][1]);
    cheats.forEach((b, i) => { if ('cheat:' + i !== selfId && same(b.key, c)) { const ch = CHEATS.find(x => x.m === b.m); out.push('Cheat: ' + (ch ? ch.label : b.m)); } });
    return out;
  }

  /* ---------------- extra actions ---------------- */
  const U = () => window.unityInstance;
  const inLevel = () => /\/(level|room)\//.test(location.pathname) && !!U();
  const toast = (m, kind = 'info', ms = 2200) => { try { window.SSModUI.toast(m, kind, ms); } catch (e) { console.log('[ReSauce]', m); } };
  // which on/off cheats are on (shared with the cheat buttons)
  const cheatsOn = () => window.__ssmCheatsOn = window.__ssmCheatsOn || new Set();
  const gone = new Set();   // cheats this version of the game doesn't have any more (core.js looks them up when it reads the game)
  const cheat = m => { if (gone.has(m)) { toast('That cheat isn\'t in this version of Shredsauce any more.'); return false; } if (!inLevel()) { toast('Start riding a map first, then use that hotkey.'); return false; } try { U().SendMessage('Cheater', m); return true; } catch (e) { return false; } };
  // screenshot: the game picture with weather on top, game UI hidden for the shot
  const afterDraw = () => new Promise(r => setTimeout(() => requestAnimationFrame(() => r()), 0));
  let shooting = false;
  async function screenshot() {
    const gc = document.getElementById('unity-canvas'); if (shooting) return; if (!gc || !inLevel()) return toast('Start riding a map first.');
    shooting = true; let hid = false;
    try {
      if (!cheatsOn().has('OnNoUI')) hid = cheat('OnNoUI');   // (it's a switch: with the UI already hidden it would bring it back)
      await afterDraw(); await afterDraw(); await afterDraw();
      const cv = document.createElement('canvas'); cv.width = gc.width; cv.height = gc.height; const g = cv.getContext('2d');
      g.filter = gc.style.filter || 'none'; g.drawImage(gc, 0, 0); g.filter = 'none';
      const wc = window.SSModWeather && SSModWeather.debug && SSModWeather.debug.cv; if (wc && wc.style.display !== 'none' && wc.width) g.drawImage(wc, 0, 0, cv.width, cv.height);
      if (hid) { hid = false; cheat('OnNoUI'); }
      const blob = await new Promise(r => cv.toBlob(r, 'image/png')); if (!blob) throw new Error('no picture');
      const d = new Date(), p = n => String(n).padStart(2, '0'), name = 'Shredsauce ' + d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + ' ' + p(d.getHours()) + p(d.getMinutes()) + p(d.getSeconds()) + '.png';
      const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 30000);
      toast('Saved ' + name + ' to your Downloads', 'ok', 2500);
    } catch (e) { console.warn('[ReSauce] screenshot', e); toast('The screenshot didn\'t work. Try again in a moment.', 'err', 3000); }
    finally { if (hid) cheat('OnNoUI'); shooting = false; }
  }
  const W_ORDER = [null, 'flurries', 'snowing', 'storm', 'whiteout'];
  async function weatherNext() {
    const api = window.SSModUI && window.SSModUI.api, Wm = window.SSModWeather; if (!api || !Wm) return;
    const r = await api.loadRecipe(); const cur = r.weather && r.weather.on !== false ? r.weather.preset : null;
    const next = W_ORDER[(W_ORDER.indexOf(W_ORDER.includes(cur) ? cur : null) + 1) % W_ORDER.length];
    if (next) r.weather = Object.assign({}, Wm.PRESETS[next], { preset: next, on: true }); else r.weather = Object.assign({}, r.weather, { on: false });
    r.enabled = true; await api.saveRecipe(); Wm.set(r.weather); window.dispatchEvent(new CustomEvent('ssm-weather-changed'));
    toast(next ? 'Weather: ' + next : 'Weather off', 'info', 1500);
  }
  const RUN = {
    menu: () => { try { if (document.pointerLockElement) document.exitPointerLock(); window.SSModUI.openEditor(); } catch (e) { /* not ready */ } },   // (the mouse is freed so you can use the menu)
    screenshot, weatherNext,
  };

  // keys typed into text boxes (ours or the game's chat) never trigger hotkeys
  const typing = e => { const t = e.composedPath ? e.composedPath()[0] : e.target; return !!t && (t.tagName === 'INPUT' && !/^(range|checkbox|button|color)$/i.test(t.type) || t.tagName === 'TEXTAREA' || t.isContentEditable); };
  let capturing = null;   // the Keybinds panel is waiting for a new key
  window.addEventListener('keydown', e => {
    if (capturing) {
      e.preventDefault(); e.stopImmediatePropagation();
      if (e.code === 'Escape') { const c = capturing; capturing = null; c(undefined); return; }
      if (e.code === 'Backspace' || e.code === 'Delete') { const c = capturing; capturing = null; c(null); return; }
      if (MOD_CODES.test(e.code) && !capturing.allowMod) return;   // wait for the actual key
      const c = capturing; capturing = null; c({ code: e.code, alt: e.altKey || undefined, ctrl: e.ctrlKey || undefined, shift: (e.shiftKey && !MOD_CODES.test(e.code)) || undefined, meta: e.metaKey || undefined }); return;
    }
    if (typing(e)) return;   // (a held hotkey fires once, and its repeats don't reach the game either)
    for (const id of Object.keys(RUN)) if (is(e, id)) { e.preventDefault(); e.stopImmediatePropagation(); if (!e.repeat) RUN[id](); return; }
    for (const b of cheats) if (is(e, b.key)) {
      e.preventDefault(); e.stopImmediatePropagation(); if (e.repeat) return;
      const ch = CHEATS.find(x => x.m === b.m); if (cheat(b.m)) { const on = cheatsOn(); if (!on.has(b.m)) on.add(b.m); else on.delete(b.m); toast(ch ? ch.label : b.m, 'info', 1500); }
      return;
    }
  }, true);
  window.addEventListener('keyup', e => { if (capturing && !gameHas.has(e.code)) { e.preventDefault(); e.stopImmediatePropagation(); } }, true);

  window.SSModKeys = {
    ACTIONS, GROUPS, CHEATS, gone, available, is, typing, holds, combo, label, fmt, conflicts, same,
    set(id, c) { if (c === undefined) return; user[id] = c; save(); },
    reset(id) { delete user[id]; save(); },
    resetAll() { user = {}; save(); },
    cheats: () => cheats.map(b => Object.assign({}, b)),
    setCheats(list) { cheats = list.filter(b => b && CHEATS.some(c => c.m === b.m)).map(b => ({ m: b.m, key: b.key || null })); save(); },
    capture(cb, allowMod = false) { capturing = cb; capturing.allowMod = allowMod; },
    cancelCapture() { if (capturing) { const c = capturing; capturing = null; c(undefined); } },
    opt: name => !!opts[name],
    setOpt(name, v) { if (v) opts[name] = true; else delete opts[name]; save(); },
  };
})();
