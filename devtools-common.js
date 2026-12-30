(function () {
  const SCRIPT_FILE = 'jm-time-tracker-fixed.user.js';
  const ORIGINS_KEY = 'enabledOrigins';

  let sourcePromise = null;

  function originOf(url) {
    try {
      const u = new URL(url);
      if (u.protocol === 'http:' || u.protocol === 'https:' || u.protocol === 'chrome-extension:') {
        return `${u.protocol}//${u.host}`;
      }
      return null;
    } catch {
      return null;
    }
  }

  async function isEnabledForUrl(url) {
    const origin = originOf(url);
    if (!origin) return false;
    const data = await chrome.storage.local.get(ORIGINS_KEY);
    const origins = Array.isArray(data[ORIGINS_KEY]) ? data[ORIGINS_KEY] : [];
    return origins.includes(origin);
  }

  function getSource() {
    if (!sourcePromise) {
      sourcePromise = fetch(chrome.runtime.getURL(SCRIPT_FILE)).then(res => {
        if (!res.ok) throw new Error(`Failed to load ${SCRIPT_FILE}`);
        return res.text();
      });
    }
    return sourcePromise;
  }

  async function runTracker({ requireEnabled = true } = {}) {
    const url = chrome.devtools.inspectedWindow.url || '';
    if (!url) return { ok: false, error: 'No inspected page URL' };

    if (requireEnabled) {
      const enabled = await isEnabledForUrl(url);
      if (!enabled) {
        return {
          ok: false,
          skipped: true,
          reason: `Not enabled for ${originOf(url) || url}. Click the JM Time Tracker icon and choose Enable on this site.`,
        };
      }
    }

    let source;
    try {
      source = await getSource();
    } catch (err) {
      return { ok: false, error: err?.message || String(err) };
    }

    return new Promise(resolve => {
      chrome.devtools.inspectedWindow.eval(source, (result, exceptionInfo) => {
        if (exceptionInfo && (exceptionInfo.isException || exceptionInfo.isError)) {
          resolve({
            ok: false,
            error: exceptionInfo.value || exceptionInfo.description || 'Evaluation failed',
          });
          return;
        }
        resolve({ ok: true, url });
      });
    });
  }

  window.JMTrackerDevtools = {
    runTracker,
    originOf,
    isEnabledForUrl,
    getSource,
  };
})();
