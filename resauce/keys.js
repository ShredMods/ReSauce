/* ReSauce: hotkeys. Every hotkey lives here so it can be changed in Settings → Keybinds, plus the extra
   actions (screenshot, weather cycling, open the menu) and the game's own cheats on keys.
   Saved in this browser (localStorage 'resauce-keys').
   Loads before the other scripts. */
(() => {
  'use strict';
  if (window.SSModKeys) return;
  const STORE = 'resauce-keys';
  const k = (code, mods = {}) => Object.assign({ code }, mods);
  // id: [group, label, default combo or null, hint]. Group ride: any time on a map
  const ACTIONS = {
    menu: ['ride', 'Open ReSauce', k('KeyM', { alt: true }), ''],
    hud: ['ride', 'Hide / show the game screen', k('KeyH', { alt: true }), 'Speed, gear and chat'],
    weather: ['ride', 'Weather on / off', k('KeyW', { alt: true }), ''],
    weatherNext: ['ride', 'Next weather preset', null, 'Off → flurries → snowing → storm → whiteout'],
    screenshot: ['ride', 'Screenshot (no game UI)', k('KeyP', { alt: true }), 'Saves a PNG to your Downloads'],
  };
  const available = () => true;
  const GROUPS = { ride: 'On a map' };
  // the game's own cheats that can be switched on and off again (the ones that stay until a reload aren't offered)
  const CHEATS = [
    ['Low gravity', 'OnLowGravity'], ['Super spin', 'OnSuperSpin'], ['Don\'t crash', 'OnDontCrash'], ['Start boosted', 'OnStartBoosted', 'Takes effect the next time you start or restart'],
    ['Only rails', 'OnOnlyRails'], ['Grabs on rails', 'OnGrabsOnRails'], ['Grabs on ground', 'OnGrabsOnGround'], ['Stay put', 'OnStayPut', 'Cement feet: the rider doesn\'t slide'],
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
    if (!!e.altKey !== !!c.alt || !!e.ctrlKey !== !!c.ctrl || !!e.metaKey !== !!c.meta) return false;
    return loose || MOD_CODES.test(c.code) || !!e.shiftKey === !!c.shift;
  }
  // held keys (free camera): the key itself; Shift binds either Shift
  function holds(code, id) { const c = combo(id); if (!c) return false; if (/^Shift(Left|Right)$/.test(c.code)) return /^Shift/.test(code); if (/^Control/.test(c.code)) return /^Control/.test(code); if (/^Alt/.test(c.code)) return /^Alt/.test(code); return code === c.code; }
  const NAMES = { Space: 'Space', ArrowLeft: '←', ArrowRight: '→', ArrowUp: '↑', ArrowDown: '↓', Escape: 'Esc', Backquote: '`', Minus: '-', Equal: '=', BracketLeft: '[', BracketRight: ']', Backslash: '\\', Semicolon: ';', Quote: '\'', Comma: ',', Period: '.', Slash: '/', ShiftLeft: 'Shift', ShiftRight: 'Right Shift', ControlLeft: 'Ctrl', ControlRight: 'Right Ctrl', AltLeft: 'Alt', AltRight: 'Right Alt', PageUp: 'Page Up', PageDown: 'Page Down' };
  function keyName(code) { if (NAMES[code]) return NAMES[code]; let m; if ((m = /^Key(.)$/.exec(code))) return m[1]; if ((m = /^Digit(.)$/.exec(code))) return m[1]; if ((m = /^Numpad(.+)$/.exec(code))) return 'Num ' + m[1]; return code; }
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
  const cheat = m => { if (!inLevel()) { toast('Start riding a map first, then use that hotkey.'); return false; } try { U().SendMessage('Cheater', m); return true; } catch (e) { return false; } };
  // screenshot: the game picture with weather on top, game UI hidden for the shot
  const afterDraw = () => new Promise(r => setTimeout(() => requestAnimationFrame(() => r()), 0));
  let shooting = false;
  async function screenshot() {
    const gc = document.getElementById('unity-canvas'); if (!gc || !inLevel() || shooting) return toast('Start riding a map first.');
    shooting = true;
    try {
      cheat('OnNoUI'); await afterDraw(); await afterDraw(); await afterDraw();
      const cv = document.createElement('canvas'); cv.width = gc.width; cv.height = gc.height; const g = cv.getContext('2d');
      g.filter = gc.style.filter || 'none'; g.drawImage(gc, 0, 0); g.filter = 'none';
      const wc = window.SSModWeather && SSModWeather.debug && SSModWeather.debug.cv; if (wc && wc.style.display !== 'none' && wc.width) g.drawImage(wc, 0, 0, cv.width, cv.height);
      cheat('OnNoUI');
      const blob = await new Promise(r => cv.toBlob(r, 'image/png'));
      const d = new Date(), p = n => String(n).padStart(2, '0'), name = 'Shredsauce ' + d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + ' ' + p(d.getHours()) + p(d.getMinutes()) + p(d.getSeconds()) + '.png';
      const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 30000);
      toast('Saved ' + name + ' to your Downloads', 'ok', 2500);
    } finally { shooting = false; }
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
    if (e.repeat || typing(e)) return;
    for (const id of Object.keys(RUN)) if (is(e, id)) { e.preventDefault(); e.stopImmediatePropagation(); RUN[id](); return; }
    for (const b of cheats) if (is(e, b.key)) {
      e.preventDefault(); e.stopImmediatePropagation();
      const ch = CHEATS.find(x => x.m === b.m); if (cheat(b.m)) toast(ch ? ch.label : b.m, 'info', 1500);
      return;
    }
  }, true);
  window.addEventListener('keyup', e => { if (capturing) { e.preventDefault(); e.stopImmediatePropagation(); } }, true);

  window.SSModKeys = {
    ACTIONS, GROUPS, CHEATS, available, is, holds, combo, label, fmt, conflicts, same,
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
