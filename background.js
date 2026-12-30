const SCRIPT_FILE = 'jm-time-tracker-fixed.user.js';
const ORIGINS_KEY = 'enabledOrigins';

async function getEnabledOrigins() {
  const data = await chrome.storage.local.get(ORIGINS_KEY);
  return Array.isArray(data[ORIGINS_KEY]) ? data[ORIGINS_KEY] : [];
}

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

function isExtensionPage(url) {
  try {
    return new URL(url).protocol === 'chrome-extension:';
  } catch {
    return false;
  }
}

async function injectTracker(tabId, urlHint = '') {
  if (typeof tabId !== 'number') return false;

  let url = urlHint;
  if (!url) {
    try {
      const tab = await chrome.tabs.get(tabId);
      url = tab.url || '';
    } catch {}
  }

  // Chrome forbids normal script/debugger injection into another extension's page.
  // Those pages are handled by the JM Tracker DevTools panel instead.
  if (isExtensionPage(url)) return false;

  try {
    await chrome.scripting.executeScript({
      target: { tabId },
      files: [SCRIPT_FILE],
    });
    return true;
  } catch (err) {
    console.warn('[JM Time Tracker] Injection failed:', err);
    return false;
  }
}

async function injectIntoMatchingTabs(origin) {
  if (origin.startsWith('chrome-extension://')) return;
  const tabs = await chrome.tabs.query({});
  for (const tab of tabs) {
    if (tab.id == null) continue;
    if (originOf(tab.url || '') === origin) {
      await injectTracker(tab.id, tab.url || '');
    }
  }
}

chrome.tabs.onUpdated.addListener(async (tabId, changeInfo, tab) => {
  if (changeInfo.status !== 'complete') return;
  const origin = originOf(tab.url || '');
  if (!origin || origin.startsWith('chrome-extension://')) return;
  const origins = await getEnabledOrigins();
  if (!origins.includes(origin)) return;
  await injectTracker(tabId, tab.url || '');
});

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  (async () => {
    if (message?.type === 'get-origins') {
      sendResponse({ origins: await getEnabledOrigins() });
      return;
    }

    if (message?.type === 'inject-now') {
      const ok = await injectTracker(message.tabId);
      sendResponse({ ok });
      return;
    }

    if (message?.type === 'enable-site') {
      const origin = message.origin;
      if (!origin) {
        sendResponse({ ok: false, origins: await getEnabledOrigins() });
        return;
      }
      const origins = await getEnabledOrigins();
      if (!origins.includes(origin)) {
        origins.push(origin);
        await chrome.storage.local.set({ [ORIGINS_KEY]: origins });
      }
      await injectIntoMatchingTabs(origin);
      sendResponse({ ok: true, origins });
      return;
    }

    if (message?.type === 'disable-site') {
      const origins = (await getEnabledOrigins()).filter(o => o !== message.origin);
      await chrome.storage.local.set({ [ORIGINS_KEY]: origins });
      sendResponse({ ok: true, origins });
      return;
    }

    sendResponse({ ok: false });
  })().catch(err => {
    console.warn('[JM Time Tracker] Message handler error:', err);
    sendResponse({ ok: false });
  });

  return true;
});
