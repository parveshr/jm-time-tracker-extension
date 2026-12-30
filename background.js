const SCRIPT_FILE = 'jm-time-tracker-fixed.user.js';
const ORIGINS_KEY = 'enabledOrigins';

async function getEnabledOrigins() {
  const data = await chrome.storage.local.get(ORIGINS_KEY);
  return Array.isArray(data[ORIGINS_KEY]) ? data[ORIGINS_KEY] : [];
}

function originOf(url) {
  try {
    const u = new URL(url);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
    return u.origin;
  } catch {
    return null;
  }
}

async function injectTracker(tabId) {
  if (typeof tabId !== 'number') return false;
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
  const tabs = await chrome.tabs.query({});
  for (const tab of tabs) {
    if (tab.id == null) continue;
    if (originOf(tab.url || '') === origin) {
      await injectTracker(tab.id);
    }
  }
}

chrome.tabs.onUpdated.addListener(async (tabId, changeInfo, tab) => {
  if (changeInfo.status !== 'complete') return;
  const origin = originOf(tab.url || '');
  if (!origin) return;
  const origins = await getEnabledOrigins();
  if (!origins.includes(origin)) return;
  await injectTracker(tabId);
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
