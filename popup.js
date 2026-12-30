const SCRIPT_FILE = 'jm-time-tracker-fixed.user.js';

const siteEl = document.getElementById('site');
const statusEl = document.getElementById('status');
const msgEl = document.getElementById('msg');
const enableBtn = document.getElementById('enable-btn');
const runBtn = document.getElementById('run-btn');
const disableBtn = document.getElementById('disable-btn');
const listEl = document.getElementById('enabled-list');

let activeTab = null;
let activeOrigin = null;
let enabledOrigins = [];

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

function sendMessage(message) {
  return new Promise(resolve => {
    chrome.runtime.sendMessage(message, response => resolve(response || { ok: false }));
  });
}

async function loadOrigins() {
  const res = await sendMessage({ type: 'get-origins' });
  enabledOrigins = Array.isArray(res.origins) ? res.origins : [];
}

function setMsg(text) {
  msgEl.textContent = text || '';
}

function render() {
  const isEnabled = Boolean(activeOrigin && enabledOrigins.includes(activeOrigin));

  if (activeTab) {
    siteEl.textContent = activeOrigin || activeTab.url || activeTab.title || 'Current tab';
  } else {
    siteEl.textContent = 'No active web tab';
  }

  const isExtensionPage = Boolean(activeOrigin && activeOrigin.startsWith('chrome-extension://'));

  if (!activeOrigin) {
    statusEl.textContent = 'Open a normal web page or the extension page to enable the tracker.';
    enableBtn.disabled = true;
    disableBtn.disabled = true;
    runBtn.disabled = !activeTab;
  } else if (isExtensionPage) {
    statusEl.textContent = isEnabled
      ? `Enabled on ${activeOrigin}. Open DevTools (F12) on this tab — the JM Tracker panel runs automatically.`
      : `Chrome blocks direct injection into another extension page. Enable here, then open DevTools (F12) and use the JM Tracker panel.`;
    enableBtn.disabled = isEnabled;
    disableBtn.disabled = !isEnabled;
    runBtn.disabled = false;
  } else {
    statusEl.textContent = isEnabled
      ? `Enabled on ${activeOrigin} — auto-runs on page reload.`
      : `Not enabled on ${activeOrigin}.`;
    enableBtn.disabled = isEnabled;
    disableBtn.disabled = !isEnabled;
    runBtn.disabled = activeTab.id == null;
  }

  listEl.textContent = '';
  if (!enabledOrigins.length) {
    const li = document.createElement('li');
    li.textContent = 'No sites enabled yet.';
    listEl.appendChild(li);
    return;
  }

  enabledOrigins.slice().sort().forEach(origin => {
    const li = document.createElement('li');
    const span = document.createElement('span');
    span.textContent = origin;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.textContent = 'Remove';
    btn.addEventListener('click', async () => {
      const res = await sendMessage({ type: 'disable-site', origin });
      enabledOrigins = Array.isArray(res.origins) ? res.origins : [];
      setMsg(`Removed ${origin}.`);
      render();
    });
    li.appendChild(span);
    li.appendChild(btn);
    listEl.appendChild(li);
  });
}

async function init() {
  const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
  activeTab = tabs[0] || null;
  activeOrigin = activeTab ? originOf(activeTab.url || '') : null;
  // For activeTab permissions, tab.url is available because the popup was clicked.
  await loadOrigins();
  render();
}

enableBtn.addEventListener('click', async () => {
  if (!activeOrigin || !activeTab) return;
  setMsg('Saving...');
  const res = await sendMessage({
    type: 'enable-site',
    origin: activeOrigin,
    tabId: activeTab.id,
  });
  enabledOrigins = Array.isArray(res.origins) ? res.origins : enabledOrigins;
  const isExt = activeOrigin.startsWith('chrome-extension://');
  setMsg(res.ok
    ? (isExt
      ? 'Enabled. Open DevTools (F12) on this tab; the JM Tracker panel will run automatically.'
      : `Enabled and injected on ${activeOrigin}.`)
    : 'Could not save site setting.');
  render();
});

runBtn.addEventListener('click', async () => {
  if (!activeTab || activeTab.id == null) return;
  if (activeOrigin && activeOrigin.startsWith('chrome-extension://')) {
    setMsg('Chrome blocks direct injection into another extension page. Press F12 (DevTools) on this tab and use the JM Tracker panel.');
    return;
  }
  setMsg('Running...');
  const res = await sendMessage({ type: 'inject-now', tabId: activeTab.id });
  setMsg(res.ok ? `Tracker executed on ${activeOrigin || 'this page'}.` : 'Could not run on this tab.');
});

disableBtn.addEventListener('click', async () => {
  if (!activeOrigin) return;
  const res = await sendMessage({ type: 'disable-site', origin: activeOrigin });
  enabledOrigins = Array.isArray(res.origins) ? res.origins : enabledOrigins;
  setMsg(`Disabled auto-run on ${activeOrigin}. Already-injected overlay remains until reload.`);
  render();
});

init().catch(err => {
  console.error(err);
  setMsg('Failed to initialize popup.');
});
