// Runs in the extension's isolated world on Shredsauce pages: asks the background to check for updates,
// and leaves the result on the page (data-ssm-update) so problems can be diagnosed.
try {
  chrome.runtime.sendMessage({ type: 'ssm-check' }, res => {
    const err = chrome.runtime.lastError && chrome.runtime.lastError.message;
    document.documentElement.setAttribute('data-ssm-update', JSON.stringify(err ? { error: err } : res || {}));
  });
} catch (e) { document.documentElement.setAttribute('data-ssm-update', JSON.stringify({ error: String(e) })); }

// GitHub updates: ask the background whether a newer version is out; the page shows the notice
try {
  chrome.runtime.sendMessage({ type: 'ssm-remote' }, res => {
    if (chrome.runtime.lastError || !res) return;
    const put = () => window.postMessage({ __ssm: 'remote', info: res }, location.origin);
    put(); setTimeout(put, 4000);
  });
} catch (e) { /* extension reloaded */ }
