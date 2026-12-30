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

For normal `http://` / `https://` pages, enabling means the tracker injects automatically on every page load.

## NaviPartner `chrome-extension://` page

Chrome blocks one extension from injecting scripts (including via `chrome.debugger`) into another extension's `chrome-extension://` page. For those pages the extension adds a **JM Tracker** DevTools panel:

1. Open the NaviPartner Resource journal page.
2. Click the extension icon and **Enable on this site** once. The extension now accepts the `chrome-extension://...` origin.
3. Press **F12** to open DevTools.
4. Open the **JM Tracker** panel (may be under `>>` in the DevTools tabs).
5. The panel runs the tracker automatically; after each page reload it runs again if DevTools stays open.
6. You can close DevTools after the tracker box appears — it stays active until the page reloads.

You can also click **Run Tracker Now** in the panel to inject manually without enabling the site first.

## Files

- `manifest.json` — Manifest V3 definition
- `background.js` — auto-inject on enabled http/https origins
- `popup.html` / `popup.js` — enable/disable current site and run manually
- `devtools.html` / `devtools.js` — DevTools registration and auto-run
- `devtools-common.js` — shared DevTools eval helpers
- `panel.html` / `panel.js` — JM Tracker DevTools panel
- `jm-time-tracker-fixed.user.js` — the tracker source script

## Notes

- The extension keeps the same `localStorage` keys, so existing cached weeks and ledger remain available.
- If you edit `jm-time-tracker-fixed.user.js`, reload the extension on `chrome://extensions` and reload the timesheet page.
