# upload-page

The TVFS upload page (`/upload.html`) is split into these files so that a person or an AI agent can work on
one part without loading the whole page. The HTML markup stays in `upload.html`.

| File | What it holds |
|---|---|
| `upload.css` | all styles of the page |
| `a11y.js` | switch states for screen readers, dialog focus and Escape |
| `01-core.js` | service worker, PWA install, share target, constants, cookies, state, element refs, hidden inputs |
| `02-views.js` | theme, views (#settings, #check), desktop layout, the card arrangement (cards placed into columns), appearance settings |
| `03-file-check.js` | File Check (ffprobe link inspector) |
| `04-helpers.js` | formatting, resume storage, unfinished uploads, speed visuals, stats engine, reconnect, tri-switch helper |
| `05-settings.js` | expiry pills, chunk settings, auto copy |
| `06-auth.js` | login, logout, delete confirmation |
| `07-recent-sync.js` | Recently uploaded and the multi-device sync of the upload history |
| `08-files-modes.js` | file selection (drop, paste, browse), upload modes (files, folders, create, text, voice), app bar |
| `09-file-list.js` | the list of selected files, pause/kill, reset |
| `10-upload.js` | the upload itself (standard and chunked) |
| `10b-batch-progress.js` | progress of a multi-file upload: the overall block, the short file list, retry of failed files |
| `11-result.js` | result card, copy buttons, errors, status bar polling, notifications, settings sync |
| `12-sharing.js` | "Who can open" and the TVFS Users Only upload |
| `13-arrange.js` | Settings > Layout > Arrange cards: the editor (drag any card into any column, arrows, the phone feed's add / remove); the arrangement itself is in `02-views.js` |
| `background.js` | the animated background canvas |
| `christmas.js`, `christmas.css` | the Christmas theme with snow, on by itself from 24 December to 1 January; on 1 January the wordmark is the new year |

## Rules

- All `.js` files are classic scripts loaded in the order above and share one global scope (no modules,
  no build step). A function declared in any file can be called from event handlers anywhere.
- Code that **runs while the page loads** (top-level statements, immediately invoked functions) may only use
  names declared in the same file or an earlier one. A later file's functions do not exist yet at that moment.
- Every link in `upload.html` carries `?v=`. Before a deploy run `node tools/stamp-assets.js` (in the lab), which
  sets it to a hash of the file, so browsers and Cloudflare load the new version.
