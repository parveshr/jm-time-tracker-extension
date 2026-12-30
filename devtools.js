chrome.devtools.panels.create('JM Tracker', '', 'panel.html');

async function autoRun() {
  try {
    const res = await window.JMTrackerDevtools.runTracker({ requireEnabled: true });
    if (!res.ok && !res.skipped) {
      console.warn('[JM Time Tracker DevTools] auto-run failed:', res.error);
    }
  } catch (err) {
    console.warn('[JM Time Tracker DevTools] auto-run error:', err);
  }
}

// Run as soon as DevTools opens on an enabled site, and again after page reloads/navigation.
setTimeout(autoRun, 700);
chrome.devtools.network.onNavigated.addListener(() => {
  setTimeout(autoRun, 700);
});
