// Auto-update for the unpacked extension: when version.txt in the extension folder changes,
// reload the extension (and the Shredsauce tab that asked), so new files apply without
// visiting chrome://extensions.
const STAMP_URL = () => chrome.runtime.getURL('version.txt');
async function readStamp() {
  try { return (await (await fetch(STAMP_URL() + '?t=' + Date.now(), { cache: 'no-store' })).text()).trim(); } catch (e) { return 'ERR ' + e.message; }
}
async function check(tabId) {
  const cur = await readStamp();
  let { loadedStamp } = await chrome.storage.local.get('loadedStamp');
  if (!loadedStamp || String(loadedStamp).startsWith('ERR')) { await chrome.storage.local.set({ loadedStamp: cur }); return { cur, loadedStamp: cur, reloading: false, note: 'initialised' }; }
  if (cur && !cur.startsWith('ERR') && cur !== loadedStamp) {
    await chrome.storage.local.set({ loadedStamp: cur, reloadTab: tabId === undefined ? null : tabId });
    setTimeout(() => chrome.runtime.reload(), 50);
    return { cur, loadedStamp, reloading: true };
  }
  return { cur, loadedStamp, reloading: false };
}
async function afterLoad() {
  await chrome.storage.local.set({ loadedStamp: await readStamp() });
  const { reloadTab } = await chrome.storage.local.get('reloadTab');
  if (reloadTab !== undefined && reloadTab !== null) { await chrome.storage.local.remove('reloadTab'); try { await chrome.tabs.reload(reloadTab); } catch (e) { /* tab gone */ } }
  chrome.alarms.create('resauce-update', { periodInMinutes: 0.5 });
}
chrome.runtime.onInstalled.addListener(afterLoad);
chrome.runtime.onStartup.addListener(afterLoad);
chrome.alarms.onAlarm.addListener(a => { if (a.name === 'resauce-update') check(); });
chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  if (msg && msg.type === 'ssm-check') { check(sender.tab && sender.tab.id).then(reply, e => reply({ error: String(e) })); return true; }
});


// ---- updates for people who got ReSauce from GitHub ----
// repo.txt holds "owner/name" of the GitHub repository. Every few hours we read manifest.json there; if its version is
// newer, the game page shows "Update available" (the files can't replace themselves: run "Update ReSauce.bat").
const newer = (a, b) => { const x = String(a).split('.').map(Number), y = String(b).split('.').map(Number);
  for (let i = 0; i < Math.max(x.length, y.length); i++) { if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0); } return false; };
async function checkRemote(force) {
  try {
    const repo = (await (await fetch(chrome.runtime.getURL('repo.txt'), { cache: 'no-store' })).text()).trim();
    if (!/^[\w.-]+\/[\w.-]+$/.test(repo)) return null;
    const { remote } = await chrome.storage.local.get('remote');
    if (!force && remote && remote.repo === repo && Date.now() - remote.checked < 3 * 3600e3) return remote;
    const m = await (await fetch('https://raw.githubusercontent.com/' + repo + '/main/manifest.json?t=' + Date.now(), { cache: 'no-store' })).json();
    const r = { repo, latest: m.version, current: chrome.runtime.getManifest().version, checked: Date.now() };
    r.update = newer(r.latest, r.current);
    await chrome.storage.local.set({ remote: r }); return r;
  } catch (e) { return null; }
}
chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  if (msg && msg.type === 'ssm-remote') { checkRemote(!!msg.force).then(r => reply(r ? Object.assign({}, r, { current: chrome.runtime.getManifest().version, update: newer(r.latest, chrome.runtime.getManifest().version) }) : null), () => reply(null)); return true; }
});
