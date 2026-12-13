# Home Hub launcher: handoff notes

This repo is ONLY the home-screen launcher for Graham Home Hub. The Home Hub app itself (maintenance, hurricane prep,
pet care, subscriptions, library, budget) is a Google Apps Script web app + Google Sheets on Mat's personal Google
account, shared with Emily. Its code is not in GitHub: edit it in the Apps Script editor.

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
