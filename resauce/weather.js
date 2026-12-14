/* ReSauce: weather (snowfall, wind, fog, flat light, wind sound). Everything here is live: no reload.
   - fog: the game's own fog, pulled in close. Found in the game's memory once per map, then the game's fog switch
     is flicked off and on (its "blacksheepwall" cheat) so the graphics card picks up the new values.
   - snow: a canvas over the game with three depths of flakes, gusting wind, and streaks that rush past you with speed.
   - light + haze: a grey-blue wash and a desaturating filter (the sky isn't touched by fog, so the haze covers it).
   - sound: the game's own wind recording, looped and gusting with the snow. */
(() => {
  'use strict';
  const W = { cfg: null, on: false, fog: null, raf: 0, cv: null, flakes: [], t: 0, gust: 0, gustT: 0, speed: 0, spd: null, audio: null };
  const PRESETS = {
    flurries: { snow: 25, wind: 15, fog: 15, gloom: 15, sound: 20 },
    snowing: { snow: 55, wind: 30, fog: 40, gloom: 35, sound: 35 },
    storm: { snow: 80, wind: 65, fog: 70, gloom: 55, sound: 60 },
    whiteout: { snow: 100, wind: 85, fog: 95, gloom: 70, sound: 75 },
  };
  const inLevel = () => /\/(level|room)\//.test(location.pathname) && window.unityInstance && window.unityInstance.Module;

  /* ---------------- fullscreen ---------------- */
  // The game's fullscreen button makes its <canvas> itself fullscreen, and the browser then shows only that canvas:
  // nothing on the page (snow, the ReSauce menu) can be drawn over it. So when the game asks, we put
  // the canvas in a box, stretch it to fill the box and make the box fullscreen instead; on exit the canvas goes back.
  (function fullscreenBox() {
    if (window.__ssmFsBox) return; window.__ssmFsBox = true;
    const P = Element.prototype, names = ['requestFullscreen', 'webkitRequestFullscreen', 'webkitRequestFullScreen'];
    let box = null, cv = null, oldStyle = '';
    const fsNow = () => document.fullscreenElement || document.webkitFullscreenElement || null;
    function wrap(c) {
      if (box && box.contains(c)) return box;
      cv = c; oldStyle = c.getAttribute('style') || '';
      box = document.createElement('div'); box.dataset.ssm = 'fullscreen';
      box.style.cssText = 'position:relative;background:#000;width:100%;height:100%;overflow:hidden';
      c.parentNode.insertBefore(box, c); box.appendChild(c);
      c.style.width = '100%'; c.style.height = '100%'; c.style.display = 'block';
      return box;
    }
    function unwrap() {
      if (!box) return; const b = box, c = cv; box = null; cv = null;
      if (c && b.parentNode) { b.parentNode.insertBefore(c, b); if (oldStyle) c.setAttribute('style', oldStyle); else c.removeAttribute('style'); }
      // anything of ours that moved into the box while fullscreen goes back to the page
      for (const el of [...b.children]) if (el !== c) document.body.appendChild(el);
      b.remove(); window.dispatchEvent(new Event('resize'));
    }
    for (const n of names) {
      const orig = P[n]; if (typeof orig !== 'function') continue;
      P[n] = function (...a) {
        if (this instanceof HTMLCanvasElement && (this.id === 'unity-canvas' || this.width * this.height > 200000) && this.parentNode) {
          const b = wrap(this); let r;
          try { r = orig.apply(b, a); } catch (e) { unwrap(); throw e; }
          if (r && r.catch) r.catch(() => { if (!fsNow()) unwrap(); });
          return r;
        }
        return orig.apply(this, a);
      };
    }
    const onChange = () => { if (box && fsNow() !== box) unwrap(); else if (box) window.dispatchEvent(new Event('resize')); };
    document.addEventListener('fullscreenchange', onChange); document.addEventListener('webkitfullscreenchange', onChange);
  })();

  const val = k => Math.max(0, Math.min(100, +(W.cfg && W.cfg[k]) || 0)) / 100;

  /* ---------------- fog (game memory) ---------------- */
  // the fog block in memory: color r,g,b,a | linear start | linear end | density
  function findFog() {
    const M = window.unityInstance.Module, H = M.HEAPF32; if (!H) return null;
    for (let i = 4; i < H.length - 3; i++) {
      const s = H[i]; if (s !== 150) continue;   // the game's fog starts at 150 m
      if (H[i + 1] <= s || H[i + 1] > 2000) continue;
      const a = H[i - 1], d = H[i + 2]; if (a !== 1 || !(d > 0 && d < 1)) continue;
      if (![H[i - 4], H[i - 3], H[i - 2]].every(c => c >= 0 && c <= 1)) continue;
      return { i, orig: [H[i - 4], H[i - 3], H[i - 2], H[i], H[i + 1]] };
    }
    return null;
  }
  function flickFog() { try { window.unityInstance.SendMessage('Cheater', 'OnToggleFog'); window.unityInstance.SendMessage('Cheater', 'OnToggleFog'); } catch (e) { /* not in a map */ } }
  function applyFog() {
    if (!inLevel()) return;
    const H = window.unityInstance.Module.HEAPF32, f = W.on ? val('fog') : 0;
    if (!W.fog || W.fog.path !== location.pathname || !fogOk(H)) {
      if (f === 0 && !W.fog) return;   // nothing to undo
      const now = Date.now(), fl = W.fogFail || { path: '', n: 0, t: 0 };
      if (fl.path === location.pathname && (fl.n >= 5 || now - fl.t < 10000)) return;   // don't keep scanning memory
      const r = findFog(); if (!r) { W.fogFail = { path: location.pathname, n: (fl.path === location.pathname ? fl.n : 0) + 1, t: now }; return; }
      W.fog = Object.assign(r, { path: location.pathname });
    }
    const o = W.fog.orig, i = W.fog.i;
    const end = f > 0 ? o[4] + (22 - o[4]) * Math.pow(f, 0.55) : o[4], start = f > 0 ? Math.max(0.5, end * (0.08 + 0.12 * (1 - f))) : o[3];
    const grey = [0.79, 0.81, 0.84], col = [0, 1, 2].map(k => o[k] + (grey[k] - o[k]) * Math.min(1, f * 1.4));
    H[i - 4] = col[0]; H[i - 3] = col[1]; H[i - 2] = col[2]; H[i] = start; H[i + 1] = end;
    W.fog.set = [col[0], col[1], col[2], start, end];
    flickFog();
  }
  // still our values? (the game may rebuild its settings when the map or time of day changes)
  const fogOk = H => W.fog && Math.abs(H[W.fog.i - 1] - 1) < 1e-6 && H[W.fog.i + 1] > H[W.fog.i];
  setInterval(() => {
    if (!inLevel() || !W.fog || !W.fog.set) return;
    const H = window.unityInstance.Module.HEAPF32;
    if (W.fog.path !== location.pathname) { W.fog = null; if (W.on) applyFog(); return; }
    const s = W.fog.set, i = W.fog.i;
    if (Math.abs(H[i] - s[3]) > 1e-3 || Math.abs(H[i + 1] - s[4]) > 1e-3 || Math.abs(H[i - 4] - s[0]) > 1e-3) applyFog();
  }, 2500);

  /* ---------------- rider speed (for snow rushing past) ---------------- */
  // the rider's Character keeps a few tuning values next to each other (5, -0.1, 300, 1.5, 0.2) and, further on,
  // its velocity and the speed (= the velocity's length). Find a float that is always the length of the three before it.
  function findSpeed() {
    const M = window.unityInstance.Module, H = M.HEAPF32, f = Math.fround, out = [];
    for (let i = 0; i < H.length - 5; i++) if (H[i] === 5 && H[i + 1] === f(-0.1) && H[i + 2] === 300 && H[i + 3] === 1.5 && H[i + 4] === f(0.2)) out.push(i);
    return out;
  }
  function readSpeed() {
    if (!inLevel()) return 0;
    const H = window.unityInstance.Module.HEAPF32;
    if (!W.spd || W.spd.path !== location.pathname) W.spd = { path: location.pathname, bases: findSpeed(), at: null, tries: 0 };
    const sp = W.spd;
    if (sp.at === null && sp.tries < 400) {   // learn which float it is, once the rider is moving
      sp.tries++;
      for (const b of sp.bases) for (let j = b + 5; j < b + 220; j++) {
        const v = H[j]; if (!(v > 0.5 && v < 200)) continue;
        if (Math.abs(Math.hypot(H[j - 3], H[j - 2], H[j - 1]) - v) < 1e-3 * v) { sp.cand = sp.cand || new Map(); sp.cand.set(j, (sp.cand.get(j) || 0) + 1); if (sp.cand.get(j) > 20) sp.at = j; }
      }
    }
    if (sp.at === null) return 0;
    const v = H[sp.at]; return v > 0 && v < 300 ? v : 0;
  }

  /* ---------------- snow + haze (overlay canvas) ---------------- */
  function sprite(r) {
    const c = document.createElement('canvas'); c.width = c.height = r * 2;
    const g = c.getContext('2d'), gr = g.createRadialGradient(r, r, 0, r, r, r);
    gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.45, 'rgba(255,255,255,0.8)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr; g.fillRect(0, 0, r * 2, r * 2); return c;
  }
  const FLAKE = sprite(16);
  const canvasRect = c => { const r = c.getBoundingClientRect(); if (!c.style.transform) return r; const w = c.clientWidth, h = c.clientHeight, x = r.left + r.width / 2 - w / 2, y = r.top + r.height / 2 - h / 2; return { left: x, top: y, width: w, height: h, right: x + w, bottom: y + h }; };   // the game's box even while the replay tilt turns the picture
  function gameCanvas() { return document.querySelector('#unity-canvas') || [...document.querySelectorAll('canvas')].filter(c => !c.dataset.ssm).sort((a, b) => b.width * b.height - a.width * a.height)[0]; }
  // fullscreen only shows the element that went fullscreen (the game puts its container there), so the snow layer
  // has to live inside it while fullscreen, and back on the page afterwards
  const fsEl = () => document.fullscreenElement || document.webkitFullscreenElement || null;
  function ensureCanvas() {
    let c = W.cv;
    if (!c) { c = document.createElement('canvas'); c.dataset.ssm = 'weather'; c.style.cssText = 'position:fixed;pointer-events:none;z-index:2147483000;left:0;top:0;width:0;height:0'; W.cv = c; }
    const fe = fsEl(), host = fe && fe.tagName !== 'CANVAS' && fe.tagName !== 'VIDEO' ? fe : (document.body || document.documentElement);
    if (c.parentNode !== host) host.appendChild(c);
    return c;
  }
  function newFlake(w, h, fresh) {
    const z = Math.pow(Math.random(), 1.6) * 0.9 + 0.1;   // 0.1 far … 1 near (more far flakes)
    return { x: Math.random() * w, y: fresh ? Math.random() * h : -20, z, ph: Math.random() * 6.28, wob: 0.4 + Math.random() };
  }
  // (manual: hold the snow still and step it by hand, e.g. for a frame-by-frame capture)
  function frame(ts) { W.raf = requestAnimationFrame(frame); if (!W.manual) draw(ts, 0); }
  function advance(dt) { W.vts = (W.vts || performance.now()) + dt * 1000; draw(W.vts, dt); }
  function draw(ts, fixedDt) {
    const gc = gameCanvas(), c = ensureCanvas(), level = inLevel();
    if (!gc || !level || !W.on) { c.style.display = 'none'; if (gc) gc.style.filter = ''; return; }
    const r = canvasRect(gc); if (r.width < 50) { c.style.display = 'none'; return; }
    c.style.display = ''; c.style.left = r.left + 'px'; c.style.top = r.top + 'px'; c.style.width = r.width + 'px'; c.style.height = r.height + 'px';
    const dpr = Math.min(1.25, window.devicePixelRatio || 1), w = Math.round(r.width * dpr), h = Math.round(r.height * dpr);
    if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
    const dt = fixedDt || Math.min(0.05, W.t ? (ts - W.t) / 1000 : 0.016); W.t = ts;
    const snow = val('snow'), wind = val('wind'), fog = val('fog'), gloom = val('gloom');
    // gusts: a slowly wandering target the wind eases toward
    // everything about the wind eases: gust strength over ~2.5 s, and the occasional swing of direction over ~4 s
    // (it used to flip direction in a single frame, which made the whole snowfall jump)
    W.gustT -= dt; if (W.gustT <= 0) { W.gustT = 2 + Math.random() * 4; W.gustTo = (0.45 + Math.random() * 0.75) * (Math.random() < 0.15 ? 1.35 : 1); }
    W.gust += ((W.gustTo || 1) - W.gust) * Math.min(1, dt * 0.4);
    const dirTo = Math.sin(ts / 9000) > -0.85 ? 1 : -0.6; W.dir = W.dir == null ? dirTo : W.dir + (dirTo - W.dir) * Math.min(1, dt * 0.25);
    const windX = wind * W.gust * W.dir;
    if (W.audio) W.audio.update(windX);
    // rider speed: flakes stream out from the middle of the view
    if (!(W.frameN = (W.frameN || 0) + 1) || W.frameN % 3 === 0) { const v = readSpeed(); if (v > 0 || !W.spd || W.spd.at === null) W.speedRaw = v; else W.zeroN = (W.zeroN || 0) + 1; if (v > 0) W.zeroN = 0; if (W.zeroN > 10) W.speedRaw = 0; }   // ignore one-off bad reads
    W.speed += ((W.speedRaw || 0) - W.speed) * Math.min(1, dt * 1.5);
    // the outward rush follows speed, but can't swing faster than about 1.2 per second
    const rushTo = Math.min(1.6, W.speed / 18); W.rush = W.rush == null ? rushTo : W.rush + Math.max(-1.2 * dt, Math.min(1.2 * dt, rushTo - W.rush));
    const rush = W.rush;
    // flat light: desaturate and soften the game itself
    gc.style.filter = gloom > 0.01 ? `saturate(${1 - 0.5 * gloom}) brightness(${1 - 0.14 * gloom}) contrast(${1 - 0.22 * gloom})` : '';
    const g = c.getContext('2d'); g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, w, h);
    // haze: grey-blue wash, thicker toward the sky (fog doesn't reach the sky)
    const hz = Math.max(fog * 0.85, gloom * 0.3);
    if (hz > 0.01) { const gr = g.createLinearGradient(0, 0, 0, h); gr.addColorStop(0, `rgba(205,210,218,${0.78 * hz})`); gr.addColorStop(0.45, `rgba(205,210,218,${0.32 * hz})`); gr.addColorStop(1, `rgba(205,210,218,${0.12 * hz})`); g.fillStyle = gr; g.fillRect(0, 0, w, h); }
    // flakes
    const want = Math.round(snow * 1100 * Math.min(1.4, (w * h) / (1280 * 720)));
    while (W.flakes.length < want) W.flakes.push(newFlake(w, h, true));
    if (W.flakes.length > want) W.flakes.length = want;
    const cx = w / 2, cy = h * 0.42, unit = h / 720;
    for (const f of W.flakes) {
      const z = f.z, fall = (40 + 140 * z) * unit * (0.8 + snow * 0.4), side = windX * (90 + 420 * z) * unit;
      f.ph += dt * f.wob * 2;
      let vx = side + Math.sin(f.ph) * 18 * z * unit, vy = fall;
      if (rush > 0.02) { const dx = f.x - cx, dy = f.y - cy, d = Math.hypot(dx, dy) + 1; vx += dx / d * rush * 520 * z * unit; vy += dy / d * rush * 520 * z * unit; }
      // each flake carries its own momentum, so no change of wind or speed can snap it to a new direction
      if (f.vx === undefined) { f.vx = vx; f.vy = vy; } else { const k = Math.min(1, dt * 3); f.vx += (vx - f.vx) * k; f.vy += (vy - f.vy) * k; }
      vx = f.vx; vy = f.vy;
      f.x += vx * dt; f.y += vy * dt;
      if (f.y > h + 30 || f.x < -60 || f.x > w + 60 || f.y < -60) {
        Object.assign(f, newFlake(w, h, false)); f.vx = undefined;   // a new flake picks up the current wind next frame
        if (rush > 0.3 && Math.random() < 0.6) { f.x = cx + (Math.random() - 0.5) * w * 0.3; f.y = cy + (Math.random() - 0.5) * h * 0.3; f.z = Math.random() * 0.6 + 0.1; }   // reborn near the middle and rush outward
        else if (side > 50 && Math.random() < 0.5) { f.x = -20; f.y = Math.random() * h; } else if (side < -50 && Math.random() < 0.5) { f.x = w + 20; f.y = Math.random() * h; }
      }
      const size = (1.2 + 5.5 * z * z) * unit * dpr * (0.9 + snow * 0.3), sp = Math.hypot(vx, vy), stretch = Math.min(4.5, 1 + sp * 0.009 / (0.6 + z));
      const alpha = (0.35 + 0.6 * z) * (z > 0.85 ? 0.75 : 1);
      g.globalAlpha = alpha;
      if (stretch < 1.3) g.drawImage(FLAKE, f.x - size, f.y - size, size * 2, size * 2);
      else { g.setTransform(1, 0, 0, 1, f.x, f.y); g.rotate(Math.atan2(vy, vx)); g.drawImage(FLAKE, -size * stretch, -size, size * 2 * stretch, size * 2); g.setTransform(1, 0, 0, 1, 0, 0); }
    }
    g.globalAlpha = 1;
  }

  /* ---------------- wind sound ---------------- */
  async function windClip() {
    const api = window.SSModUI && window.SSModUI.api; if (!api || !api.dataBytes) return null;
    const I = window.SSModCore._internals, TD = new TextDecoder();
    const files = I.readWebData(await api.dataBytes()), b = I.readBundle(files.find(f => f.name === 'data.unity3d').data);
    const res = {}; for (const f of files) res[f.name] = f.data;
    for (const n of b.nodes) { let sf; try { sf = I.readSF(n.data, n.name); } catch (e) { continue; }
      for (const o of sf.objs) { if (o.classId !== 83) continue;
        const u = sf.u8.subarray(o.start, o.start + o.size), dv = new DataView(u.buffer, u.byteOffset, u.length), nl = dv.getInt32(0, true);
        if (TD.decode(u.subarray(4, 4 + nl)) !== 'wind') continue;
        for (let p = (4 + nl + 3) & ~3; p < u.length - 8; p += 4) { const l = dv.getInt32(p, true); if (l > 5 && l < 120 && p + 4 + l <= u.length) { const src = TD.decode(u.subarray(p + 4, p + 4 + l)); if (/\.resource$/.test(src)) {
          const q = (p + 4 + l + 3) & ~3, off = Number(dv.getBigUint64(q, true)), size = Number(dv.getBigUint64(q + 8, true)), key = Object.keys(res).find(k => src.endsWith(k));
          return key ? res[key].slice(off, off + size).buffer : null; } } } } }
    return null;
  }
  async function startAudio() {
    if (W.audio || W.audioLoading) return; W.audioLoading = true;
    try {
      const ac = new (window.AudioContext || window.webkitAudioContext)(), buf = await windClip(); if (!buf) return;
      const data = await ac.decodeAudioData(buf), mk = (rate, offset) => { const s = ac.createBufferSource(); s.buffer = data; s.loop = true; s.playbackRate.value = rate; s.start(0, offset); return s; };
      const lo = ac.createBiquadFilter(); lo.type = 'lowpass'; lo.frequency.value = 900;
      const gain = ac.createGain(); gain.gain.value = 0; lo.connect(gain).connect(ac.destination);
      const a = mk(1, 0), b2 = mk(0.83, data.duration * 0.5); a.connect(lo); b2.connect(lo);   // two copies, offset and detuned: no obvious loop
      W.audio = { ac, update(windX) {
        const v = W.on && inLevel() ? val('sound') : 0, g2 = v * (0.35 + 0.65 * Math.min(1.4, Math.abs(windX) + val('snow') * 0.3));
        gain.gain.setTargetAtTime(g2 * 0.9, ac.currentTime, 0.4); lo.frequency.setTargetAtTime(500 + 2500 * Math.min(1, Math.abs(windX)), ac.currentTime, 0.6);
      } };
      const resume = () => { if (ac.state !== 'running') ac.resume(); };
      resume(); window.addEventListener('pointerdown', resume, true); window.addEventListener('keydown', resume, true);
    } catch (e) { console.warn('[ReSauce] wind sound', e); }
    finally { W.audioLoading = false; }
  }

  /* ---------------- public ---------------- */
  function set(cfg) {
    W.cfg = cfg ? Object.assign({}, cfg) : null;
    W.on = !!(W.cfg && W.cfg.on !== false && ['snow', 'wind', 'fog', 'gloom', 'sound'].some(k => +W.cfg[k] > 0));
    applyFog();
    if (W.on && val('sound') > 0) startAudio();
    if (!W.raf) W.raf = requestAnimationFrame(frame);
  }
  window.SSModWeather = { set, PRESETS, get: () => W.cfg, debug: W, manual: on => { W.manual = !!on; W.vts = 0; W.t = 0; }, advance };
  // start with the saved weather, and keep up with map changes
  const boot = async () => {
    const api = window.SSModUI && window.SSModUI.api; if (!api) return setTimeout(boot, 300);
    try { const r = await api.loadRecipe(); set(r && r.weather); } catch (e) { /* ignore */ }
  };
  boot();
  let lastPath = location.pathname;
  setInterval(() => { if (location.pathname !== lastPath) { lastPath = location.pathname; W.fog = null; W.spd = null; if (W.on) setTimeout(applyFog, 4000); } else if (W.on && inLevel() && !W.fog) applyFog(); }, 1500);
  // Alt+W: weather on/off
  window.addEventListener('keydown', async e => {
    if (!(window.SSModKeys ? SSModKeys.is(e, 'weather') : e.altKey && e.code === 'KeyW') || e.repeat) return;
    const t = e.composedPath()[0]; if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA')) return;
    const api = window.SSModUI && window.SSModUI.api; if (!api) return; e.preventDefault(); e.stopImmediatePropagation();
    const r = await api.loadRecipe(); if (!r.weather) r.weather = Object.assign({ preset: 'storm' }, PRESETS.storm);
    r.weather.on = r.weather.on === false; r.enabled = true; await api.saveRecipe(); set(r.weather);
    window.SSModUI.toast(r.weather.on ? 'Weather on' : 'Weather off', 'info', 1800);
    window.dispatchEvent(new CustomEvent('ssm-weather-changed'));
  }, true);
})();
