# Home Hub launcher: handoff notes

This repo is ONLY the home-screen launcher for Graham Home Hub. The Home Hub app itself (maintenance, hurricane prep,
pet care, subscriptions, library, budget) is a Google Apps Script web app + Google Sheets on Mat's personal Google
account, shared with Emily. Its code is backed up in the private repo
artificialfear/home-hub-code, which also has the deploy steps and the tests that run the app and the TARS bridge together. Never put it here.

## Files
- `index.html`: forwards straight to `APP_URL` (the Apps Script `/exec` link). `?add` = setup mode: stays on the page
  with "Add to Home Screen" steps for iPhone and Android, then strips `?add` so the saved icon opens the forwarding page.
- `manifest.json` + `icon-192.png` / `icon-512.png`: the home-screen name, colors and icon (Apps Script pages can't
  set their own icon, which is why this launcher exists).
- `.nojekyll`: makes GitHub Pages serve the files as they are.

## If the app's link changes
Apps Script keeps the same `/exec` link as long as the SAME deployment is updated (Deploy → Manage deployments → pencil
→ New version). If a new deployment is ever made, paste its link into `APP_URL` in index.html and push; the icons
already on phones keep working.

## Deploy
Push to main; GitHub Pages serves https://artificialfear.github.io/home-hub/ (add `?add` to set up a new phone).

## TARS bridge (2026-12-16)
- `apps-script/TarsBridge.gs`: an extra file for the Home Hub's Apps Script project that lets TARS (repo artificialfear/tars) read what's due,
  mark things done and keep a shopping list (it makes a "Shopping" tab the first time something is added). Code.gs and Index.html are unchanged.
- It needs its OWN deployment: Deploy → New deployment → Web app, Execute as Me, Only myself. Leave the app's existing deployment alone; its
  link is the one in index.html. To update the bridge later, edit the TARS deployment → New version. Its link is not kept in this public repo.
- It calls functions in Code.gs (listed at the top of the file). If Code.gs is reworked, run `node tests/bridge_test.js` and check those still exist.
- **Live: version 10 on both deployments (2026-12-17).** Both now show the name "TARS (private link, separate from the app)", so go by access settings and ID. When Code.gs or TarsBridge.gs
  changes, both deployments need the new version.
- Due dates come from `nextDueIdx_` in Code.gs, so items due on a day of the month (the sheet's Day of Month column) match what the app shows.
  When updating the APP, pick its deployment (Execute as User accessing, Anyone with Google account), not the TARS one.
