/*
 * ReSauce — the menu.
 * One window: your rider in 3D (with the outfit you actually wear), a list of parts and models,
 * and a panel for whatever is selected: move / turn / resize, replace, hide, textures, adjustable pants.
 * Moves are stored as xf = {t, r, s} in the recipe and applied by core.applyRecipe with the same math.
 */
(() => {
'use strict';
if (window.__ssEditor) return; window.__ssEditor = true;
const C = () => window.SSModCore;

const NAMES = {
  body_head: 'Head', eyes: 'Eyes', body_hands: 'Arms & hands', beanie: 'Beanie', helmet: 'Helmet', strap: 'Helmet strap',
  goggles: 'Goggles', goggles_strap: 'Goggle strap', lens: 'Goggle lens', hoodie: 'Hoodie', tshirt: 'T-shirt', shorts: 'Shorts',
  pants: 'Pants', gloves: 'Gloves', boots: 'Boots', left_ski: 'Left ski', right_ski: 'Right ski',
  beaniteWithDreads: 'Beanie with dreads', shoes: 'Shoes', snowboard_boots: 'Snowboard boots', left_bindings: 'Left ski binding',
  right_bindings: 'Right ski binding', left_pole: 'Left pole', right_pole: 'Right pole', snowboard: 'Snowboard',
  left_snowboard_binding: 'Left snowboard binding', right_snowboard_binding: 'Right snowboard binding', snowskate: 'Snowskate', snowscoot: 'Snowscoot',
};
// every piece of gear the game has, in menu order (the ones a map's game data doesn't have are left out)
const ALL_PARTS = ['body_head', 'eyes', 'body_hands', 'beanie', 'beaniteWithDreads', 'helmet', 'strap', 'goggles', 'goggles_strap', 'lens',
  'hoodie', 'tshirt', 'shorts', 'pants', 'gloves', 'boots', 'shoes', 'snowboard_boots', 'left_ski', 'right_ski', 'left_bindings', 'right_bindings',
  'left_pole', 'right_pole', 'snowboard', 'left_snowboard_binding', 'right_snowboard_binding', 'snowskate', 'snowscoot'];
// the game's gear names -> the parts each one shows (they share one texture: a design for "goggles" covers the strap and lens too)
const GEAR_PARTS = { skis: ['left_ski', 'right_ski'], poles: ['left_pole', 'right_pole'], bindings: ['left_bindings', 'right_bindings'],
  snowboard_bindings: ['left_snowboard_binding', 'right_snowboard_binding'], goggles: ['goggles', 'goggles_strap', 'lens'], helmet: ['helmet', 'strap'],
  body_head: ['body_head', 'eyes'] };
const GEAR_OF_PART = {}; for (const [g, ps] of Object.entries(GEAR_PARTS)) for (const pid of ps) GEAR_OF_PART[pid] = g;
const COLORS = {
  body_head: [0.85, 0.7, 0.6], eyes: [0.1, 0.1, 0.1], body_hands: [0.85, 0.7, 0.6], beanie: [0.35, 0.35, 0.38], helmet: [0.25, 0.25, 0.28],
  strap: [0.15, 0.15, 0.15], goggles: [0.15, 0.15, 0.17], goggles_strap: [0.3, 0.7, 0.3], lens: [0.2, 0.3, 0.45], hoodie: [0.35, 0.36, 0.4],
  tshirt: [0.2, 0.3, 0.7], shorts: [0.3, 0.3, 0.35], pants: [0.45, 0.45, 0.5], gloves: [0.15, 0.15, 0.15], boots: [0.2, 0.2, 0.22],
  left_ski: [0.6, 0.6, 0.65], right_ski: [0.6, 0.6, 0.65], beaniteWithDreads: [0.35, 0.35, 0.38], shoes: [0.3, 0.3, 0.32],
  snowboard_boots: [0.2, 0.2, 0.22], left_bindings: [0.2, 0.2, 0.22], right_bindings: [0.2, 0.2, 0.22], left_pole: [0.5, 0.5, 0.55],
  right_pole: [0.5, 0.5, 0.55], snowboard: [0.6, 0.6, 0.65], left_snowboard_binding: [0.2, 0.2, 0.22], right_snowboard_binding: [0.2, 0.2, 0.22],
  snowskate: [0.5, 0.4, 0.3], snowscoot: [0.5, 0.5, 0.55],
};
const DEFAULT_VISIBLE = ['body_head', 'eyes', 'beanie', 'goggles', 'goggles_strap', 'lens', 'hoodie', 'gloves', 'pants', 'boots'];
const BONES = [['back', 'Back'], ['head', 'Head'], ['left_hand', 'Left hand'], ['right_hand', 'Right hand'], ['hips', 'Hips']];
const SWATCHES = ['#e0571f', '#2f3a4f', '#1d1d1f', '#c9c2b2', '#4b5b3c', '#7a1f2b', '#3a6ea5', '#d9b44a', '#f2f2f2'];
const AX = { x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1] };
const AXCOL = { x: '#ef5b5b', y: '#5fc46a', z: '#5b9cf5' };
const AXNAME = { x: 'X (left / right)', y: 'Y (up / down)', z: 'Z (front / back)' };

const CSS = `
.edo{position:fixed;inset:0;z-index:2147483004;display:flex;align-items:center;justify-content:center;background:rgba(0,0,0,.45);font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif}
.edo.hidden{display:none}
.edw{width:min(1400px,98vw);height:min(860px,96vh);background:#15171b;border:1px solid #2c2f36;border-radius:16px;display:grid;grid-template-rows:auto minmax(0,1fr) auto;color:#e9e9ea;box-shadow:0 24px 70px rgba(0,0,0,.6);overflow:hidden}
.edh{display:flex;align-items:center;gap:14px;padding:12px 18px;border-bottom:1px solid #25282e}
.edh .t{font-weight:700;font-size:16px}.edh .v{color:#7e8693;font-size:12px;font-weight:400;margin-left:6px}
.edh .x{background:none;border:0;color:#9aa0aa;font-size:22px;cursor:pointer;margin-left:auto}
.sw2{display:flex;align-items:center;gap:8px;font-size:12px;color:#aeb4be;cursor:pointer;user-select:none}
.sw2 input{display:none}.sw2 i{width:34px;height:20px;border-radius:999px;background:#3a3e46;position:relative;flex:none}
.sw2 i::after{content:'';position:absolute;top:3px;left:3px;width:14px;height:14px;border-radius:50%;background:#a3a9b3;transition:.15s}
.sw2 input:checked+i{background:#4fbf7a}.sw2 input:checked+i::after{left:17px;background:#fff}
.edb{display:grid;grid-template-columns:220px 1fr 300px;min-height:0}
.out{border-right:1px solid #25282e;overflow:auto;padding:10px;display:flex;flex-direction:column;gap:3px}
.out h4{margin:10px 6px 4px;font-size:11px;letter-spacing:.06em;text-transform:uppercase;color:#7e8693;font-weight:600}
.row{display:flex;align-items:center;gap:8px;padding:6px 8px;border-radius:8px;cursor:pointer;font-size:13px;border:1px solid transparent}
.row:hover{background:#1e2126}.row.sel{background:#232a36;border-color:#3d5a85}
.row .eye{width:22px;height:22px;border-radius:6px;border:0;background:none;color:#8b93a1;cursor:pointer;font-size:13px;flex:none;padding:0}
.row .eye.off{opacity:.35}
.row .nm{flex:1;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.row .bd{font-size:10px;color:#9fb3cf;background:#24303f;border-radius:5px;padding:1px 6px;flex:none}
.row .bd.hid{color:#c9a27a;background:#3a2e22}.row .bd.err{color:#f19999;background:#3a2222}
.vp{position:relative;min-width:0;min-height:0;background:radial-gradient(circle at 50% 35%,#2a2f37,#101215)}
.vp canvas{position:absolute;inset:0;width:100%;height:100%;display:block;background:transparent !important;border:0 !important;border-radius:0 !important;margin:0 !important}
.vp canvas.gl{cursor:grab;touch-action:none}.vp canvas.ov{pointer-events:none}
.vp.over::after{content:'Drop to add this model to your rider';position:absolute;inset:12px;border:2px dashed #5b9cf5;border-radius:12px;display:flex;align-items:center;justify-content:center;color:#cfe0ff;background:rgba(40,70,120,.25);font-size:15px}
.tb{position:absolute;left:10px;top:10px;right:10px;display:flex;flex-wrap:wrap;gap:6px;pointer-events:none}
.tb .grp{display:flex;gap:2px;background:rgba(21,23,27,.85);border:1px solid #2f333a;border-radius:9px;padding:3px;pointer-events:auto}
.tb button{background:none;border:0;color:#cfd3da;font-size:12px;padding:5px 9px;border-radius:6px;cursor:pointer;white-space:nowrap}
.tb button:hover{background:#2a2e35}.tb button.on{background:#e9e9ea;color:#15171b}
.tb button.add{background:#3d6bff;color:#fff;font-weight:600}.tb button.add:hover{background:#5480ff}
.tb button kbd{font-family:inherit;font-size:10px;opacity:.55;margin-left:4px}
.hint{position:absolute;left:12px;bottom:10px;color:#7e8693;font-size:11px;pointer-events:none;line-height:1.5}
.busy{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;color:#cfd3da;font-size:14px;background:rgba(16,18,21,.6)}
.busy.hidden{display:none}
.ins{border-left:1px solid #25282e;overflow:auto;overflow-x:hidden;padding:14px;display:flex;flex-direction:column;gap:14px;font-size:13px}
.ins h3{margin:0;font-size:15px;overflow-wrap:anywhere}.ins .sub{color:#8b93a1;font-size:12px;margin-top:3px}
.ins .lbl{color:#aeb4be;font-size:12px;margin-bottom:6px}
.sec{border-top:1px solid #25282e;padding-top:12px;display:flex;flex-direction:column;gap:12px}
.trio{display:grid;grid-template-columns:repeat(3,1fr);gap:6px}
.trio label{display:flex;align-items:center;gap:5px;background:#1d2025;border:1px solid #2f333a;border-radius:8px;padding:0 6px}
.trio label b{font-size:11px;width:9px}
.trio input,.one input{width:100%;min-width:0;background:none;border:0;color:#e9e9ea;font:inherit;font-size:12px;padding:6px 0;outline:none}
.one{display:flex;align-items:center;gap:6px;background:#1d2025;border:1px solid #2f333a;border-radius:8px;padding:0 8px;width:110px}
.one span{color:#8b93a1;font-size:12px}
.btns{display:flex;flex-wrap:wrap;gap:6px}
.outf{display:flex;flex-direction:column;gap:6px;min-width:0}.outf .row{display:flex;gap:6px;align-items:center;min-width:0}
.outf input[type=text]{flex:1 1 0;width:0;min-width:0;background:#15181c;border:1px solid #33373f;border-radius:8px;color:#e9e9ea;padding:6px 8px;font:12px inherit}
.outf .it{display:flex;flex-wrap:wrap;align-items:center;gap:6px;background:#1b1e23;border:1px solid #2a2e35;border-radius:8px;padding:7px 8px 7px 10px}
.outf .it .nm{flex:1 0 100%;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:12px}.outf .it .nm small{display:block;color:#7d8592;font-size:11px}
.outf .it button{padding:4px 10px;font-size:12px}.outf .it button:last-child{margin-left:auto}.outf .it.cur{border-color:#646b77}
.ins button,.edf button{background:#23272d;color:#e9e9ea;border:1px solid #33373f;border-radius:8px;padding:7px 11px;font-size:12px;cursor:pointer}
.ins button:hover,.edf button:hover{background:#2b3038}
.ins button.big{background:#3d6bff;border:0;color:#fff;font-weight:600;padding:10px 12px;font-size:13px}.ins button.big:hover{background:#5480ff}
.ins button.warn{color:#f3a3a3}
.ins select{background:#1d2025;color:#e9e9ea;border:1px solid #2f333a;border-radius:8px;padding:6px 8px;font:inherit;font-size:12px}
.ins .note{color:#8b93a1;font-size:12px;line-height:1.5}
.ins .empty{color:#8b93a1;line-height:1.6}
.ins kbd,.hint kbd{background:#23272d;border:1px solid #33373f;border-radius:4px;padding:0 4px;font-size:11px;font-family:inherit;color:#cfd3da}
.ins details summary{cursor:pointer;color:#aeb4be;font-size:12px}
.ins details[open] .btns{margin-top:8px;flex-direction:column}
.chips{display:flex;flex-wrap:wrap;gap:6px}
.chip{border:1px solid #2f333a;border-radius:8px;padding:6px 10px;font-size:12px;cursor:pointer;background:#1b1e23;color:#e9e9ea}
.chip:hover{background:#22262c}.chip.on{background:#2c3037;border-color:#646b77}
.kb{display:flex;flex-direction:column;gap:2px}.kb h4{margin:10px 0 4px;font-size:12px;color:#aeb4be;font-weight:600}
.kbr{display:grid;grid-template-columns:1fr auto 22px;align-items:center;gap:6px;padding:2px 0}.kbr .lb{font-size:12px;color:#e0e2e6}.kbr .lb small{display:block;color:#7d8592;font-size:11px}
.kbr .key{min-width:84px;text-align:center;border:1px solid #33373f;border-radius:6px;background:#1b1e23;color:#e9e9ea;padding:4px 8px;font:12px inherit;cursor:pointer}
.kbr .key:hover{border-color:#646b77}.kbr .key.wait{border-color:#8ab4ff;color:#8ab4ff}.kbr .key.none{color:#6b7280}.kbr .key.mod{border-color:#646b77;background:#262a31}
.kbr .rs{border:0;background:none;color:#7d8592;cursor:pointer;font-size:13px;padding:0}.kbr .rs:hover{color:#e9e9ea}.kbr .rs[hidden]{display:block;visibility:hidden}
.kbw{grid-column:1/-1;font-size:11px;color:#f0c674;line-height:1.4}.kbw.bad{color:#f3a3a3}
.kbc{display:grid;grid-template-columns:1fr auto 22px;gap:6px;align-items:center;padding:3px 0}.kbc select{background:#1b1e23;color:#e9e9ea;border:1px solid #33373f;border-radius:6px;padding:4px;font:12px inherit;min-width:0}
.sl{display:flex;flex-direction:column;gap:4px}.sl .top{display:flex;justify-content:space-between;color:#aeb4be;font-size:12px}
.sl input[type=range]{width:100%;accent-color:#e9e9ea}
.swatches{display:flex;gap:6px;align-items:center;flex-wrap:wrap}
.swc{width:22px;height:22px;border-radius:6px;border:2px solid transparent;cursor:pointer}.swc.on{border-color:#fff}
.ins input[type=color]{width:30px;height:24px;border:0;background:none;padding:0;cursor:pointer}
.edf{display:flex;align-items:center;gap:12px;padding:10px 18px;border-top:1px solid #25282e;font-size:12px;color:#aeb4be}
.edf .sp{flex:1}.edf .primary{background:#eceef2;color:#15171b;font-weight:700;padding:9px 16px;border:0}
.edf .err{color:#f19999}
.wd{display:flex;flex-direction:column;gap:6px}
.wdh{display:flex;align-items:center;justify-content:space-between;font-size:12px;color:#cfd3da;font-weight:600}
.ins .wdh button.lnk{background:none;border:0;color:#8fb0ff;padding:2px 4px;font-weight:500}
.wdt{display:flex;gap:6px;overflow-x:auto;padding-bottom:2px}
.ins button.wtile{position:relative;flex:none;width:70px;padding:4px;display:flex;flex-direction:column;gap:3px;align-items:stretch;background:#1b1e23;border:2px solid #2f333a;border-radius:9px}
.ins button.wtile.on{border-color:#4fbf7a;background:#1f2a23}
.wtile img{width:100%;aspect-ratio:1;object-fit:cover;border-radius:5px;background:#2a2e35;display:block}
.wtile span{font-size:10.5px;color:#cfd3da;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;text-align:center}
.wtile i{position:absolute;top:2px;right:2px;font-style:normal;background:rgba(10,11,14,.8);color:#f3a3a3;border-radius:5px;padding:0 5px;font-size:12px;line-height:16px;display:none}
.wtile:hover i,.wtile i.sure{display:block}.wtile i.sure{font-size:10px}
.wtile.on::after{content:'✓';position:absolute;top:2px;left:4px;color:#4fbf7a;font-size:12px;font-weight:700}
.tabs{display:flex;gap:4px;margin-left:10px;background:#1b1e23;border:1px solid #2a2e35;border-radius:10px;padding:3px}
.tabs button{background:none;border:0;color:#aeb4be;font-size:13px;padding:7px 16px;border-radius:7px;cursor:pointer;font-weight:500}
.tabs button:hover{background:#23272d;color:#e9e9ea}.tabs button.on{background:#e9e9ea;color:#15171b;font-weight:600}
.edb.hidden,.edp.hidden{display:none}
.ins.edp{border-left:0;display:block;padding:20px 26px;min-height:0;overflow:auto}
.pgrid{display:grid;grid-template-columns:repeat(auto-fit,minmax(380px,1fr));gap:18px;align-items:start;max-width:1250px;margin:0 auto}
.pcols{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:18px;align-items:start;max-width:1250px;margin:0 auto}.pcol{display:flex;flex-direction:column;gap:18px;min-width:0}
@media (max-width:900px){.pcols{grid-template-columns:minmax(0,1fr)}}
.card{background:#1a1d22;border:1px solid #2a2e35;border-radius:12px;padding:16px 18px;display:flex;flex-direction:column;gap:10px}
.card>h3{margin:0;font-size:15px}.card>.sub{margin-top:-6px}
`;

let root, $, api, gl = null, ui = {};
const ed = { open: false, items: [], sel: null, mode: 'move', axis: null, undo: [], redo: [], hover: null, building: false, busy: false, accVisible: new Map(), look: null, wardrobe: [] };
const cam = { yaw: 0.55, pitch: 0.12, dist: 3.9, target: [0, 1.05, 0] }; // target in game space
const FOV = 0.7;

/* ------------------------------------------------------------------ setup */
function init() {
  const host = document.getElementById('resauce');
  if (!window.SSModUI || !window.SSModUI.api || !host || !window.SSModCore || !window.SSModRiderModels) return setTimeout(init, 200);
  api = window.SSModUI.api; root = host.shadowRoot; $ = s => root.querySelector(s);
  const st = document.createElement('style'); st.textContent = CSS; root.appendChild(st);
  const wrap = document.createElement('div');
  wrap.innerHTML = `
  <div class="edo hidden" id="edo"><div class="edw">
    <div class="edh"><div class="t">ReSauce<span class="v">v${api.version}</span></div>
      <div class="tabs" id="edTabs"><button data-t="clothes">Clothes</button><button data-t="weather">Weather</button><button data-t="settings">Settings</button></div>
      <label class="sw2" title="Turn all your mods on or off"><input type="checkbox" id="edOn"><i></i><span>Mods on</span></label>
      <button class="x" id="edClose" title="Close (changes are saved)">×</button></div>
    <div class="edb">
      <div class="out" id="edOut"></div>
      <div class="vp" id="edVp">
        <canvas class="gl" id="edGl"></canvas><canvas class="ov" id="edOv"></canvas>
        <div class="tb">
          <div class="grp" id="edModes"><button data-m="move" title="Move (G)">✥ Move<kbd>G</kbd></button><button data-m="rotate" title="Rotate (R)">⟳ Rotate<kbd>R</kbd></button><button data-m="scale" title="Scale (S)">⤢ Scale<kbd>S</kbd></button></div>
          <div class="grp" id="edAxes"><button data-a="" title="Move freely">Free</button><button data-a="x" title="${AXNAME.x} (X)">X</button><button data-a="y" title="${AXNAME.y} (Y)">Y</button><button data-a="z" title="${AXNAME.z} (Z)">Z</button></div>
          <div class="grp" id="edViews"><button data-v="front" title="Front view (1)">Front</button><button data-v="side" title="Side view (3)">Side</button><button data-v="back" title="Back view">Back</button><button data-v="top" title="Top view (7)">Top</button><button data-v="focus" title="Zoom to the selected item (F)">Focus</button></div>
          <div class="grp"><button id="edUndo" title="Undo (Ctrl+Z)">↶</button><button id="edRedo" title="Redo (Ctrl+Y)">↷</button></div>
        </div>
        <div class="hint">drag to turn the view · right-drag to pan · scroll to zoom · click to select · drag the selected item to move it · <kbd>Ctrl</kbd> snaps</div>
        <div class="busy hidden" id="edBusy">Loading your rider…</div>
      </div>
      <div class="ins" id="edIns"></div>
    </div>
    <div class="ins edp hidden" id="edPage"></div>
    <div class="edf"><span id="edStatus"></span><span class="sp"></span><button class="primary" id="edApply">⟳ Apply &amp; reload game</button></div>
  </div></div>
  <input type="file" id="edFile" multiple hidden><input type="file" id="edPartFile" multiple hidden><input type="file" id="edFullFile" multiple hidden>
  <input type="file" id="edTexFile" accept="image/*" hidden><input type="file" id="edImpFile" accept=".json,.ssmod" hidden><input type="file" id="edWardFile" accept="image/*" multiple hidden>`;
  while (wrap.firstElementChild) root.appendChild(wrap.firstElementChild);
  $('#edClose').onclick = closeEditor;
  root.querySelectorAll('#edTabs button').forEach(b => b.onclick = () => setTab(b.dataset.t));
  ed.tab = 'clothes'; root.querySelector('#edTabs button[data-t="clothes"]').classList.add('on');
  $('#edApply').onclick = () => run('Building…', async () => { await flushSave(); await api.applyAndReload(m => status(m)); });
  $('#edOn').onchange = e => run(null, async () => { await api.setEnabled(e.target.checked); status(e.target.checked ? 'Mods on. Press "Apply & reload game".' : 'Mods off. Press "Apply & reload game" for the normal game.'); });
  root.querySelectorAll('#edModes button').forEach(b => b.onclick = () => setMode(b.dataset.m));
  root.querySelectorAll('#edAxes button').forEach(b => b.onclick = () => setAxis(b.dataset.a || null));
  root.querySelectorAll('#edViews button').forEach(b => b.onclick = () => setView(b.dataset.v));
  $('#edUndo').onclick = undo; $('#edRedo').onclick = redo;
  const files = e => { const f = [...e.target.files]; e.target.value = ''; return f; };
  $('#edFile').onchange = e => { const f = files(e); if (f.length) addModel(f); };
  $('#edPartFile').onchange = e => { const f = files(e), pid = $('#edPartFile').dataset.pid; if (f.length && pid) replacePart(pid, f); };
  $('#edFullFile').onchange = e => { const f = files(e); if (f.length) replaceWhole(f); };
  $('#edTexFile').onchange = e => { const f = files(e)[0]; if (f) setTexture(f); };
  $('#edImpFile').onchange = e => { const f = files(e)[0]; if (f) run('Importing…', async () => { await api.importPack(f); ed.accVisible.clear(); await buildItems(); status('Pack imported. Press "Apply & reload game".'); }); };
  $('#edWardFile').onchange = e => { const f = files(e), gear = $('#edWardFile').dataset.gear; if (f.length && gear) addDesignFiles(gear, f); };
  window.addEventListener('ssm-wardrobe', () => { if (ed.open) clearTimeout(wardT), wardT = setTimeout(refreshWardrobe, 250); });
  const vp = $('#edVp');
  vp.addEventListener('dragover', e => { e.preventDefault(); vp.classList.add('over'); });
  vp.addEventListener('dragleave', e => { if (e.target === vp || !vp.contains(e.relatedTarget)) vp.classList.remove('over'); });
  vp.addEventListener('drop', e => { e.preventDefault(); vp.classList.remove('over'); const p = api.gatherFiles(e.dataTransfer); p.then(f => { if (f.length) addModel(f); }); });
  window.SSModUI.openEditor = openEditor;
  window.addEventListener('keydown', onKey, true); window.addEventListener('keyup', onKey, true);
  // the game just loaded (part of) your outfit: repaint
  let lookT = 0; window.addEventListener('ssm-look', () => { if (!ed.open) return; clearTimeout(lookT); lookT = setTimeout(() => buildItems(), 1200); });
}

async function openEditor() {
  $('#edo').classList.remove('hidden'); ed.open = true;
  if (!gl) setupGL();
  setMode(ed.mode); setAxis(ed.axis);
  const r = await api.loadRecipe(); $('#edOn').checked = r.enabled !== false;
  await buildItems();
  resize(); draw();
  if (ed.tab && ed.tab !== 'clothes') renderPage(ed.tab);
}
async function closeEditor() { ed.open = false; endDrag(true); $('#edo').classList.add('hidden'); await flushSave(); }
function status(msg, err) { const s = $('#edStatus'); s.textContent = msg || ''; s.className = err ? 'err' : ''; }
async function run(label, fn) {
  if (ed.busy) return; ed.busy = true; if (label) status(label);
  try { await fn(); } catch (e) { console.error('[ReSauce]', e); status(e.message || String(e), true); }
  finally { ed.busy = false; }
}

/* ------------------------------------------------------------------ items */
let baseCache = null, baseFrom = null;
// the rider's parts as plain meshes: bundled (rider-models.js) or, in the shared build, read from the game's own data
function baseMeshes() {
  const M = window.SSModRiderModels;
  if (M.parts) {
    if (baseCache) return baseCache;
    const bytes = s => { const b = atob(s), u = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); return u.buffer; };
    baseCache = {};
    for (const id of M.order) {
      const m = M.parts[id];
      baseCache[id] = { n: m.n, positions: new Float32Array(bytes(m.p)), normals: new Float32Array(bytes(m.nr)), uvs: new Float32Array(bytes(m.uv)), indices: Uint32Array.from(new Uint16Array(bytes(m.i))) };
    }
    return baseCache;
  }
  const A = ed.A; if (!A) return {};
  if (baseCache && baseFrom === A) return baseCache;
  baseCache = {}; baseFrom = A;
  for (const id of M.order) {
    const part = A.parts.find(p => p.id === id); if (!part) continue;
    try {
      const d = C().decodeMesh(part.mesh), idx = [];
      for (const g of d.groups) { const I = g.indices || g; for (let i = 0; i < I.length; i++) idx.push(I[i]); }
      baseCache[id] = { n: d.count, positions: d.positions, normals: d.normals || new Float32Array(d.count * 3), uvs: d.uvs || new Float32Array(d.count * 2), indices: Uint32Array.from(idx) };
    } catch (e) { /* leave it out */ }
  }
  return baseCache;
}
// the outfit textures the game showed you last (signed-in or preset outfit), as canvases by part name
let lookKey = null, lookCanvases = {};
async function loadLook() {
  const look = await api.getLook().catch(() => null); ed.look = look;
  const key = look ? look.pack + '|' + look.time : '';
  if (key !== lookKey) {
    lookKey = key; lookCanvases = {};
    for (const [g, v] of Object.entries((look && look.parts) || {})) {
      try { lookCanvases[g] = await pngCanvas(v.png); } catch (e) { /* skip */ }
    }
  }
  // designs you wear from your wardrobe show instead of the game's texture
  ed.wardrobe = await api.getWardrobe().catch(() => []);
  const r = api.recipe() || {}, out = Object.assign({}, lookCanvases);
  if (r.enabled !== false) for (const [g, id] of Object.entries(r.wear || {})) {
    if (!wearCanvases.has(id)) { const f = await api.getFile(id).catch(() => null); wearCanvases.set(id, f ? await pngCanvas(f.data).catch(() => null) : null); }
    if (wearCanvases.get(id)) out[g] = wearCanvases.get(id);
  }
  return out;
}
const wearCanvases = new Map();
async function pngCanvas(buf) { const bm = await createImageBitmap(new Blob([buf], { type: 'image/png' })); const cv = new OffscreenCanvas(bm.width, bm.height); cv.getContext('2d').drawImage(bm, 0, 0); return cv; }
function meshFromGeo(geo, entries) {
  const nV = geo.positions.length / 3, uv = geo.uvs ? Float32Array.from(geo.uvs) : new Float32Array(nV * 2);
  let canvas = null; if (entries && entries.length) { try { canvas = C().packAtlas(entries, uv); } catch (e) { console.warn('[ReSauce] texture', e); } }
  const groups = geo.groups || [], n = groups.reduce((a, g) => a + (g.indices || g).length, 0), I = new Uint32Array(n);
  let k = 0; for (const g of groups) { const src = g.indices || g; I.set(src, k); k += src.length; }
  return { mesh: { positions: geo.positions, normals: geo.normals || new Float32Array(nV * 3), uvs: uv, indices: I, pivot: geo.pivot || null }, canvas };
}
// head gear the hood goes over (what your rider shows: beanie, helmet, goggle strap, dreads)
const HOOD_OVER = ['helmet', 'beanie', 'goggles_strap', 'beaniteWithDreads'];
function hoodOver(r) {
  const shown = (r.editor && Array.isArray(r.editor.visible) && r.editor.visible) || (ed.look && ed.look.worn) || ['beanie'];
  return shown.filter(g => HOOD_OVER.includes(g) && !((r.parts || {})[g] && r.parts[g].mode === 'hide'));
}
const sigOf = r => JSON.stringify([r.skis, r.filler && [r.filler.width, r.filler.color, r.filler.match], Object.entries(r.parts || {}).filter(([, s]) => s.mode === 'replace' || s.mode === 'generated' || s.params).map(([k, s]) => [k, s.mode, s.model, s.texture, s.item, s.params, s.cfg]), (r.accessories || []).map(a => [a.model, a.texture, a.bone, a.cfg, a.bend, a.over, a.belt, a.lower, a.model])]);
const isCustomSlot = s => s && (s.mode === 'replace' || s.mode === 'generated');
// Build (or rebuild) one item's mesh + texture
async function fillItem(it, A, r, looks) {
  const base = baseMeshes();
  it.error = null; it.custom = null; it.bbox = null;
  if (it.kind === 'part' && it.pid === 'hoodie') {   // the hood fits over whatever head gear your rider shows now
    const hs = r.parts && r.parts.hoodie && r.parts.hoodie.params && r.parts.hoodie.params.hood;
    if (hs) { const w = hoodOver(r), cur = hs === true ? null : hs.over; if (JSON.stringify(w) !== JSON.stringify(cur || [])) { r.parts.hoodie.params.hood = Object.assign({}, hs === true ? {} : hs, { over: w }); scheduleSave(); } }
  }
  if (it.kind === 'filler') {
    if (!A) { it.mesh = null; it.error = 'shows up once the game page has loaded'; return; }
    try { const b = C().buildFillerGeo(A, r.filler || { width: 1 }, r.parts || {}, looks.pants || null); Object.assign(it, meshFromGeo(b.geo, b.entries)); }
    catch (e) { it.mesh = null; it.error = e.message; return; }
  } else if (it.kind === 'acc') {
    const acc = r.accessories[it.index]; it.label = acc.name || 'Accessory ' + (it.index + 1);
    it.custom = 'on ' + ((BONES.find(b => b[0] === (acc.bone || 'back')) || [0, 'back'])[1]).toLowerCase();
    if (!A) { it.mesh = null; it.error = 'shows up once the game page has loaded'; return; }
    try { const b = await C().buildAccGeo(A, C().accessoryHost(A), acc, api.getFile, r.parts || {}); Object.assign(it, meshFromGeo(b.geo, b.entries)); }
    catch (e) { it.mesh = null; it.error = e.message; return; }
  } else {
    const id = it.pid, part = A && A.parts.find(p => p.id === id), look = looks[id] || looks[GEAR_OF_PART[id]];
    let slot = r.parts[id];
    if (r.skis && Object.keys(r.skis).length && /^(left|right)_ski$/.test(id) && !isCustomSlot(slot) && !(slot && slot.mode === 'hide'))
      slot = Object.assign({}, slot || { mode: 'original' }, { params: Object.assign({}, slot && slot.params, { ski: r.skis }) });
    try {
      if (A && part && (!base[id] || isCustomSlot(slot) || (slot && slot.params && Object.keys(slot.params).length))) {
        const b = await C().buildSlotGeo(A, part, slot && slot.mode !== 'hide' ? slot : null, api.getFile);
        const entries = b.entries.map(e => e.original && look ? Object.assign({}, e, { src: look }) : e);   // your outfit's texture
        Object.assign(it, meshFromGeo(b.geo, entries));
        if (slot && slot.mode === 'replace') it.custom = ((r.files || {})[slot.model] || {}).name || 'your model';
      } else if (!base[id]) { it.mesh = null; it.error = 'shows up once the game page has loaded'; return; }
      else {
        const m = base[id]; let uvs = m.uvs, canvas = look || null;
        if (A && part) {
          try {
            const d = C().decodeMesh(part.mesh); if (d.count === m.n && d.uvs) uvs = d.uvs;   // same mesh: use the game's own UVs
            if (!canvas) { const lk = C().partTexture(A, part); canvas = lk && lk.tex ? C().texToCanvas(lk.tex) : null; }
          } catch (e) { /* plain colour */ }
        }
        it.mesh = { positions: m.positions, normals: m.normals, uvs, indices: m.indices }; it.canvas = canvas;
        if (isCustomSlot(slot)) it.error = 'your model shows up once the game page has loaded';
      }
    } catch (e) {
      it.error = e.message; const m = base[id];
      it.mesh = m ? { positions: m.positions, normals: m.normals, uvs: m.uvs, indices: m.indices } : null; it.canvas = null;
    }
  }
  if (it.mesh) it.pivot = it.mesh.pivot || C().xfPivot(it.mesh.positions);   // (a hood doesn't move the hoodie's centre)
}
let analysisWarn = '';
async function getA() {
  try { const A = await api.ensureAnalysis(); analysisWarn = ''; ed.A = A; return A; }
  catch (e) { analysisWarn = 'The game hasn\'t loaded yet, so parts show plain colours and your added models are hidden. Wait for the Shredsauce page to load, then reopen this.'; return null; }
}
function shownParts(r) {
  const vis = defaultVisible(r), tw = (r.editor && r.editor.tweak) || {};
  for (const [pid, on] of Object.entries(tw)) { const i = vis.indexOf(pid); if (on && i < 0) vis.push(pid); if (!on && i >= 0) vis.splice(i, 1); }
  return vis;
}
function defaultVisible(r) {
  const have = id => baseMeshes()[id] || (ed.A && ed.A.parts.some(p => p.id === id));
  let worn = ed.look && ed.look.worn && [].concat(...ed.look.worn.map(g => GEAR_PARTS[g] || [g])).filter(have);
  if (worn && worn.length && !ed.look.worn.includes('gloves') && have('body_hands')) worn.push('body_hands');   // (no gloves: bare hands)
  const vis = worn && worn.length ? [...new Set(['body_head', 'eyes', ...worn])] : DEFAULT_VISIBLE.slice();
  for (const [id, s] of Object.entries(r.parts || {})) if (s.mode !== 'hide' && !vis.includes(id)) vis.push(id);
  return vis;
}
async function buildItems() {
  if (ed.building) return; ed.building = true; $('#edBusy').classList.remove('hidden');
  try {
    const r = await api.loadRecipe(), A = await getA(), looks = await loadLook();
    r.editor = r.editor || {};
    // what shows = the gear your rider wears in the game, plus any part you showed or hid yourself (eye buttons)
    if (r.editor.manual) { delete r.editor.manual; r.editor.tweak = {}; }   // (old saved lists didn't follow your gear: start from your gear again)
    r.editor.visible = shownParts(r);
    const order = ALL_PARTS.filter(id => baseMeshes()[id] || (A && A.parts.some(p => p.id === id)) || window.SSModRiderModels.order.includes(id)), items = [];
    const extra = Object.keys(r.parts || {}).filter(id => !order.includes(id) && A && A.parts.some(p => p.id === id));
    for (const id of order.concat(extra)) {
      const it = { key: 'part:' + id, kind: 'part', pid: id, label: NAMES[id] || id.replace(/_/g, ' '), color: COLORS[id] || [0.6, 0.6, 0.65] };
      await fillItem(it, A, r, looks); if (it.mesh || it.error) items.push(it);
    }
    { const it = { key: 'filler', kind: 'filler', label: 'Waist gap filler', color: [0.04, 0.04, 0.045] }; await fillItem(it, A, r, looks); items.push(it); }
    for (let i = 0; i < (r.accessories || []).length; i++) {
      const it = { key: 'acc:' + i, kind: 'acc', index: i, color: [0.75, 0.6, 0.4] };
      await fillItem(it, A, r, looks); items.push(it);
    }
    for (const it of ed.items) freeGL(it);
    ed.items = items; ed.sig = sigOf(r);
    for (const it of items) if (it.mesh) uploadGL(it);
    if (ed.sel && !items.some(i => i.key === ed.sel)) ed.sel = null;
    renderOutliner(); renderInspector();
    const n = Object.keys(lookCanvases).length;
    status(analysisWarn || (ed.look ? 'Showing the outfit your rider wears in the game' + (n ? ' (' + n + ' custom texture' + (n > 1 ? 's' : '') + ')' : '') + '. Changes save automatically.'
      : 'Showing the default outfit. Press Play once (signed in) and it will show your own. Changes save automatically.'), !!analysisWarn);
  } catch (e) { console.error(e); status('Couldn\'t load your rider: ' + e.message, true); }
  finally { ed.building = false; $('#edBusy').classList.add('hidden'); draw(); }
}
async function rebuildItem(it) {
  const r = api.recipe(), A = await getA(), looks = await loadLook();
  freeGL(it); await fillItem(it, A, r, looks); if (it.mesh) uploadGL(it);
  ed.sig = sigOf(r); renderOutliner(); draw();
}
function refreshFiller(it) {
  if (it && it.kind === 'part' && (it.pid === 'pants' || it.pid === 'tshirt' || it.pid === 'hoodie') && api.recipe().filler) { const f = itemByKey('filler'); if (f) rebuildItem(f); }
}
let rebuildT = 0;
function scheduleRebuild(it) { clearTimeout(rebuildT); rebuildT = setTimeout(() => rebuildItem(it), 120); }

const itemByKey = k => ed.items.find(i => i.key === k);
const selItem = () => ed.sel ? itemByKey(ed.sel) : null;
function isVisible(it) {
  if (!it.mesh) return false;
  if (it.kind === 'acc') return ed.accVisible.get(it.index) !== false;
  if (it.kind === 'filler') return !!api.recipe().filler && ed.accVisible.get('filler') !== false;
  return (api.recipe().editor.visible || []).includes(it.pid);
}
function setVisible(it, v) {
  if (it.kind === 'acc') ed.accVisible.set(it.index, v);
  else if (it.kind === 'filler') ed.accVisible.set('filler', v);
  else { const r = api.recipe(), e = r.editor, tw = e.tweak = e.tweak || {}, byGear = defaultVisible(r).includes(it.pid);
    if (v === byGear) delete tw[it.pid]; else tw[it.pid] = v;   // (remembered as a change from the gear you wear)
    e.visible = shownParts(r); scheduleSave();
  }
  renderOutliner(); draw();
}
function ownerOf(it) { const r = api.recipe(); return it.kind === 'filler' ? r.filler : it.kind === 'acc' ? r.accessories[it.index] : r.parts[it.pid]; }
function getXf(it) {
  const o = ownerOf(it), x = o && o.xf;
  return { t: (x && x.t ? x.t : [0, 0, 0]).slice(), r: (x && x.r ? x.r : [0, 0, 0]).slice(), s: x && x.s !== undefined ? x.s : 1 };
}
function setXf(it, xf) {
  const r = api.recipe(); r.enabled = true;
  const clean = { t: xf.t.map(v => +v.toFixed(5)), r: xf.r.map(v => +(((v + 540) % 360) - 180).toFixed(3)), s: +Math.max(0.01, xf.s).toFixed(5) };
  const ident = C().isIdentityXf(clean);
  if (it.kind === 'acc') { const a = r.accessories[it.index]; if (!a) return; if (ident) delete a.xf; else a.xf = clean; return; }
  if (it.kind === 'filler') { if (!r.filler) return; if (ident) delete r.filler.xf; else r.filler.xf = clean; return; }
  let s = r.parts[it.pid];
  if (!s) { if (ident) return; s = r.parts[it.pid] = { mode: 'original' }; }
  if (ident) { delete s.xf; if (s.mode === 'original') delete r.parts[it.pid]; } else s.xf = clean;
}
const hiddenInGame = it => it.kind === 'part' && (api.recipe().parts[it.pid] || {}).mode === 'hide';
const isMoved = it => { const o = ownerOf(it); return !!(o && o.xf && !C().isIdentityXf(o.xf)); };

/* ------------------------------------------------------------------ undo / save */
// everything that makes up the rider's outfit (reset and undo use this list)
const OUTFIT_KEYS = ['parts', 'accessories', 'filler', 'skis', 'wear', 'editor'];
const outfitOf = r => { const o = {}; for (const k of OUTFIT_KEYS) if (r[k] !== undefined && r[k] !== null) o[k] = JSON.parse(JSON.stringify(r[k])); return o; };
const snap = () => JSON.stringify(outfitOf(api.recipe()));
function pushUndo() { ed.undo.push(snap()); if (ed.undo.length > 100) ed.undo.shift(); ed.redo.length = 0; }
async function restore(s) {
  const r = api.recipe(), o = JSON.parse(s), looks = JSON.stringify([r.wear, r.editor]);
  putOutfit(r, o);
  scheduleSave();
  if (sigOf(r) !== ed.sig || looks !== JSON.stringify([r.wear, r.editor])) await buildItems(); else { renderOutliner(); renderInspector(); draw(); }
}
function putOutfit(r, o) {
  for (const k of OUTFIT_KEYS) { if (o[k] !== undefined && o[k] !== null) r[k] = JSON.parse(JSON.stringify(o[k])); else delete r[k]; }
  r.parts = r.parts || {}; r.accessories = r.accessories || [];
}
async function wearOutfit(o, label) {
  pushUndo(); const r = api.recipe(); putOutfit(r, o.data || {}); r.enabled = true; $('#edOn').checked = true;
  ed.sel = null; ed.accVisible.clear(); await flushSave(); await buildItems(); renderInspector();
  status(label + ' Press "Apply & reload game" to see it in the game. Ctrl+Z undoes it.');
}
function undo() { if (!ed.undo.length) return status('Nothing to undo.'); ed.redo.push(snap()); restore(ed.undo.pop()); status('Undone.'); }
function redo() { if (!ed.redo.length) return status('Nothing to redo.'); ed.undo.push(snap()); restore(ed.redo.pop()); status('Redone.'); }
let saveT = 0;
function scheduleSave() { clearTimeout(saveT); saveT = setTimeout(() => { saveT = 0; api.saveRecipe().then(() => status('Saved. Press "Apply & reload game" to see it in the game.')); }, 300); }
async function flushSave() { if (saveT) { clearTimeout(saveT); saveT = 0; } await api.saveRecipe(); }

/* ------------------------------------------------------------------ list */
function renderOutliner() {
  const out = $('#edOut'); out.innerHTML = '';
  const fillerOn = !!api.recipe().filler;
  const mine = ed.items.filter(it => it.kind === 'acc' || (it.kind === 'filler' && fillerOn) || it.custom || isMoved(it) || hiddenInGame(it));
  const rider = ed.items.filter(it => it.kind === 'part' || it.kind === 'filler');
  const section = (title, list, empty) => {
    const h = document.createElement('h4'); h.textContent = title; out.appendChild(h);
    if (!list.length) { const e = document.createElement('div'); e.className = 'row'; e.style.cssText = 'color:#7e8693;cursor:default;font-size:12px'; e.textContent = empty; out.appendChild(e); }
    for (const it of list) {
      const el = document.createElement('div'); el.className = 'row' + (ed.sel === it.key ? ' sel' : '');
      el.innerHTML = '<button class="eye"></button><span class="nm"></span>';
      const eye = el.querySelector('.eye'), vis = isVisible(it);
      eye.textContent = vis ? '👁' : '—'; eye.className = 'eye' + (vis ? '' : ' off'); eye.title = vis ? 'Hide in this view' : 'Show in this view';
      eye.onclick = ev => { ev.stopPropagation(); if (it.mesh) setVisible(it, !vis); };
      el.querySelector('.nm').textContent = it.label;
      const badge = (txt, cls, tip) => { const b = document.createElement('span'); b.className = 'bd ' + (cls || ''); b.textContent = txt; if (tip) b.title = tip; el.appendChild(b); };
      if (it.error) badge('!', 'err', it.error);
      if (it.kind === 'filler') badge(fillerOn ? 'on' : 'off', fillerOn ? '' : 'hid', fillerOn ? 'In the game' : 'Not in the game: click to turn it on');
      else if (hiddenInGame(it)) badge('hidden', 'hid', 'Hidden in the game');
      else if (it.custom && it.kind === 'part') badge('custom', '', it.custom);
      else if (isMoved(it)) badge('moved', '', 'Moved, turned or resized');
      el.onclick = () => { select(it.key); if (!isVisible(it) && it.mesh && (it.kind !== 'filler' || fillerOn)) setVisible(it, true); };
      out.appendChild(el);
    }
  };
  section('Your changes', mine, 'Nothing yet. Add a model, or click a part to change it.');
  section('Rider', rider, '—');
}

/* ------------------------------------------------------------------ side panel */
function el(html) { const d = document.createElement('div'); d.innerHTML = html; return d.firstElementChild; }
function button(parent, txt, title, fn, cls) { const b = document.createElement('button'); b.textContent = txt; if (title) b.title = title; if (cls) b.className = cls; b.onclick = fn; parent.appendChild(b); return b; }
function renderInspector() {
  const ins = $('#edIns'), it = selItem(); ins.innerHTML = '';
  if (!it) return renderHome(ins);
  if (it.kind === 'filler') return renderFiller(ins, it);
  const r = api.recipe(), slot = it.kind === 'part' ? r.parts[it.pid] : null, acc = it.kind === 'acc' ? r.accessories[it.index] : null;
  const head = el('<div><h3></h3><div class="sub"></div></div>');
  head.querySelector('h3').textContent = it.label;
  head.querySelector('.sub').textContent = acc ? 'Added model, ' + it.custom
    : slot && slot.mode === 'replace' ? 'Replaced with ' + it.custom
    : hiddenInGame(it) ? 'Hidden in the game' : 'Game part';
  ins.appendChild(head);
  if (it.error) { const e = el('<div class="note" style="color:#f19999"></div>'); e.textContent = '⚠ ' + it.error; ins.appendChild(e); }
  if (it.mesh) renderTransform(ins, it);

  const sec = el('<div class="sec"></div>'), btns = el('<div class="btns"></div>');
  if (acc) {
    const w = el(`<div><div class="lbl">Follows the rider's</div><select>${BONES.map(([v, t]) => `<option value="${v}">${t}</option>`).join('')}</select></div>`);
    const sel = w.querySelector('select'); sel.value = acc.bone || 'back';
    sel.onchange = () => { pushUndo(); acc.bone = sel.value; scheduleSave(); rebuildItem(it).then(renderInspector); };
    sec.appendChild(w);
    textureButtons(sec, acc, it);
    button(btns, 'Remove', 'Take this model off your rider', () => run(null, async () => { pushUndo(); r.accessories.splice(it.index, 1); ed.sel = null; ed.accVisible.clear(); scheduleSave(); await buildItems(); }), 'warn');
  } else if (slot && slot.mode === 'replace') {
    textureButtons(sec, slot, it);
    button(btns, 'Replace with another model…', 'Pick a different model for this part', () => pickPartModel(it.pid));
    button(btns, 'Use the game\'s part again', 'Remove your model from this part', () => run(null, async () => { pushUndo(); delete r.parts[it.pid]; scheduleSave(); await rebuildItem(it); renderInspector(); }));
  } else {
    if (it.pid === 'hoodie' && !hiddenInGame(it)) {
      const cur = slot && slot.params && slot.params.sleeve || 1;
      slider(sec, 'Sleeve length', 30, 115, 1, Math.round(cur * 100), v => v + '%', v => {
        const s2 = r.parts.hoodie = r.parts.hoodie || { mode: 'original' }; s2.params = Object.assign({}, s2.params, { sleeve: v / 100 });
        if (Math.abs(v - 100) < 0.5) { delete s2.params.sleeve; if (!Object.keys(s2.params).length) delete s2.params; if (s2.mode === 'original' && !s2.xf && !s2.params) delete r.parts.hoodie; }
        r.enabled = true; scheduleSave(); scheduleRebuild(it);
      }, '100% is the hoodie as it comes. Shorter shows your rider\'s forearms; longer covers the hands.', ['short', 'long']);
      lengthSlider(sec, it, 'Hoodie length', 60, 125, '100% is the hoodie as it comes. The bottom moves up or down; the chest and sleeves stay put.');
      const hoodOn = !!(slot && slot.params && slot.params.hood);
      const hw = el('<label class="sw2" style="margin-top:8px" title="Put the hood up: made to fit your rider\'s head and head gear, in your hoodie\'s own colours"><input type="checkbox"><i></i><span>Hood up</span></label>'), hc = hw.querySelector('input');
      hc.checked = hoodOn; sec.appendChild(hw);
      if (hoodOn) {
        const hs0 = slot.params.hood, auto = (hs0.over || []).includes('helmet') ? 2.8 : 1.3, cur = hs0 && Number.isFinite(hs0.fit) ? hs0.fit : auto;
        slider(sec, 'Hood fit', 0, 6, 0.1, cur, v => (+v).toFixed(1) + ' cm', v => {
          const h = r.parts.hoodie.params.hood = Object.assign({}, r.parts.hoodie.params.hood === true ? {} : r.parts.hoodie.params.hood, { fit: Math.round(v * 10) / 10 });
          if (Math.abs(h.fit - auto) < 0.05) delete h.fit;
          r.enabled = true; scheduleSave(); scheduleRebuild(it);
        }, 'How much room between your rider\'s head (or beanie/helmet) and the hood. 0 sits flush against it.', ['flush', 'loose']);
      }
      hc.onchange = () => run(null, async () => {
        pushUndo(); const s2 = r.parts.hoodie = r.parts.hoodie || { mode: 'original' };
        if (hc.checked) s2.params = Object.assign({}, s2.params, { hood: { over: hoodOver(r) } });
        else { if (s2.params) delete s2.params.hood; if (s2.params && !Object.keys(s2.params).length) delete s2.params; if (s2.mode === 'original' && !s2.xf && !s2.params) delete r.parts.hoodie; }
        r.enabled = true; scheduleSave(); await rebuildItem(it); renderInspector();
      });
    }
    if (it.pid === 'pants' && !hiddenInGame(it)) lengthSlider(sec, it, 'Pants length', 65, 110, '100% is the pants as they come. Below the knee gets shorter (bunched over the boots) or longer.');
    if (/^(left|right)_ski$/.test(it.pid) && !hiddenInGame(it)) renderSkis(sec);
    if (WARD_GEARS.some(g => g[0] === it.pid) || ed.wardrobe.some(d => d.gear === it.pid)) wardrobeRow(sec, it.pid, 'Designs');
    button(btns, 'Replace with my model…', 'Swap this part for a 3D model of yours', () => pickPartModel(it.pid));
    const hid = hiddenInGame(it);
    button(btns, hid ? 'Show in game' : 'Hide in game', hid ? 'Show this part on your rider again' : 'Remove this part from your rider', () => {
      pushUndo(); r.enabled = true; if (hid) delete r.parts[it.pid]; else r.parts[it.pid] = { mode: 'hide' };
      scheduleSave(); renderOutliner(); renderInspector(); draw();
    });
  }
  sec.appendChild(btns); ins.appendChild(sec);
}
function renderTransform(ins, it) {
  const xf = getXf(it), sec = el('<div class="sec" style="border:0;padding:0"></div>');
  const trio = (label, vals, step, unit, onSet) => {
    const box = el(`<div><div class="lbl"></div><div class="trio"></div></div>`); box.querySelector('.lbl').textContent = label;
    ['x', 'y', 'z'].forEach((a, i) => {
      const l = el(`<label><b style="color:${AXCOL[a]}">${a.toUpperCase()}</b><input type="number" step="${step}"></label>`);
      const inp = l.querySelector('input'); inp.value = +vals[i].toFixed(1); inp.title = AXNAME[a] + ', ' + unit;
      inp.onchange = () => { const v = parseFloat(inp.value); if (!isFinite(v)) return; pushUndo(); onSet(i, v); scheduleSave(); renderOutliner(); refreshFiller(it); draw(); };
      box.querySelector('.trio').appendChild(l);
    });
    sec.appendChild(box);
  };
  trio('Position (cm, from where it normally sits)', xf.t.map(v => v * 100), 0.5, 'cm', (i, v) => { const x = getXf(it); x.t[i] = v / 100; setXf(it, x); });
  trio('Rotation (degrees)', xf.r, 1, '°', (i, v) => { const x = getXf(it); x.r[i] = v; setXf(it, x); });
  const sc = el('<div><div class="lbl">Size</div><div style="display:flex;gap:8px;align-items:center"><div class="one"><input type="number" step="1" min="1"><span>%</span></div></div></div>');
  const si = sc.querySelector('input'); si.value = +(xf.s * 100).toFixed(1);
  si.onchange = () => { const v = parseFloat(si.value); if (!isFinite(v) || v <= 0) return; pushUndo(); const x = getXf(it); x.s = v / 100; setXf(it, x); scheduleSave(); renderOutliner(); refreshFiller(it); draw(); };
  const row = sc.lastElementChild;
  button(row, 'Reset', 'Put it back where it normally sits', () => {
    pushUndo(); setXf(it, { t: [0, 0, 0], r: [0, 0, 0], s: 1 });
    const o = ownerOf(it), cfg = o && o.cfg, old = cfg && Object.entries(cfg).some(([k, v]) => k === 'size' ? v !== 1 : k !== 'autoFit' && v);
    if (old) { o.cfg = it.kind === 'acc' ? { size: 1 } : {}; scheduleSave(); rebuildItem(it).then(renderInspector); return; }   // older slider settings
    scheduleSave(); renderOutliner(); renderInspector(); draw();
  });
  button(row, 'Focus', 'Zoom to it (F)', () => setView('focus'));
  sec.appendChild(sc); ins.appendChild(sec);
}
// a labelled slider; onInput gets the number. ends: optional [left, right] words under it
function slider(parent, label, min, max, step, value, fmt, onInput, tip, ends) {
  const box = el(`<div class="sl"><div class="top"><span></span><span class="v"></span></div><input type="range" min="${min}" max="${max}" step="${step}"></div>`);
  box.querySelector('span').textContent = label; if (tip) box.title = tip;
  const inp = box.querySelector('input'), v = box.querySelector('.v'); inp.value = value; const show = () => { v.textContent = fmt(+inp.value); }; show();
  if (ends) { const e = el('<div class="top" style="font-size:11px;color:#7e8693"><span></span><span></span></div>'); e.children[0].textContent = ends[0]; e.children[1].textContent = ends[1]; box.appendChild(e); }
  inp.onpointerdown = () => pushUndo(); inp.oninput = () => { show(); onInput(+inp.value); };
  parent.appendChild(box); return inp;
}
let texTarget = null;
function textureButtons(sec, owner, it) {
  const box = el('<div><div class="lbl">Texture</div><div class="btns"></div></div>'), b = box.querySelector('.btns');
  const name = owner.texture && ((api.recipe().files || {})[owner.texture] || {}).name;
  button(b, name ? 'Change image…' : 'Use my own image…', 'Paint this model with an image (.png / .jpg)', () => { texTarget = { owner, it }; $('#edTexFile').click(); });
  if (owner.texture) button(b, 'Use the model\'s own', 'Go back to the texture that came with the model', () => { pushUndo(); delete owner.texture; scheduleSave(); rebuildItem(it).then(renderInspector); });
  if (name) { const n = el('<div class="note"></div>'); n.textContent = 'Using ' + name; box.appendChild(n); }
  sec.appendChild(box);
}
function setTexture(file) {
  const t = texTarget; if (!t) return;
  run('Loading image…', async () => { pushUndo(); t.owner.texture = await api.storeFile(file); scheduleSave(); await rebuildItem(t.it); renderInspector(); status('Texture set: ' + file.name + '. Press "Apply & reload game".'); });
}
const SKI_PRESETS = [
  ['Game\'s ski', null, 'The ski the game comes with'],
  ['Park twin', { length: 176, tipW: 124, waist: 90, tailW: 121, tipLen: 22, tipH: 6, tailLen: 20, tailH: 5.5, camber: 3 }, 'Twin tip for rails and jumps: soft rockered ends, medium width'],
  ['All-mountain', { length: 180, tipW: 134, waist: 98, tailW: 120, tipLen: 26, tipH: 5.5, tailLen: 12, tailH: 3, camber: 4 }, 'Does everything: tip rocker, flatter tail, a bit of camber'],
  ['Powder', { length: 188, tipW: 146, waist: 118, tailW: 134, tipLen: 40, tipH: 8.5, tailLen: 28, tailH: 6, camber: 2 }, 'Wide and long with big rocker so it floats'],
  ['Carver', { length: 168, tipW: 122, waist: 70, tailW: 104, tipLen: 12, tipH: 4, tailLen: 6, tailH: 1.5, camber: 6 }, 'Narrow waist, deep sidecut and camber for tight, grippy turns'],
];
const SKI_KEYS = ['length', 'tipW', 'waist', 'tailW', 'tipLen', 'tipH', 'tailLen', 'tailH', 'camber'];
function renderSkis(sec) {
  const r = api.recipe(), A = ed.A, stock = A && C().skiStock ? C().skiStock(A) : null;
  if (!stock) { const n = el('<div class="note">Ski shape shows up once the game page has loaded.</div>'); sec.appendChild(n); return; }
  const cur = () => Object.assign({}, stock, r.skis || {});
  const box = el('<div><div class="lbl">Ski shape <span style="font-weight:400;color:#7e8693">· both skis</span></div><div class="chips"></div><canvas width="560" height="230" style="width:100%;height:auto;margin:8px 0 2px;background:#15181d;border-radius:8px"></canvas><div class="note" style="margin:0 0 6px"></div></div>');
  const chips = box.querySelector('.chips'), cv = box.querySelector('canvas'), info = box.querySelector('.note');
  sec.appendChild(box);
  const rebuildSkis = () => { clearTimeout(ed.skiT); ed.skiT = setTimeout(() => { for (const k of ['part:left_ski', 'part:right_ski']) { const i2 = itemByKey(k); if (i2) rebuildItem(i2); } }, 140); };
  const save = () => { const c = r.skis || {}; for (const k of Object.keys(c)) if (Math.abs(c[k] - stock[k]) < 1e-6) delete c[k]; if (!Object.keys(c).length) delete r.skis; r.enabled = true; scheduleSave(); rebuildSkis(); sketch(); };
  // the sketch: top view (outline with sidecut) and side view (rocker / camber), exaggerated vertically so you can see it
  const sketch = () => {
    const p = cur(), g = cv.getContext('2d'), W = cv.width, H = cv.height; g.clearRect(0, 0, W, H);
    const L = p.length, half = L / 2, x0 = 30, sx = (W - 60) / L, cs = -half + p.tailLen, ce = half - p.tipLen;
    const width = s => {   // mm, smooth sidecut between tail, waist and tip, rounded ends
      const tipAt = ce + Math.min(p.tipLen * 0.35, 8), tailAt = cs - Math.min(p.tailLen * 0.35, 8);
      if (s >= 0) { if (s <= tipAt) { const t = s / tipAt; return p.waist + (p.tipW - p.waist) * t * t; } const t = (s - tipAt) / (half - tipAt); return p.tipW * Math.sqrt(Math.max(0, 1 - t * t)); }
      if (s >= tailAt) { const t = s / tailAt; return p.waist + (p.tailW - p.waist) * t * t; } const t = (s - tailAt) / (-half - tailAt); return p.tailW * Math.sqrt(Math.max(0, 1 - t * t));
    };
    const hgt = s => { if (s > ce) return p.tipH * Math.pow((s - ce) / p.tipLen, 2.2); if (s < cs) return p.tailH * Math.pow((cs - s) / p.tailLen, 2.2); const x = (s - (cs + ce) / 2) / ((ce - cs) / 2); return p.camber / 10 * (1 - x * x) * (1 - x * x); };
    g.font = '12px system-ui'; g.fillStyle = '#7e8693'; g.fillText('Top', 6, 16); g.fillText('Side', 6, 150);
    g.fillText('tail', x0 - 4, 118); g.fillText('tip', W - 50, 118);
    // top view
    const cy = 64, sy = 0.32; g.beginPath();
    for (let i = 0; i <= 200; i++) { const s = -half + L * i / 200; const y = width(s) / 2 * sy; i ? g.lineTo(x0 + (s + half) * sx, cy - y) : g.moveTo(x0 + (s + half) * sx, cy - y); }
    for (let i = 200; i >= 0; i--) { const s = -half + L * i / 200; g.lineTo(x0 + (s + half) * sx, cy + width(s) / 2 * sy); }
    g.closePath(); g.fillStyle = '#3d6fd8'; g.fill(); g.strokeStyle = '#8fb0ff'; g.lineWidth = 1.5; g.stroke();
    g.fillStyle = '#c9ced6'; g.font = '11px system-ui';
    g.fillText(p.tailW + ' mm', x0 + (p.tailLen) * sx - 10, cy - p.tailW / 2 * sy - 6); g.fillText(p.waist + ' mm', x0 + half * sx - 18, cy - p.waist / 2 * sy - 6); g.fillText(p.tipW + ' mm', x0 + (L - p.tipLen) * sx - 30, cy - p.tipW / 2 * sy - 6);
    // side view (heights ×4 so rocker and camber are visible)
    const maxH = Math.max(p.tipH, p.tailH, p.camber / 10, 1), ex = Math.min(4, 55 / (maxH * sx)), by = 205, vy = ex * sx; g.beginPath();
    for (let i = 0; i <= 200; i++) { const s = -half + L * i / 200, y = by - hgt(s) * vy; i ? g.lineTo(x0 + (s + half) * sx, y) : g.moveTo(x0 + (s + half) * sx, y); }
    g.strokeStyle = '#8fb0ff'; g.lineWidth = 3; g.stroke();
    g.strokeStyle = '#3a3f47'; g.lineWidth = 1; g.beginPath(); g.moveTo(x0, by + 3); g.lineTo(W - 30, by + 3); g.stroke();
    g.fillStyle = '#e2a33b'; g.fillRect(x0 + half * sx - 14, by - 10, 28, 6);   // boot
    g.fillStyle = '#7e8693'; g.fillText(p.length + ' cm', W / 2 - 18, H - 4); g.fillText('side heights ×' + (Math.round(ex * 10) / 10), W - 120, 150);
    // turn radius from the sidecut: R = c² / 8d  (c = edge in contact, d = sidecut depth per edge)
    const c = Math.max(40, p.length - p.tipLen - p.tailLen) / 100, d = ((p.tipW + p.tailW) / 2 - p.waist) / 2 / 1000;
    const R = d > 0.0005 ? c * c / (8 * d) : Infinity;
    info.textContent = (isFinite(R) ? 'Turn radius ≈ ' + Math.round(R) + ' m' + (R < 12 ? ' (tight, carvy)' : R < 21 ? ' (all-round)' : ' (long, stable)') : 'No sidecut: the ski won\'t want to turn') + ' · ' + (p.camber > 0.5 ? p.camber + ' mm camber' : 'flat between the rockers') + '. Looks only: the game\'s physics stay the same.';
  };
  for (const [name, pr, tip] of SKI_PRESETS) {
    const c = el('<button class="chip"></button>'); c.textContent = name; c.title = tip;
    const same = pr ? SKI_KEYS.every(k => Math.abs((cur()[k]) - pr[k]) < 1e-6) : !r.skis;
    c.classList.toggle('on', same);
    c.onclick = () => { pushUndo(); r.skis = pr ? Object.assign({}, pr) : undefined; if (!pr) delete r.skis; save(); renderInspector(); };
    chips.appendChild(c);
  }
  const p = cur(), set = k => v => { r.skis = Object.assign({}, r.skis, { [k]: v }); for (const c of chips.children) c.classList.remove('on'); save(); };
  const grp = t => { const l = el('<div class="lbl" style="margin-top:6px"></div>'); l.textContent = t; sec.appendChild(l); };
  slider(sec, 'Length', 140, 215, 1, p.length, v => v + ' cm', set('length'), 'Tip to tail. Shorter turns quicker and spins easier; longer is more stable at speed. The boot stays where it is.', ['short', 'long']);
  grp('Width (top view)');
  slider(sec, 'Tip width', 90, 175, 1, p.tipW, v => v + ' mm', set('tipW'), 'Widest point near the front.');
  slider(sec, 'Waist', 60, 140, 1, p.waist, v => v + ' mm', set('waist'), 'Under the boot. Narrow = quick edge to edge, wide = floats in powder.');
  slider(sec, 'Tail width', 85, 175, 1, p.tailW, v => v + ' mm', set('tailW'), 'Widest point near the back.');
  grp('Rocker and camber (side view)');
  slider(sec, 'Tip rocker', 4, 55, 1, p.tipLen, v => v + ' cm', set('tipLen'), 'How far back from the tip the ski starts to curve up.', ['short', 'long']);
  slider(sec, 'Tip height', 0, 16, 0.5, p.tipH, v => v + ' cm', set('tipH'), 'How high the tip lifts off the snow.', ['flat', 'high']);
  slider(sec, 'Tail rocker', 3, 50, 1, p.tailLen, v => v + ' cm', set('tailLen'), 'How far forward from the tail the ski starts to curve up.', ['short', 'long']);
  slider(sec, 'Tail height', 0, 16, 0.5, p.tailH, v => v + ' cm', set('tailH'), 'How high the tail lifts. Raise it for a twin tip you can ride backwards.', ['flat', 'high']);
  slider(sec, 'Camber', 0, 10, 0.5, p.camber, v => v + ' mm', set('camber'), 'A slight arch under the boot between the rockers: poppier and grippier. 0 = flat.', ['flat', 'arched']);
  sketch();
}
// length of a game part (hoodie hem, pants cuffs): params.len, 1 = as it comes
function lengthSlider(sec, it, label, lo, hi, tip) {
  const r = api.recipe(), slot = r.parts[it.pid], cur = slot && slot.params && slot.params.len || 1;
  slider(sec, label, lo, hi, 1, Math.round(cur * 100), v => v + '%', v => {
    const s2 = r.parts[it.pid] = r.parts[it.pid] || { mode: 'original' }; s2.params = Object.assign({}, s2.params, { len: v / 100 });
    if (Math.abs(v - 100) < 0.5) { delete s2.params.len; if (!Object.keys(s2.params).length) delete s2.params; if (s2.mode === 'original' && !s2.xf && !s2.params) delete r.parts[it.pid]; }
    r.enabled = true; scheduleSave(); scheduleRebuild(it);
  }, tip, ['short', 'long']);
}
// adjustable pants controls
function renderFiller(ins, it) {
  const r = api.recipe(), on = !!r.filler;
  const head = el('<div><h3>Waist gap filler</h3><div class="sub">A band that covers the gap between your shirt and your pants. It tucks under the bottom of the shirt and the top of the pants, and bends with your rider.</div></div>');
  ins.appendChild(head);
  if (it.error) { const e = el('<div class="note" style="color:#f19999"></div>'); e.textContent = '⚠ ' + it.error; ins.appendChild(e); }
  const sw = el('<label class="sw2"><input type="checkbox"><i></i><span>In the game</span></label>'), cb = sw.querySelector('input'); cb.checked = on;
  cb.onchange = () => { pushUndo(); if (cb.checked) { r.filler = { width: 1 }; r.enabled = true; ed.accVisible.delete('filler'); } else delete r.filler; scheduleSave(); renderOutliner(); renderFiller((ins.innerHTML = '', ins), it); draw(); };
  ins.appendChild(sw);
  if (!on) return;
  const w = Math.round((r.filler.width || 1) * 100);
  const box = el(`<div class="sl"><div class="top"><span>Width</span><span class="v">${w} %</span></div><input type="range" min="70" max="130" step="1" value="${w}"></div>`);
  box.title = 'How far out the band sits. Make it smaller if it shows through your clothes, bigger if you can see a gap at the sides.';
  const inp = box.querySelector('input'), v = box.querySelector('.v');
  inp.onpointerdown = () => pushUndo();
  inp.oninput = () => { r.filler.width = +inp.value / 100; v.textContent = inp.value + ' %'; scheduleSave(); scheduleRebuild(it); };
  ins.appendChild(box);
  // colour: a solid colour, or the pants' own fabric
  const cl = el('<div><div class="lbl">Colour</div><div class="chips"></div></div>'), cc = cl.lastElementChild;
  const setLook = (match, color) => { pushUndo(); if (match) r.filler.match = 'pants'; else delete r.filler.match; if (color) r.filler.color = color; scheduleSave(); scheduleRebuild(it); renderFiller((ins.innerHTML = '', ins), it); };
  const mp = el('<button class="chip">👖 Match pants</button>'); mp.title = 'Use the same fabric as the pants you\'re wearing'; mp.classList.toggle('on', r.filler.match === 'pants'); mp.onclick = () => setLook(true); cc.appendChild(mp);
  const cur = r.filler.match === 'pants' ? null : (r.filler.color || '#0a0a0b');
  for (const [hex, name] of [['#0a0a0b', 'Black'], ['#f2f2f2', 'White'], ['#7a7f86', 'Grey'], ['#1f2a44', 'Navy'], ['#6b4a2e', 'Brown'], ['#b02a2a', 'Red'], ['#2f6b3a', 'Green'], ['#d9c49a', 'Tan']]) {
    const c = el('<button class="chip" style="padding:6px;display:flex;align-items:center"><i style="display:block;width:16px;height:16px;border-radius:4px;border:1px solid #0006"></i></button>');
    c.firstChild.style.background = hex; c.title = name; c.classList.toggle('on', cur && cur.toLowerCase() === hex); c.onclick = () => setLook(false, hex); cc.appendChild(c);
  }
  const pick = el('<label class="chip" style="display:flex;align-items:center;gap:6px;cursor:pointer">Custom <input type="color" style="width:22px;height:18px;border:0;padding:0;background:none;cursor:pointer"></label>'), pi = pick.querySelector('input');
  pi.value = cur || '#0a0a0b'; pick.classList.toggle('on', !!cur && !['#0a0a0b', '#f2f2f2', '#7a7f86', '#1f2a44', '#6b4a2e', '#b02a2a', '#2f6b3a', '#d9c49a'].includes(cur.toLowerCase()));
  pi.oninput = () => { r.filler.color = pi.value; delete r.filler.match; scheduleSave(); scheduleRebuild(it); }; pi.onpointerdown = () => pushUndo(); pi.onchange = () => renderFiller((ins.innerHTML = '', ins), it);
  cc.appendChild(pick); ins.appendChild(cl);
  if (r.filler.match === 'pants') { const mn = el('<div class="note">Uses the pants texture you had on last time you played (or the wardrobe design you\'re wearing). If you change outfits in the game, reload once more to update it.</div>'); ins.appendChild(mn); }
  const note = el('<div class="note">Smaller if it pokes through your clothes, bigger if you can still see a gap at the sides. It only shows where the shirt and pants don\'t cover it.</div>');
  ins.appendChild(note);
  if (it.mesh) renderTransform(ins, it);
}
/* ---- wardrobe: your own textures for the clothes (images you add), one click to wear ---- */
const WARD_GEARS = [['tshirt', 'T-shirt'], ['hoodie', 'Hoodie'], ['shorts', 'Shorts'], ['pants', 'Pants']];
const thumbUrls = new Map(); let wardT = 0;
async function thumbUrl(key, getBuf) {
  if (!thumbUrls.has(key)) thumbUrls.set(key, (async () => { const b = await getBuf(); return b ? URL.createObjectURL(new Blob([b], { type: 'image/png' })) : ''; })().catch(() => ''));
  return thumbUrls.get(key);
}
function wardrobeRow(parent, gear, label) {
  const r = api.recipe(), worn = (r.wear || {})[gear] || null, designs = ed.wardrobe.filter(d => d.gear === gear);
  const row = el('<div class="wd"><div class="wdh"><span></span><button class="lnk">＋ Add image</button></div><div class="wdt"></div></div>');
  row.querySelector('span').textContent = label;
  row.querySelector('.lnk').title = 'Use a 512 × 512 texture image (PNG or JPG) for the ' + label.toLowerCase();
  row.querySelector('.lnk').onclick = () => { const f = $('#edWardFile'); f.dataset.gear = gear; f.click(); };
  const tiles = row.querySelector('.wdt');
  const tile = (name, srcP, on, tip, fn, del) => {
    const t = el('<button class="wtile"><img alt=""><span></span></button>'); t.querySelector('span').textContent = name; t.title = tip;
    if (on) t.classList.add('on'); t.onclick = fn;
    srcP.then(u => { if (u) t.querySelector('img').src = u; });
    if (del) {
      const x = el('<i title="Delete this design">×</i>');
      x.onclick = ev => { ev.stopPropagation(); if (!x.classList.contains('sure')) { x.classList.add('sure'); x.textContent = 'Delete?'; setTimeout(() => { x.classList.remove('sure'); x.textContent = '×'; }, 3000); return; } del(); };
      t.appendChild(x);
    }
    tiles.appendChild(t);
  };
  const lp = ed.look && ed.look.parts && ed.look.parts[gear];
  tile("Game's", lp ? thumbUrl('look:' + gear + ':' + lp.id, async () => lp.png) : Promise.resolve(''), !worn, 'The texture your outfit has in the game', () => wear(gear, null));
  for (const d of designs) tile(d.name, thumbUrl('file:' + d.file, async () => { const f = await api.getFile(d.file); return f && f.data; }), worn === d.id,
    d.name + ': click to wear', () => wear(gear, d.id),
    () => run(null, async () => { await api.removeDesign(d.id); await afterWardrobe(gear); status('Design deleted.'); }));
  parent.appendChild(row);
}
function wear(gear, id) {
  run(null, async () => {
    await api.wearDesign(gear, id); $('#edOn').checked = true; await afterWardrobe(gear);
    status(id ? 'Wearing it. Press "Apply & reload game" to see it in the game.' : 'Back to the game\'s own texture. Press "Apply & reload game".');
  });
}
async function afterWardrobe(gear) {
  ed.wardrobe = await api.getWardrobe();
  const it = itemByKey('part:' + gear); if (it) await rebuildItem(it);
  renderInspector();
}
async function refreshWardrobe() {
  const before = JSON.stringify(ed.wardrobe.map(d => d.id)); ed.wardrobe = await api.getWardrobe();
  if (JSON.stringify(ed.wardrobe.map(d => d.id)) !== before) await buildItems(); else renderInspector();
}
async function addDesignFiles(gear, files) {
  run('Adding…', async () => {
    let last = null;
    for (const f of files) {
      if (!/^image\//.test(f.type)) continue;
      const bm = await createImageBitmap(f), cv = new OffscreenCanvas(512, 512), g = cv.getContext('2d');
      g.imageSmoothingQuality = 'high'; g.drawImage(bm, 0, 0, 512, 512);   // the game's clothes textures are 512 × 512
      last = await api.addDesign({ gear, name: f.name.replace(/\.[a-z0-9]+$/i, ''), png: await (await cv.convertToBlob({ type: 'image/png' })).arrayBuffer() });
    }
    if (!last) { status('Pick an image file (PNG or JPG).', true); return; }
    await api.wearDesign(gear, last.id); $('#edOn').checked = true; await afterWardrobe(gear);
    status('Added and wearing "' + last.name + '". Press "Apply & reload game" to see it in the game.');
  });
}
// nothing selected: the home panel
function renderHome(ins) {
  const box = el(`<div style="display:flex;flex-direction:column;gap:14px">
    <div><h3>Your rider</h3><div class="sub">Click any part to move, replace or hide it. Your added models are listed on the left. Weather and settings are in the tabs at the top.</div></div>
    <div class="btns" style="flex-direction:column"></div>
    <div class="empty" style="font-size:12px"><kbd>G</kbd> move · <kbd>R</kbd> rotate · <kbd>S</kbd> scale · <kbd>X</kbd><kbd>Y</kbd><kbd>Z</kbd> one axis<br><kbd>F</kbd> focus · <kbd>H</kbd> hide in view · <kbd>Ctrl</kbd>+<kbd>Z</kbd> undo</div>
    </div>`);
  const main = box.children[1];
  button(main, '＋ Add a model to your rider', 'Backpack, wings, a board on your back… (.glb, .gltf or .obj with its textures). You can also drop it on the view.', () => $('#edFile').click(), 'big');
  const rs = button(main, '↺ Reset rider to default', 'Take everything off: the normal Shredsauce rider (weather and settings stay). Ctrl+Z undoes it.', () => {
    if (!rs.dataset.sure) { rs.dataset.sure = '1'; rs.textContent = 'Click again to reset your rider'; setTimeout(() => { delete rs.dataset.sure; rs.textContent = '↺ Reset rider to default'; }, 4000); return; }
    run('Resetting…', () => wearOutfit({ data: {} }, 'Rider back to default.'));
  }, 'warn');
  const wd = el('<div style="display:flex;flex-direction:column;gap:10px;margin-top:4px"><div class="lbl" style="display:flex;justify-content:space-between;align-items:center">Wardrobe</div></div>');
  const gears = WARD_GEARS.slice(); for (const d of ed.wardrobe) if (!gears.some(g => g[0] === d.gear)) gears.push([d.gear, d.gear.replace(/_/g, ' ')]);
  for (const [g, label] of gears) wardrobeRow(wd, g, label);
  const wn = el('<div class="note"></div>'); wn.textContent = 'Add your own texture images, click one to wear it, then "Apply & reload game". Only you see them.'; wd.appendChild(wn);
  main.appendChild(wd);
  const r = api.recipe() || {};
  button(main, 'Replace the whole character…', 'Use one model for the entire rider (rigged or not). Hides the normal clothes.', () => $('#edFullFile').click());
  ins.appendChild(box);
}
/* ------------------------------------------------------------------ tabs: Clothes (the 3D editor) · Weather · Settings */
function card(title, sub) {
  const c = el('<div class="card"><h3></h3></div>'); c.querySelector('h3').textContent = title;
  if (sub) { const n = el('<div class="sub"></div>'); n.textContent = sub; c.appendChild(n); }
  return c;
}
function setTab(t) {
  ed.tab = t;
  root.querySelectorAll('#edTabs button').forEach(b => b.classList.toggle('on', b.dataset.t === t));
  $('.edb').classList.toggle('hidden', t !== 'clothes'); $('#edPage').classList.toggle('hidden', t === 'clothes');
  if (t === 'clothes') { renderInspector(); requestAnimationFrame(() => { resize(); draw(); }); }
  else renderPage(t);
}
function renderPage(t) {
  const pg = $('#edPage'), top = pg.scrollTop; pg.innerHTML = '';
  const r = api.recipe() || {};
  if (t === 'weather') { const main = el('<div class="pgrid"></div>'); pg.appendChild(main); pageWeather(main, r); }   // weather + sky
  else if (t === 'settings') {   // two columns: your mods on the left, keys on the right
    const cols = el('<div class="pcols"><div class="pcol"></div><div class="pcol"></div></div>'); pg.appendChild(cols);
    const [left, right] = cols.children; pageSettings(left, right, r);
  }
  pg.scrollTop = top;
}
function pageHud(main, r) {
  const gs = card('Game screen', 'Hide parts of the game\'s own display while you ride. They switch right away.');
  for (const [k, label, tip] of [['speed', 'Show speed', 'The speed number at the bottom of the screen'], ['settings', 'Show settings button', 'The orange gear in the top corner. Esc still opens the menu when it\'s hidden.'], ['chat', 'Show chat', 'The chat window and its button in multiplayer']]) {
    const sw = el('<label class="sw2"><input type="checkbox"><i></i><span></span></label>'), cb = sw.querySelector('input');
    sw.querySelector('span').textContent = label; sw.title = tip; cb.checked = !(r.hud && r.hud[k] === false);
    cb.onchange = async () => {
      r.hud = Object.assign({}, r.hud); if (cb.checked) delete r.hud[k]; else { r.hud[k] = false; r.enabled = true; $('#edOn').checked = true; }
      await api.saveRecipe(); api.applyHud(r, true);
      status(!api.hudLive() ? 'Saved. Press "Apply & reload game" once to set this up; after that these switch right away while you play.' : (cb.checked ? 'Shown' : 'Hidden') + ' right away. Alt+H hides or shows all of them.');
    };
    gs.appendChild(sw);
  }
  main.appendChild(gs);
}
const skyImgCache = {};
async function skyImage(id) {
  if (!id) return null; if (skyImgCache[id]) return skyImgCache[id];
  const f = await api.getFile(id); if (!f) return null;
  const bmp = await createImageBitmap(new Blob([f.data], { type: f.type || 'image/png' })), w = Math.min(1024, bmp.width), h = Math.round(w * bmp.height / bmp.width);
  const c = new OffscreenCanvas(w, h), g = c.getContext('2d'); g.drawImage(bmp, 0, 0, w, h);
  return (skyImgCache[id] = { w, h, data: g.getImageData(0, 0, w, h).data });
}
function renderSkySection(main, r) {
  const SD = C().SKY_DEFAULT || {};
  const sk = card('Sky', 'Use your own 360° panorama image as the sky. Press "Apply & reload game" to see it in the game.'), b = sk;
  const cur = () => Object.assign({}, SD, r.sky || {}), src = () => (r.sky && r.sky.source === 'image') ? 'image' : 'game';
  const srcRow = el('<div class="chips"></div>'); b.appendChild(srcRow);
  const cv = el('<canvas width="560" height="220" style="width:100%;height:auto;border-radius:8px;background:#15181d"></canvas>'); b.appendChild(cv);
  const cap = el('<div class="note" style="margin-top:-4px">Preview: the whole sky unrolled. Middle = straight ahead.</div>'); b.appendChild(cap);
  const body = el('<div style="display:flex;flex-direction:column;gap:8px"></div>'); b.appendChild(body);
  let drawT = 0;
  async function draw2() {
    const g = cv.getContext('2d'), W = cv.width, H = cv.height, k = cur();
    if (src() === 'game') { g.fillStyle = '#15181d'; g.fillRect(0, 0, W, H); g.fillStyle = '#7e8693'; g.font = '14px system-ui'; g.fillText('The game\'s own sky (snowy mountains)', 20, H / 2); return; }
    const img = await skyImage(k.image);
    if (!img) { g.fillStyle = '#15181d'; g.fillRect(0, 0, W, H); g.fillStyle = '#7e8693'; g.font = '14px system-ui'; g.fillText('Choose a panorama image below', 20, H / 2); return; }
    const pw = 280, ph = 110, smp = C().skySampler(k, img), id = new ImageData(pw, ph);
    for (let y = 0; y < ph; y++) { const e = (0.5 - (y + 0.5) / ph) * Math.PI;
      for (let x = 0; x < pw; x++) { const a = ((x + 0.5) / pw - 0.5) * 2 * Math.PI, c = smp([Math.cos(e) * Math.sin(a), Math.sin(e), Math.cos(e) * Math.cos(a)]), i = (y * pw + x) * 4;
        id.data[i] = c[0] * 255; id.data[i + 1] = c[1] * 255; id.data[i + 2] = c[2] * 255; id.data[i + 3] = 255; } }
    const tmp = new OffscreenCanvas(pw, ph); tmp.getContext('2d').putImageData(id, 0, 0);
    g.imageSmoothingQuality = 'high'; g.drawImage(tmp, 0, 0, W, H);
    g.strokeStyle = 'rgba(255,255,255,0.35)'; g.setLineDash([4, 4]); g.beginPath(); g.moveTo(0, H / 2); g.lineTo(W, H / 2); g.stroke(); g.setLineDash([]);
    g.fillStyle = 'rgba(255,255,255,0.75)'; g.font = '11px system-ui'; for (const [u, t] of [[0.5, 'ahead'], [0.25, 'left'], [0.75, 'right'], [0.02, 'behind']]) g.fillText(t, u * W - (u > 0.1 ? 14 : 0), H - 6);
  }
  const redraw = () => { clearTimeout(drawT); drawT = setTimeout(draw2, 60); };
  const save = () => { r.enabled = true; scheduleSave(); redraw(); };
  const setK = (k, v) => { r.sky = Object.assign({}, cur(), r.sky, { [k]: v }); save(); };
  const colorRow = (parent, label, key, tip) => {
    const row = el('<label style="display:flex;align-items:center;justify-content:space-between;gap:8px;font-size:13px"><span></span><input type="color" style="width:44px;height:24px;border:0;padding:0;background:none;cursor:pointer"></label>');
    row.querySelector('span').textContent = label; if (tip) row.title = tip; const inp = row.querySelector('input'); inp.value = cur()[key];
    inp.onpointerdown = () => pushUndo(); inp.oninput = () => setK(key, inp.value); parent.appendChild(row); return inp;
  };
  const toggle = (parent, label, key, tip) => {
    const row = el('<label style="display:flex;align-items:center;gap:8px;font-size:13px;cursor:pointer"><input type="checkbox"><span></span></label>');
    row.querySelector('span').textContent = label; if (tip) row.title = tip; const inp = row.querySelector('input'); inp.checked = !!cur()[key];
    inp.onchange = () => { pushUndo(); setK(key, inp.checked); }; parent.appendChild(row); return inp;
  };
  const grp = (parent, t) => { const l = el('<div class="lbl" style="margin-top:4px"></div>'); l.textContent = t; parent.appendChild(l); };
  function renderBody() {
    body.innerHTML = ''; const k = cur(), s = src();
    for (const c of srcRow.children) c.classList.toggle('on', c.dataset.s === s);
    if (s === 'game') { redraw(); return; }
    {
      const row = el('<div class="btns"></div>'); body.appendChild(row);
      const name = k.image && ((r.files || {})[k.image] || {}).name;
      button(row, name ? 'Choose another image…' : 'Choose a panorama…', 'A 360° panorama photo (2:1, "equirectangular"), .jpg or .png', () => {
        const inp = document.createElement('input'); inp.type = 'file'; inp.accept = 'image/*';
        inp.onchange = () => { const f = inp.files && inp.files[0]; if (!f) return; run('Loading image…', async () => { pushUndo(); const id = await api.storeFile(f); r.sky = Object.assign({}, cur(), r.sky, { source: 'image', image: id }); save(); renderBody(); }); };
        inp.click();
      });
      const n2 = el('<div class="note"></div>'); n2.textContent = (name ? 'Using ' + name + '. ' : '') + 'Best with a 360° panorama (twice as wide as tall), like the free ones on Poly Haven. Any other picture gets wrapped all the way around.'; body.appendChild(n2);
    }
    grp(body, 'Adjust');
    slider(body, 'Turn', 0, 359, 1, k.rotation, v => v + '°', v => setK('rotation', v), 'Spin the whole sky around you');
    slider(body, 'Brightness', 30, 200, 1, k.brightness, v => v + '%', v => setK('brightness', v));
    slider(body, 'Colour strength', 0, 200, 1, k.saturation, v => v + '%', v => setK('saturation', v), '', ['grey', 'vivid']);
    colorRow(body, 'Tint', 'tint', 'Multiplies the whole sky. White = no change.');
    toggle(body, 'Fog matches the sky', 'matchFog', 'Distant hills fade into the sky\'s horizon colour');
    const nr = el('<label style="display:flex;align-items:center;gap:8px;font-size:13px;cursor:pointer"><input type="checkbox"><span>Use it at night too</span></label>'), ni = nr.querySelector('input');
    ni.checked = k.night !== 'game'; ni.onchange = () => { pushUndo(); setK('night', ni.checked ? 'same' : 'game'); }; nr.title = 'Off = keep the game\'s own night sky'; body.appendChild(nr);
    redraw();
  }
  for (const [key, label, tip] of [['game', 'Game\'s sky', 'The sky the game comes with'], ['image', 'My image', 'Your own 360° photo']]) {
    const c = el('<button class="chip"></button>'); c.textContent = label; c.title = tip; c.dataset.s = key;
    c.onclick = () => { pushUndo(); if (key === 'game') { if (r.sky) r.sky = Object.assign({}, r.sky, { source: 'game' }); } else r.sky = Object.assign({}, cur(), r.sky, { source: key }); save(); renderBody(); };
    srcRow.appendChild(c);
  }
  renderBody(); main.appendChild(sk);
}
function pageWeather(main, r) {
  // weather: everything live, no reload
  const wx = card('Weather', 'Snow, wind, fog and storm light. Changes right away while you ride.'), wb = wx;
  const WX = window.SSModWeather, wcur = () => Object.assign({ snow: 0, wind: 0, fog: 0, gloom: 0, sound: 0 }, r.weather || {});
  const wpush = () => { r.enabled = true; scheduleSave(); if (WX) WX.set(r.weather); };
  const wxNote = el('<div class="note"></div>'); wxNote.textContent = 'Alt+W turns it on and off.'; wb.appendChild(wxNote);
  const wchips = el('<div class="chips"></div>'); wb.appendChild(wchips);
  const wsl = {};
  const wsync = () => { const c = wcur(); for (const [k, inp] of Object.entries(wsl)) { inp.value = c[k]; inp.dispatchEvent(new Event('show')); } for (const b of wchips.children) b.classList.toggle('on', (b.dataset.p === 'off' && (!r.weather || r.weather.on === false)) || (r.weather && r.weather.on !== false && r.weather.preset === b.dataset.p)); };
  for (const [key, label, tip] of [['off', 'Clear', 'No weather'], ['flurries', 'Flurries', 'A few flakes drifting down'], ['snowing', 'Snowing', 'Steady snowfall, a little haze'], ['storm', 'Storm', 'Heavy, wind-driven snow and fog'], ['whiteout', 'Whiteout', 'You can barely see the next jump']]) {
    const b = el('<button class="chip"></button>'); b.textContent = label; b.title = tip; b.dataset.p = key;
    b.onclick = () => { pushUndo(); if (key === 'off') { r.weather = Object.assign({}, r.weather, { on: false }); } else r.weather = Object.assign({ preset: key, on: true }, WX ? WX.PRESETS[key] : {}); wpush(); wsync(); };
    wchips.appendChild(b);
  }
  for (const [k, label, tip, ends] of [['snow', 'Snowfall', 'How much snow is falling', ['none', 'heavy']], ['wind', 'Wind', 'Sideways push and gusts', ['calm', 'gale']], ['fog', 'Fog', 'How far you can see. High = whiteout.', ['clear', 'whiteout']], ['gloom', 'Flat light', 'Grey, shadowless storm light', ['sunny', 'grey']], ['sound', 'Wind sound', 'Howling wind from the game\'s own wind recording', ['off', 'loud']]]) {
    const inp = slider(wb, label, 0, 100, 1, wcur()[k], v => v + '%', v => { r.weather = Object.assign({}, wcur(), r.weather, { [k]: v, on: true, preset: 'custom' }); for (const b of wchips.children) b.classList.remove('on'); wpush(); }, tip, ends);
    inp.addEventListener('show', () => { const v = inp.closest('.sl').querySelector('.v'); if (v) v.textContent = inp.value + '%'; });
    wsl[k] = inp;
  }
  const wxNote2 = el('<div class="note"></div>'); wxNote2.textContent = 'Only you see the weather. Fog needs a moment to settle when a map starts.'; wb.appendChild(wxNote2);
  wsync(); main.appendChild(wx);
  renderSkySection(main, r);
}
function pageSettings(main, right, r) {
  const gen = card('ReSauce', 'v' + api.version + '. Your mods are saved in this browser and only change the game for you.');
  const on = el('<label class="sw2"><input type="checkbox"><i></i><span>Mods on</span></label>'), oi = on.querySelector('input'); oi.checked = r.enabled !== false;
  oi.onchange = () => { $('#edOn').checked = oi.checked; $('#edOn').dispatchEvent(new Event('change')); }; on.title = 'Turn all your mods on or off (same as the switch at the top)';
  gen.appendChild(on);
  main.appendChild(gen);
  const sh = card('Mods and sharing'), more = el('<div class="btns" style="flex-direction:column;align-items:stretch"></div>'); sh.appendChild(more);
  button(more, 'Download the rider as a template (.glb)', 'For making a full character in Blender with the right skeleton', () => run('Building template…', async () => { await api.downloadTemplate(); status('Template downloaded.'); }));
  button(more, 'Export my mods (share with friends)', null, () => run(null, async () => { await api.exportPack(); status('Mod pack downloaded.'); }));
  button(more, 'Import mods…', null, () => $('#edImpFile').click());
  const rm = button(more, 'Remove all mods', 'Go back to the normal rider', () => {
    if (!rm.dataset.sure) { rm.dataset.sure = '1'; rm.textContent = 'Click again to remove everything'; setTimeout(() => { delete rm.dataset.sure; rm.textContent = 'Remove all mods'; }, 4000); return; }
    run(null, async () => { await api.removeAll(); ed.undo.length = 0; ed.redo.length = 0; ed.sel = null; ed.accVisible.clear(); await buildItems(); status('All mods removed. Press "Apply & reload game".'); });
  }, 'warn');
  main.appendChild(sh);
  pageHud(main, r);
  pageKeys(right);
  const kb = card('Clothes editor shortcuts');
  const k = el('<div class="note" style="line-height:2"></div>');
  k.innerHTML = '<kbd>G</kbd> move · <kbd>R</kbd> rotate · <kbd>S</kbd> scale · <kbd>X</kbd><kbd>Y</kbd><kbd>Z</kbd> one axis · <kbd>F</kbd> focus · <kbd>H</kbd> hide in view · <kbd>Ctrl</kbd>+<kbd>Z</kbd> undo';
  kb.appendChild(k); main.appendChild(kb);
}
/* Settings → Keybinds: every hotkey (SSModKeys in keys.js) */
function pageKeys(main) {
  const K = window.SSModKeys; if (!K) return;
  const kc = card('Keybinds', 'Click a key to change it, then press the new key (with Alt / Ctrl / Shift if you like). Esc cancels, Backspace clears. The game\'s own controls (steering, grabs, tricks) are in the game\'s Controls tab.');
  const box = el('<div class="kb"></div>'); kc.appendChild(box);
  const plain = c => c && !c.alt && !c.ctrl && !c.meta;
  // a key button that captures the next key press
  function keyButton(get, put, opts = {}) {
    const b = el('<button class="key"></button>');
    const show = () => { const c = get(); b.textContent = K.fmt(c); b.classList.toggle('none', !c); b.classList.remove('wait'); };
    b.onclick = () => {
      if (b.classList.contains('wait')) { K.cancelCapture(); return; }
      root.querySelectorAll('.kbr .key.wait').forEach(x => x !== b && K.cancelCapture());
      b.textContent = 'Press a key…'; b.classList.add('wait');
      K.capture(c => { if (c !== undefined) put(opts.held && c ? { code: c.code } : c); show(); opts.after && opts.after(); }, !!opts.held);
    };
    b.addEventListener('blur', () => { if (b.classList.contains('wait')) K.cancelCapture(); });
    show(); return b;
  }
  function warnFor(c, id, group) {
    if (!c) return '';
    const cl = K.conflicts(c, id); if (cl.length) return ['bad', 'Also used by: ' + cl.join(', ') + '. Only one of them will work.'];
    if (group === 'ride' && plain(c)) return ['', 'A key without Alt / Ctrl works, but the game won\'t get that key while you ride (check it isn\'t one of your grab or trick keys).'];
    return '';
  }
  const rows = [];
  for (const [g, gname] of Object.entries(K.GROUPS)) {
    const ids = Object.keys(K.ACTIONS).filter(id => K.ACTIONS[id][0] === g && K.available(id)); if (!ids.length) continue;
    const h = el('<h4></h4>'); h.textContent = gname; box.appendChild(h);
    for (const id of ids) {
      const [, label, def, hint] = K.ACTIONS[id];
      const row = el('<div class="kbr"><div class="lb"></div></div>'); row.querySelector('.lb').textContent = label;
      if (hint) { const sm = document.createElement('small'); sm.textContent = hint; row.querySelector('.lb').appendChild(sm); }
      const w = el('<div class="kbw" hidden></div>');
      const rs = el('<button class="rs" title="Back to the default">↺</button>');
      const refresh = () => {
        const c = K.combo(id), r = warnFor(c, id, g); w.hidden = !r; if (r) { w.className = 'kbw ' + r[0]; w.textContent = r[1]; }
        rs.hidden = K.same(c, def) || (!c && !def); rs.title = 'Back to the default (' + K.fmt(def) + ')';
      };
      const kbtn = keyButton(() => K.combo(id), c => K.set(id, c), { held: g === 'fly', after: () => rows.forEach(f => f()) });
      rs.onclick = () => { K.reset(id); kbtn.textContent = K.fmt(K.combo(id)); kbtn.classList.toggle('none', !K.combo(id)); rows.forEach(f => f()); };
      row.append(kbtn, rs, w); box.appendChild(row); rows.push(refresh); refresh();
    }
  }
  const kbb = el('<div class="btns" style="margin-top:8px"></div>'); kc.appendChild(kbb);
  button(kbb, 'Reset all keys', 'Put every mod hotkey back to its default', () => { K.resetAll(); renderPage('settings'); });
  main.appendChild(kc);

  // the game's own cheats on keys (only the ones you can switch off again)
  const cc = card('Cheat hotkeys', 'Put any of the game\'s cheats on a key. Press it while riding a map to turn the cheat on, and again to turn it off. Tip: use Alt + a key so it can\'t clash with your controls.');
  const list = el('<div></div>'); cc.appendChild(list);
  const binds = K.cheats();
  const save = () => { K.setCheats(binds); rows.forEach(f => f()); drawCheats(); };
  function drawCheats() {
    list.replaceChildren();
    if (!binds.length) list.appendChild(el('<div class="note">No cheat hotkeys yet.</div>'));
    binds.forEach((b, i) => {
      const row = el('<div class="kbc kbr"></div>'), sel = document.createElement('select');
      for (const ch of K.CHEATS) { const o = document.createElement('option'); o.value = ch.m; o.textContent = ch.label; sel.appendChild(o); }
      sel.value = b.m; sel.onchange = () => { b.m = sel.value; save(); };
      const kbtn = keyButton(() => b.key, c => { b.key = c; }, { after: save });
      const x = el('<button class="rs" title="Remove this hotkey">✕</button>'); x.onclick = () => { binds.splice(i, 1); save(); };
      row.append(sel, kbtn, x);
      const ch = K.CHEATS.find(c => c.m === b.m), cl = K.conflicts(b.key, 'cheat:' + i), msgs = [];
      if (ch && ch.note) msgs.push(['', ch.note + '.']);
      if (cl.length) msgs.push(['bad', 'Also used by: ' + cl.join(', ') + '. Only one of them will work.']);
      else if (b.key && plain(b.key)) msgs.push(['', 'A key without Alt / Ctrl works, but the game won\'t get that key while you ride.']);
      if (!b.key) msgs.push(['', 'Click the key button to pick a key.']);
      for (const [cls, t] of msgs) { const w = el('<div class="kbw"></div>'); if (cls) w.classList.add(cls); w.textContent = t; row.appendChild(w); }
      list.appendChild(row);
    });
  }
  drawCheats();
  const cb = el('<div class="btns" style="margin-top:8px"></div>'); cc.appendChild(cb);
  button(cb, '+ Add cheat hotkey', 'Pick a cheat and a key for it', () => {
    const used = new Set(binds.map(b => b.m)), first = K.CHEATS.find(c => !used.has(c.m)) || K.CHEATS[0];
    binds.push({ m: first.m, key: null }); save();
  });
  main.appendChild(cc);
}
function select(key) { ed.sel = key; renderOutliner(); renderInspector(); draw(); }
function setMode(m) { ed.mode = m; root.querySelectorAll('#edModes button').forEach(b => b.classList.toggle('on', b.dataset.m === m)); draw(); }
function setAxis(a) { ed.axis = a || null; root.querySelectorAll('#edAxes button').forEach(b => b.classList.toggle('on', (b.dataset.a || null) === ed.axis)); draw(); }

/* ------------------------------------------------------------------ math (column-major 4x4) */
const V3 = { add: (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]], sub: (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], sc: (a, s) => [a[0] * s, a[1] * s, a[2] * s], dot: (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], cross: (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], len: a => Math.hypot(a[0], a[1], a[2]), norm: a => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; } };
const mir = v => [-v[0], v[1], v[2]]; // game space <-> display space (the game is left-handed)
function m4mul(a, b) { const r = new Float32Array(16); for (let c = 0; c < 4; c++) for (let rr = 0; rr < 4; rr++) { let s = 0; for (let k = 0; k < 4; k++) s += a[k * 4 + rr] * b[c * 4 + k]; r[c * 4 + rr] = s; } return r; }
function persp(f, a, n, fa) { const t = 1 / Math.tan(f / 2), o = new Float32Array(16); o[0] = t / a; o[5] = t; o[10] = (fa + n) / (n - fa); o[11] = -1; o[14] = 2 * fa * n / (n - fa); return o; }
function camera() {
  const tD = mir(cam.target), cp = Math.cos(cam.pitch);
  const eyeD = V3.add(tD, V3.sc([Math.sin(cam.yaw) * cp, Math.sin(cam.pitch), -Math.cos(cam.yaw) * cp], cam.dist));
  const z = V3.norm(V3.sub(eyeD, tD)), x = V3.norm(V3.cross([0, 1, 0], z)), y = V3.cross(z, x);
  const view = new Float32Array(16);
  view[0] = x[0]; view[4] = x[1]; view[8] = x[2]; view[1] = y[0]; view[5] = y[1]; view[9] = y[2]; view[2] = z[0]; view[6] = z[1]; view[10] = z[2];
  view[12] = -V3.dot(x, eyeD); view[13] = -V3.dot(y, eyeD); view[14] = -V3.dot(z, eyeD); view[15] = 1;
  const M = new Float32Array([-1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
  const w = ui.cw || 1, h = ui.ch || 1;
  const vp = m4mul(persp(FOV, w / h, 0.02, 60), m4mul(view, M));
  return { vp, eyeD, eye: mir(eyeD), rightD: x, upD: y, fwdD: V3.sc(z, -1) };
}
function project(cm, p) { // game-space point -> css px
  const v = cm.vp, x = v[0] * p[0] + v[4] * p[1] + v[8] * p[2] + v[12], y = v[1] * p[0] + v[5] * p[1] + v[9] * p[2] + v[13], w = v[3] * p[0] + v[7] * p[1] + v[11] * p[2] + v[15];
  return { x: (x / w + 1) / 2 * ui.cw, y: (1 - y / w) / 2 * ui.ch, behind: w <= 0 };
}
function itemMatrix(it) {
  const x = getXf(it), R = C().xfRotation(x.r), s = x.s, p = it.pivot, t = x.t, m = new Float32Array(16), nm = new Float32Array(9);
  for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) { m[c * 4 + r] = R[r * 3 + c] * s; nm[c * 3 + r] = R[r * 3 + c]; }
  for (let r = 0; r < 3; r++) m[12 + r] = p[r] + t[r] - (R[r * 3] * p[0] + R[r * 3 + 1] * p[1] + R[r * 3 + 2] * p[2]) * s;
  m[15] = 1; return { m, nm, R, center: V3.add(p, t) };
}
function xfPoint(it, mtx, q) { const m = mtx.m; return [m[0] * q[0] + m[4] * q[1] + m[8] * q[2] + m[12], m[1] * q[0] + m[5] * q[1] + m[9] * q[2] + m[13], m[2] * q[0] + m[6] * q[1] + m[10] * q[2] + m[14]]; }
function bboxOf(it) {
  if (it.bbox) return it.bbox; const P = it.mesh.positions, mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < P.length; i += 3) for (let a = 0; a < 3; a++) { mn[a] = Math.min(mn[a], P[i + a]); mx[a] = Math.max(mx[a], P[i + a]); }
  return (it.bbox = { mn, mx });
}

/* ------------------------------------------------------------------ WebGL */
function setupGL() {
  const cv = $('#edGl'); ui.cv = cv; ui.ov = $('#edOv'); ui.g2 = ui.ov.getContext('2d');
  gl = cv.getContext('webgl', { antialias: true, premultipliedAlpha: false });
  gl.getExtension('OES_element_index_uint');
  const sh = (t, s) => { const o = gl.createShader(t); gl.shaderSource(o, s); gl.compileShader(o); if (!gl.getShaderParameter(o, gl.COMPILE_STATUS)) console.error(gl.getShaderInfoLog(o)); return o; };
  const prog = (vs, fs) => { const p = gl.createProgram(); gl.attachShader(p, sh(gl.VERTEX_SHADER, vs)); gl.attachShader(p, sh(gl.FRAGMENT_SHADER, fs)); gl.linkProgram(p); return p; };
  ui.mp = prog(`attribute vec3 p;attribute vec3 n;attribute vec2 uv;uniform mat4 vp;uniform mat4 m;uniform mat3 nm;varying vec3 vn;varying vec2 vuv;
    void main(){vn=nm*n;vuv=uv;gl_Position=vp*(m*vec4(p,1.0));}`,
  `precision mediump float;varying vec3 vn;varying vec2 vuv;uniform sampler2D tex;uniform float useTex;uniform vec3 col;uniform vec3 L;uniform vec4 tint;uniform float pick;uniform vec3 pickCol;
    void main(){if(pick>0.5){gl_FragColor=vec4(pickCol,1.0);return;}
      vec3 n=normalize(vn);float d=abs(dot(n,L));vec3 base=useTex>0.5?texture2D(tex,vuv).rgb:col;
      vec3 c=base*(0.4+0.7*d);c=mix(c,tint.rgb,tint.a);gl_FragColor=vec4(c,1.0);}`);
  ui.lp = prog(`attribute vec3 p;uniform mat4 vp;void main(){gl_Position=vp*vec4(p,1.0);}`, `precision mediump float;uniform vec4 col;void main(){gl_FragColor=col;}`);
  const L = (p, names) => Object.fromEntries(names.map(n => [n, gl.getUniformLocation(p, n)]));
  ui.mu = L(ui.mp, ['vp', 'm', 'nm', 'tex', 'useTex', 'col', 'L', 'tint', 'pick', 'pickCol']);
  ui.ma = { p: gl.getAttribLocation(ui.mp, 'p'), n: gl.getAttribLocation(ui.mp, 'n'), uv: gl.getAttribLocation(ui.mp, 'uv') };
  ui.lu = L(ui.lp, ['vp', 'col']); ui.la = gl.getAttribLocation(ui.lp, 'p');
  // floor grid (game space, y = 0)
  const g = []; for (let i = -8; i <= 8; i++) { const v = i * 0.25; g.push(v, 0, -2, v, 0, 2, -2, 0, v, 2, 0, v); }
  ui.grid = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, ui.grid); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(g), gl.STATIC_DRAW); ui.gridN = g.length / 3;
  // picking target
  ui.fb = gl.createFramebuffer(); ui.fbTex = gl.createTexture(); ui.fbDepth = gl.createRenderbuffer();
  new ResizeObserver(() => { resize(); draw(); }).observe($('#edVp'));
  bindPointer();
}
function resize() {
  if (!gl) return; const vp = $('#edVp'), w = vp.clientWidth, h = vp.clientHeight, d = devicePixelRatio || 1;
  ui.cw = w; ui.ch = h; ui.dpr = d;
  for (const c of [ui.cv, ui.ov]) { c.width = Math.max(1, w * d | 0); c.height = Math.max(1, h * d | 0); }
  gl.bindTexture(gl.TEXTURE_2D, ui.fbTex); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, ui.cv.width, ui.cv.height, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
  gl.bindRenderbuffer(gl.RENDERBUFFER, ui.fbDepth); gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT16, ui.cv.width, ui.cv.height);
  gl.bindFramebuffer(gl.FRAMEBUFFER, ui.fb);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, ui.fbTex, 0);
  gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, ui.fbDepth);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
}
function uploadGL(it) {
  const buf = (data, kind = gl.ARRAY_BUFFER) => { const b = gl.createBuffer(); gl.bindBuffer(kind, b); gl.bufferData(kind, data, gl.STATIC_DRAW); return b; };
  const m = it.mesh, nV = m.positions.length / 3;
  it.gl = { vb: buf(m.positions), nb: buf(m.normals && m.normals.length === nV * 3 ? m.normals : new Float32Array(nV * 3)), ub: buf(m.uvs && m.uvs.length === nV * 2 ? m.uvs : new Float32Array(nV * 2)), ib: buf(m.indices, gl.ELEMENT_ARRAY_BUFFER), count: m.indices.length, tex: null };
  if (it.canvas) {
    const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t); gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
    try { gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, it.canvas); } catch (e) { console.warn(e); }
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
    it.gl.tex = t;
  }
}
function freeGL(it) { if (!it.gl || !gl) return; for (const b of [it.gl.vb, it.gl.nb, it.gl.ub, it.gl.ib]) gl.deleteBuffer(b); if (it.gl.tex) gl.deleteTexture(it.gl.tex); it.gl = null; }
function drawMeshes(cm, picking) {
  gl.useProgram(ui.mp); gl.uniformMatrix4fv(ui.mu.vp, false, cm.vp); gl.uniform1f(ui.mu.pick, picking ? 1 : 0);
  const Ld = V3.norm(V3.add(V3.sub(cm.eye, cam.target), [0, 1.2, 0])); gl.uniform3fv(ui.mu.L, Ld);
  ed.items.forEach((it, i) => {
    if (!it.gl || !isVisible(it)) return;
    const mtx = itemMatrix(it);
    gl.uniformMatrix4fv(ui.mu.m, false, mtx.m); gl.uniformMatrix3fv(ui.mu.nm, false, mtx.nm);
    if (picking) { const id = i + 1; gl.uniform3f(ui.mu.pickCol, (id & 255) / 255, ((id >> 8) & 255) / 255, ((id >> 16) & 255) / 255); }
    else {
      const sel = ed.sel === it.key, hid = hiddenInGame(it);
      gl.uniform4fv(ui.mu.tint, sel ? [0.35, 0.6, 1.0, 0.22] : hid ? [0.1, 0.1, 0.12, 0.6] : [0, 0, 0, 0]);
      gl.uniform1f(ui.mu.useTex, it.gl.tex ? 1 : 0); gl.uniform3fv(ui.mu.col, it.color);
      if (it.gl.tex) { gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, it.gl.tex); gl.uniform1i(ui.mu.tex, 0); }
    }
    gl.bindBuffer(gl.ARRAY_BUFFER, it.gl.vb); gl.enableVertexAttribArray(ui.ma.p); gl.vertexAttribPointer(ui.ma.p, 3, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ARRAY_BUFFER, it.gl.nb); gl.enableVertexAttribArray(ui.ma.n); gl.vertexAttribPointer(ui.ma.n, 3, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ARRAY_BUFFER, it.gl.ub); gl.enableVertexAttribArray(ui.ma.uv); gl.vertexAttribPointer(ui.ma.uv, 2, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, it.gl.ib); gl.drawElements(gl.TRIANGLES, it.gl.count, gl.UNSIGNED_INT, 0);
  });
  gl.disableVertexAttribArray(ui.ma.n); gl.disableVertexAttribArray(ui.ma.uv);
}
let raf = 0;
function draw() {
  if (!gl || !ed.open) return; cancelAnimationFrame(raf);
  raf = requestAnimationFrame(() => {
    const cm = camera();
    gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, ui.cv.width, ui.cv.height);
    gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT); gl.enable(gl.DEPTH_TEST);
    gl.useProgram(ui.lp); gl.uniformMatrix4fv(ui.lu.vp, false, cm.vp); gl.uniform4fv(ui.lu.col, [1, 1, 1, 0.07]);
    gl.enable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    gl.bindBuffer(gl.ARRAY_BUFFER, ui.grid); gl.enableVertexAttribArray(ui.la); gl.vertexAttribPointer(ui.la, 3, gl.FLOAT, false, 0, 0); gl.drawArrays(gl.LINES, 0, ui.gridN);
    gl.disable(gl.BLEND);
    drawMeshes(cm, false);
    drawOverlay(cm);
  });
}
function pickAt(x, y) {
  const cm = camera(); gl.bindFramebuffer(gl.FRAMEBUFFER, ui.fb); gl.viewport(0, 0, ui.cv.width, ui.cv.height);
  gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT); gl.enable(gl.DEPTH_TEST);
  drawMeshes(cm, true);
  const px = new Uint8Array(4); gl.readPixels(Math.round(x * ui.dpr), Math.round(ui.cv.height - y * ui.dpr), 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  const id = px[0] | (px[1] << 8) | (px[2] << 16); return id ? ed.items[id - 1] || null : null;
}

/* ------------------------------------------------------------------ gizmo (drawn in 2D on top) */
function gizmo(cm) {
  const it = selItem(); if (!it || !it.gl || !isVisible(it)) return null;
  const mtx = itemMatrix(it), c = mtx.center, depth = Math.max(0.2, V3.dot(V3.sub(mir(c), cm.eyeD), cm.fwdD)), L = depth * 0.16;
  const cs = project(cm, c); if (cs.behind) return null;
  const g = { it, mtx, c, cs, L, depth, handles: [] };
  for (const a of ['x', 'y', 'z']) {
    if (ed.mode === 'rotate') {
      const ax = AX[a], u = V3.norm(Math.abs(ax[1]) > 0.9 ? V3.cross(ax, [1, 0, 0]) : V3.cross(ax, [0, 1, 0])), v = V3.cross(ax, u), pts = [];
      for (let k = 0; k <= 48; k++) { const t = k / 48 * Math.PI * 2; pts.push(project(cm, V3.add(c, V3.add(V3.sc(u, Math.cos(t) * L * 0.65), V3.sc(v, Math.sin(t) * L * 0.65))))); }
      g.handles.push({ axis: a, kind: 'ring', pts });
    } else g.handles.push({ axis: a, kind: 'arrow', pts: [cs, project(cm, V3.add(c, V3.sc(AX[a], L)))] });
  }
  return g;
}
function segDist(p, a, b) { const vx = b.x - a.x, vy = b.y - a.y, l2 = vx * vx + vy * vy || 1; let t = ((p.x - a.x) * vx + (p.y - a.y) * vy) / l2; t = Math.max(0, Math.min(1, t)); return Math.hypot(p.x - a.x - vx * t, p.y - a.y - vy * t); }
function hitGizmo(p) {
  const g = gizmo(camera()); if (!g) return null;
  let best = null, bd = 9;
  for (const h of g.handles) for (let i = 0; i < h.pts.length - 1; i++) { const d = segDist(p, h.pts[i], h.pts[i + 1]); if (d < bd) { bd = d; best = h.axis; } }
  if (!best && Math.hypot(p.x - g.cs.x, p.y - g.cs.y) < 10) return 'free';
  return best;
}
function drawOverlay(cm) {
  const g2 = ui.g2, d = ui.dpr; g2.setTransform(d, 0, 0, d, 0, 0); g2.clearRect(0, 0, ui.cw, ui.ch);
  const it = selItem(); if (!it || !it.gl || !isVisible(it)) return;
  // selection box
  const mtx = itemMatrix(it), b = bboxOf(it), corners = [];
  for (const x of [b.mn[0], b.mx[0]]) for (const y of [b.mn[1], b.mx[1]]) for (const z of [b.mn[2], b.mx[2]]) corners.push(project(cm, xfPoint(it, mtx, [x, y, z])));
  g2.strokeStyle = 'rgba(120,170,255,0.55)'; g2.lineWidth = 1; g2.setLineDash([4, 4]); g2.beginPath();
  for (const [i, j] of [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]]) { g2.moveTo(corners[i].x, corners[i].y); g2.lineTo(corners[j].x, corners[j].y); }
  g2.stroke(); g2.setLineDash([]);
  const gz = gizmo(cm); if (!gz) return;
  const active = ed.drag && ed.drag.kind === 'xform' ? ed.drag.axis : ed.hover;
  for (const h of gz.handles) {
    const on = active === h.axis, dim = ed.axis && ed.axis !== h.axis;
    g2.strokeStyle = AXCOL[h.axis]; g2.globalAlpha = dim ? 0.3 : on ? 1 : 0.85; g2.lineWidth = on ? 5 : 3;
    g2.beginPath(); h.pts.forEach((p, i) => i ? g2.lineTo(p.x, p.y) : g2.moveTo(p.x, p.y)); g2.stroke();
    if (h.kind === 'arrow') {
      const [a, e] = h.pts, ang = Math.atan2(e.y - a.y, e.x - a.x);
      g2.fillStyle = AXCOL[h.axis];
      if (ed.mode === 'scale') g2.fillRect(e.x - 5, e.y - 5, 10, 10);
      else { g2.beginPath(); g2.moveTo(e.x + Math.cos(ang) * 10, e.y + Math.sin(ang) * 10); g2.lineTo(e.x + Math.cos(ang + 2.5) * 9, e.y + Math.sin(ang + 2.5) * 9); g2.lineTo(e.x + Math.cos(ang - 2.5) * 9, e.y + Math.sin(ang - 2.5) * 9); g2.closePath(); g2.fill(); }
      g2.font = '600 11px system-ui'; g2.fillText(h.axis.toUpperCase(), e.x + Math.cos(ang) * 18 - 3, e.y + Math.sin(ang) * 18 + 4);
    }
  }
  g2.globalAlpha = 1; g2.fillStyle = active === 'free' ? '#fff' : 'rgba(255,255,255,0.8)';
  g2.beginPath(); g2.arc(gz.cs.x, gz.cs.y, active === 'free' ? 6 : 4.5, 0, Math.PI * 2); g2.fill();
  // live readout while dragging
  if (ed.drag && ed.drag.kind === 'xform') {
    const x = getXf(it), txt = ed.drag.mode === 'move' ? `${(x.t[0] * 100).toFixed(1)}, ${(x.t[1] * 100).toFixed(1)}, ${(x.t[2] * 100).toFixed(1)} cm`
      : ed.drag.mode === 'rotate' ? `${x.r.map(v => v.toFixed(0)).join('°, ')}°` : `${(x.s * 100).toFixed(0)} %`;
    g2.font = '12px system-ui'; const w = g2.measureText(txt).width + 14;
    g2.fillStyle = 'rgba(15,17,20,0.85)'; g2.fillRect(gz.cs.x + 14, gz.cs.y + 12, w, 22); g2.fillStyle = '#e9e9ea'; g2.fillText(txt, gz.cs.x + 21, gz.cs.y + 27);
  }
}

/* ------------------------------------------------------------------ mouse */
function local(e) { const r = ui.cv.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; }
function bindPointer() {
  const cv = ui.cv;
  cv.addEventListener('contextmenu', e => e.preventDefault());
  cv.addEventListener('pointerdown', e => {
    if (ed.building) return;
    cv.setPointerCapture(e.pointerId); const p = local(e);
    ed.drag = { x0: p.x, y0: p.y, px: p.x, py: p.y, moved: false, kind: 'look' };
    if (e.button === 1 || e.button === 2 || (e.shiftKey && e.button === 0)) { ed.drag.kind = 'pan'; cv.style.cursor = 'move'; return; }
    if (e.button !== 0) return;
    const h = selItem() ? hitGizmo(p) : null;
    if (h) return startXform(h === 'free' ? ed.axis || 'free' : h);
    const hit = pickAt(p.x, p.y);
    if (hit && hit.key === ed.sel) return startXform(ed.axis || 'free');
    ed.drag.hit = hit;
  });
  cv.addEventListener('pointermove', e => {
    const p = local(e), d = ed.drag;
    if (!d) { const h = selItem() ? hitGizmo(p) : null; if (h !== ed.hover) { ed.hover = h; cv.style.cursor = h ? 'pointer' : 'grab'; draw(); } return; }
    const dx = p.x - d.px, dy = p.y - d.py; d.px = p.x; d.py = p.y;
    if (Math.hypot(dx, dy) > 150) return; // ignore stray jumps (e.g. a stale move event right after pressing)
    if (Math.hypot(p.x - d.x0, p.y - d.y0) > 3) d.moved = true;
    if (d.kind === 'look' && d.moved) { cam.yaw -= dx * 0.008; cam.pitch = Math.max(-1.45, Math.min(1.5, cam.pitch + dy * 0.006)); cv.style.cursor = 'grabbing'; draw(); }
    else if (d.kind === 'pan') { const cm = camera(), k = 2 * cam.dist * Math.tan(FOV / 2) / ui.ch; cam.target = V3.add(cam.target, mir(V3.add(V3.sc(cm.rightD, -dx * k), V3.sc(cm.upD, dy * k)))); draw(); }
    else if (d.kind === 'xform') { updateXform(p, dx, dy, e.ctrlKey || e.metaKey); draw(); }
  });
  const up = () => {
    const d = ed.drag; if (!d) return; ed.drag = null; cv.style.cursor = 'grab';
    if (d.kind === 'look' && !d.moved) { select(d.hit ? d.hit.key : null); return; }
    if (d.kind === 'xform') { if (d.moved) { scheduleSave(); renderOutliner(); refreshFiller(selItem()); } else ed.undo.pop(); renderInspector(); draw(); }
  };
  cv.addEventListener('pointerup', up); cv.addEventListener('pointercancel', up);
  cv.addEventListener('wheel', e => { e.preventDefault(); cam.dist = Math.max(0.3, Math.min(9, cam.dist * Math.exp(e.deltaY * 0.0012))); draw(); }, { passive: false });
  cv.addEventListener('dblclick', e => { const hit = pickAt(local(e).x, local(e).y); if (hit) { select(hit.key); setView('focus'); } });
}
function startXform(axis) {
  const it = selItem(); if (!it) return;
  pushUndo();
  const cm = camera(), mtx = itemMatrix(it);
  Object.assign(ed.drag, { kind: 'xform', axis, mode: ed.mode, start: getXf(it), startR: mtx.R, center0: mtx.center, depth: Math.max(0.2, V3.dot(V3.sub(mir(mtx.center), cm.eyeD), cm.fwdD)), acc: 0 });
  ui.cv.style.cursor = 'grabbing'; draw();
}
// how the near side of the item moves on screen when it turns +1 degree about `axis` (so dragging feels like grabbing it)
function screenDirForRotation(cm, c, axis, L) {
  const R3 = C()._internals.R3, toCam = V3.sub(cm.eye, c), perp = V3.sub(toCam, V3.sc(axis, V3.dot(toCam, axis)));
  const u = V3.len(perp) > 1e-4 * V3.len(toCam) ? V3.norm(perp) : V3.norm(V3.cross(axis, Math.abs(axis[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0]));
  const side = V3.norm(V3.cross(axis, u)), rot = R3.axisAngle(axis, Math.PI / 180);
  const q = V3.add(c, V3.sc(u, L)), q2 = V3.add(c, R3.apply(rot, V3.sc(u, L)));
  const s0 = V3.add(c, V3.sc(side, L)), s1 = V3.add(c, R3.apply(rot, V3.sc(side, L)));
  const a = project(cm, q), b = project(cm, q2), cs = project(cm, c), p0 = project(cm, s0), p1 = project(cm, s1);
  // screen angle (radians) a point on the ring sweeps for +1 degree, used when the axis points at the camera
  let dAng = Math.atan2(p1.y - cs.y, p1.x - cs.x) - Math.atan2(p0.y - cs.y, p0.x - cs.x);
  if (dAng > Math.PI) dAng -= 2 * Math.PI; if (dAng < -Math.PI) dAng += 2 * Math.PI;
  return { x: b.x - a.x, y: b.y - a.y, facing: V3.len(perp) / V3.len(toCam), dAng, cs };
}
function updateXform(p, dx, dy, snap) {
  const d = ed.drag, it = selItem(); if (!it) return;
  const cm = camera(), x = getXf(it), R3 = C()._internals.R3;
  const mx = p.x - d.x0, my = p.y - d.y0;
  if (d.mode === 'move') {
    let delta;
    if (d.axis === 'free') {
      const k = 2 * d.depth * Math.tan(FOV / 2) / ui.ch;
      delta = mir(V3.add(V3.sc(cm.rightD, mx * k), V3.sc(cm.upD, -my * k)));
    } else {
      const a = AX[d.axis], s0 = project(cm, d.center0), s1 = project(cm, V3.add(d.center0, V3.sc(a, 0.1)));
      const vx = (s1.x - s0.x) / 0.1, vy = (s1.y - s0.y) / 0.1, l2 = vx * vx + vy * vy;
      delta = l2 < 1 ? [0, 0, 0] : V3.sc(a, (mx * vx + my * vy) / l2);
    }
    x.t = V3.add(d.start.t, delta);
    if (snap) x.t = x.t.map(v => Math.round(v * 100) / 100);
  } else if (d.mode === 'rotate') {
    const axis = d.axis === 'free' ? [0, 1, 0] : AX[d.axis];
    const mtx = itemMatrix(it), L = d.depth * 0.16, sd = screenDirForRotation(cm, mtx.center, axis, L);
    let deg;
    if (sd.facing > 0.25) { const l = Math.hypot(sd.x, sd.y) || 1; deg = (dx * sd.x + dy * sd.y) / l * 0.6; }
    else { // axis points at the camera: turn by the angle the mouse sweeps around the centre
      const cs = sd.cs, a0 = Math.atan2(p.y - dy - cs.y, p.x - dx - cs.x), a1 = Math.atan2(p.y - cs.y, p.x - cs.x);
      let da = a1 - a0; if (da > Math.PI) da -= 2 * Math.PI; if (da < -Math.PI) da += 2 * Math.PI;
      deg = Math.abs(sd.dAng) > 1e-4 ? Math.max(-45, Math.min(45, da / sd.dAng)) : 0;
    }
    d.acc += deg;
    let total = d.acc; if (snap) total = Math.round(total / 15) * 15;
    const Rn = R3.mul(R3.axisAngle(axis, total * Math.PI / 180), d.startR);
    x.r = C().eulerFromR(Rn);
  } else if (d.mode === 'scale') {
    let s = d.start.s * Math.exp((mx - my) * 0.005); if (snap) s = Math.round(s * 20) / 20;
    x.s = Math.max(0.02, Math.min(50, s));
  }
  setXf(it, x);
}
function endDrag(cancel) {
  const d = ed.drag; if (!d) return; ed.drag = null;
  if (d.kind === 'xform' && cancel) { const it = selItem(); if (it) setXf(it, d.start); ed.undo.pop(); renderInspector(); draw(); }
}

/* ------------------------------------------------------------------ keys + views */
function onKey(e) {
  if (!ed.open) return;
  const t = e.composedPath()[0], typing = t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT');
  e.stopPropagation(); // keep the game from reacting while the editor is open
  if (typing || e.type !== 'keydown') return;
  if (ed.tab && ed.tab !== 'clothes') { if (e.key === 'Escape') closeEditor(); return; }   // editor keys only work in the Clothes tab
  const k = e.key.toLowerCase(), ctrl = e.ctrlKey || e.metaKey;
  const used = () => e.preventDefault();
  if (ctrl && k === 'z') { used(); return e.shiftKey ? redo() : undo(); }
  if (ctrl && k === 'y') { used(); return redo(); }
  if (ctrl) return;
  if (k === 'escape') { used(); if (ed.drag) endDrag(true); else select(null); return; }
  if (k === 'g' || k === 'm') { used(); return setMode('move'); }
  if (k === 'r') { used(); return setMode('rotate'); }
  if (k === 's') { used(); return setMode('scale'); }
  if (k === 'x' || k === 'y' || k === 'z') { used(); return setAxis(ed.axis === k ? null : k); }
  if (k === 'f') { used(); return setView('focus'); }
  if (k === 'h') { used(); const it = selItem(); if (it) setVisible(it, !isVisible(it)); return; }
  if (k === '1') { used(); return setView('front'); }
  if (k === '3') { used(); return setView('side'); }
  if (k === '7') { used(); return setView('top'); }
}
function setView(v) {
  if (v === 'focus') {
    const it = selItem(); if (!it || !it.mesh) return status('Select something first, then press Focus.');
    const mtx = itemMatrix(it), b = bboxOf(it), s = getXf(it).s, size = V3.len(V3.sub(b.mx, b.mn)) * s;
    cam.target = mtx.center; cam.dist = Math.max(0.35, Math.min(6, size * 2.2));
  } else {
    if (v === 'front') { cam.yaw = 0; cam.pitch = 0.08; }
    if (v === 'side') { cam.yaw = Math.PI / 2; cam.pitch = 0.08; }
    if (v === 'back') { cam.yaw = Math.PI; cam.pitch = 0.08; }
    if (v === 'top') { cam.pitch = 1.45; }
    cam.target = [0, 1.05, 0]; cam.dist = 3.9;
  }
  draw();
}

/* ------------------------------------------------------------------ adding / replacing models */
const hasModel = files => files.some(f => C().MODEL_EXT.test(f.name));
const notModel = () => status('That doesn\'t look like a 3D model. Use a .glb, .gltf or .obj file (its textures can come along).', true);
function addModel(files) {
  if (!hasModel(files)) return notModel();
  run('Adding ' + files.find(f => C().MODEL_EXT.test(f.name)).name + '…', async () => {
    pushUndo();
    const i = await api.addAccessory(files, 'back');
    ed.accVisible.clear(); await buildItems();
    const it = itemByKey('acc:' + i);
    if (it) { select(it.key); setMode('move'); setView('focus'); }
    status('Added. Drag it where you want it, then press "Apply & reload game".');
  });
}
function pickPartModel(pid) { $('#edPartFile').dataset.pid = pid; $('#edPartFile').click(); }
function replacePart(pid, files) {
  if (!hasModel(files)) return notModel();
  run('Loading model…', async () => {
    pushUndo(); const name = await api.setPartModel(pid, files);
    const it = itemByKey('part:' + pid); if (it) { await rebuildItem(it); if (!isVisible(it)) setVisible(it, true); select(it.key); }
    status((NAMES[pid] || pid) + ' → ' + name + '. Press "Apply & reload game".');
  });
}
function replaceWhole(files) {
  if (!hasModel(files)) return notModel();
  run('Loading character…', async () => {
    pushUndo(); const pid = await api.setFullCharacter(files);
    const r = api.recipe(); r.editor = r.editor || {}; r.editor.tweak = {};
    await buildItems(); select('part:' + pid);
    status('Character loaded. Check it here, then press "Apply & reload game".');
  });
}

init();
})();
