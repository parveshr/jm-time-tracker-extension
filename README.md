# JM Time Tracker Chrome Extension

Loads and injects `jm-time-tracker-fixed.user.js` without Tampermonkey.

## Install (unpacked)

1. Open Chrome and go to `chrome://extensions`.
2. Turn on **Developer mode** (top right).
3. Click **Load unpacked**.
4. Select this folder: `jm-time-tracker-extension`.
5. Open the timesheet site.
6. Click the **JM Time Tracker** extension icon in the toolbar.
7. Click **Enable on this site**.

After enabling, the tracker injects automatically whenever a page on that origin finishes loading. You can also click **Run now** to inject without reloading.

## Files

- `manifest.json` — Manifest V3 definition
- `background.js` — auto-inject on enabled origins
- `popup.html` / `popup.js` — enable/disable current site and run manually
- `jm-time-tracker-fixed.user.js` — the tracker source script (fixed version)

## Notes

- The script file keeps the same `localStorage` keys, so existing cached weeks and ledger remain available.
- The extension uses `host_permissions: ["<all_urls>"]` because enabled sites are chosen at runtime in the popup. The tracker script itself only injects on origins you explicitly enable.
- It also supports `chrome-extension://` pages (such as the NaviPartner Resource journal page). Chrome blocks normal scripting injection into another extension's page, so the extension uses `chrome.debugger` briefly to evaluate the tracker script there, then detaches. If DevTools is currently attached to that tab, close DevTools first or injection will report failure.
- If you edit `jm-time-tracker-fixed.user.js`, reload the extension on `chrome://extensions` and reload the timesheet page.
