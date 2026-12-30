const statusEl = document.getElementById('status');
const runBtn = document.getElementById('run-btn');

function setStatus(text) {
  statusEl.textContent = text;
}

async function run(auto) {
  setStatus('Running tracker...');
  try {
    const res = await window.JMTrackerDevtools.runTracker({ requireEnabled: auto });
    if (res.skipped) {
      setStatus(res.reason || 'Not enabled for this site.');
      return;
    }
    if (!res.ok) {
      setStatus(`Failed: ${res.error || 'unknown error'}`);
      return;
    }
    setStatus(`Tracker injected on ${res.url}. The box should be visible at the bottom-right of the page.`);
  } catch (err) {
    setStatus(`Error: ${err?.message || String(err)}`);
  }
}

runBtn.addEventListener('click', () => run(false));

// Auto-run when panel opens on an enabled site.
setTimeout(() => run(true), 300);
chrome.devtools.network.onNavigated.addListener(() => {
  setTimeout(() => run(true), 700);
});
