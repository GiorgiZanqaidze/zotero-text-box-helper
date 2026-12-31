# Text Box Helper for Zotero

A small Zotero plugin that lets AI assistants add text boxes and drawings to PDFs. Zotero connectors for AI (MCP servers) can create sticky notes but not text or ink annotations. The AI creates a sticky note with a special tag, and this plugin turns it into real annotations.

## Files

- `src/bootstrap.js`: text boxes, drawings, startup and shutdown. Plain JavaScript, no dependencies and no build step
- `src/notes.js`: shows the comment of an annotation on hover. It never marks other words: the owner had that ("My words", 1.3 to 1.13) and did not want it
- `src/lookup.js`: look up a word with G (Google), Y (YouGlish) or C (Claude; C + X also opens the chat), or from the right-click menu. Finds the selected text or the word under the mouse, and its sentence. No popup button: the owner asked for that. The keys listen in the reader's windows, never while typing. Zotero itself uses H, S and (while reading aloud) U
- `src/panel.js`: `WebPanel`, one floating panel with a tab for each service, in the Zotero window (the reader's own iframe blocks all web pages)
- `src/google.js`, `src/youglish.js`: the two tabs of the panel: title, key, color and address
- `src/claude.js`: asks Claude, in the chat that the user saved. With a session ID (pref `textBoxHelper.claudeSession`), C runs `claude -p --cloud <id>` with the question in stdin. That is the official way to send a message to a cloud session. The owner wants C to send at once, without Enter and without leaving the book (he did not like saving words for later), and C + X to open the chat too. Without a session ID it opens Claude Desktop: only `claude://claude.ai/new` takes a `q`, so for a saved chat (pref `textBoxHelper.claudeChat`) it copies the question and, on Windows, presses Ctrl+V with ctypes when `claude.exe` is the active window. It never presses Enter there. `launchWithURI` skips Zotero's "Open the claude link?" question, for our own links only. No Claude panel or toolbar button and no API key: the owner does not want them
- `src/update.js`: updates this plugin on request, from the Tools menu or with a sticky note tagged `update-plugin`. Nothing may run after `install()`, because Zotero stops the old version there
- `src/youglish.html`: the page in the YouGlish tab. It holds the YouGlish widget in an iframe, because the widget URL (`emb=1`) redirects to the full site outside a frame. The word comes after the `#`: the `<browser>` can run in another process, where `contentDocument` is null. Below 520px of height it loads the compact widget (no search box and title), and it limits the width so that the video doesn't push the captions out
- `src/manifest.json`: plugin manifest
- `updates.json`: update manifest that Zotero reads from the `main` branch
- `test/test.js`: tests against a small fake Zotero
- `.github/workflows/release.yml`: when a new version reaches `main`, GitHub tests it, builds the `.xpi` and makes the release. So a release is a merged pull request with a new version in `src/manifest.json` and `updates.json`. The owner merges it
- `README.md`: for users. `AI-INSTRUCTIONS.md`: the note format, for AI assistants
- `docs/examples.png`: preview of the shapes, drawn outside Zotero
- `text-box-helper.xpi`: build output, ignored by git

## Commands

```bash
node test/test.js
cd src && zip -X ../text-box-helper.xpi manifest.json bootstrap.js notes.js panel.js youglish.js youglish.html claude.js google.js lookup.js update.js icon48.png icon96.png
```

On Windows without `zip`, use any tool that puts all these files at the top level of the archive. The `.xpi` is a normal zip file.

## How it works

1. `startup()` registers a `Zotero.Notifier` observer for item `add` and `modify` events.
2. `convert(id)` continues only for sticky notes (`annotationType == "note"`) tagged `make-textbox` or `make-drawing`.
3. It waits 300 ms, then builds the new annotations from the note's comment and position.
4. It saves all new annotations in one database transaction, then erases the note. If anything fails, the note stays and the error goes to the Zotero log.

For drawings, `parseShape` checks the JSON, `build` turns each shape into strokes, `solid` and `shade` make fills out of pen strokes, and `drawing` groups strokes by color and width in three layers: shadows, fills, lines. Labels become text annotations.

## How the notes on hover work

1. `load(itemID)` reads the annotations of the PDF that have a comment.
2. Every 700 ms, `update()` goes through the open readers and gives each view its notes. `Zotero.Notifier` clears the cache when something changes.
3. One `mousemove` listener in each view turns the mouse position into a place in the PDF (`Lookup.inView`) and shows the smallest note there. While an annotation is selected, Zotero shows its own popup, so the box stays hidden.

Nothing is saved. It uses internal parts of the reader: `Zotero.Reader._readers`, `_internalReader._primaryView`, `_pages`, `_pdfPages[n].chars` and `originalPage.viewport.transform`. Check these first when a new Zotero version breaks it.

It was tested in Chromium with the real reader of Zotero 10.0.11: clone zotero/reader at the commit that the Zotero tag points to, run `npm ci` and `npm run build:zotero`, then open `build/zotero/reader.html` with React from `node_modules`.

## Things learned the hard way

- **Erase the sticky note in its own transaction, after the new annotations are saved.** In one shared transaction, Zotero's reader handles the "add" event first, sees that the note is already gone from its list, and never removes the note's icon from the screen. (A longer delay did not help; 1.2.0 to 1.3.1 had this bug.)
- **PDF coordinates start at the bottom left, y pointing up.** The JSON format uses the note's top-left corner with y pointing down. The conversion is `left + x`, `top - y`.
- **Text boxes need extra height** (`1.4 * size` per line, plus `0.4 * size`). With less, letters with tails are cut off.
- `annotationType` must be set before the other annotation fields, and cannot be changed later.
- `annotationColor` must be lowercase `#rrggbb`. `annotationSortIndex` must look like `00027|000100|00492`; it counts up inside one drawing to keep the parts in order.
- Zotero limits an annotation position to 65,000 characters. The plugin stops at 60,000, and at 60 parts in one drawing.
- Ink annotations cannot be filled, so fills are many 3 pt strokes. They cover the text under them.

## Rules

- Never change the plugin ID `text-box-helper@local.example`. Installed copies would stop getting updates.
- Never touch annotations that don't have one of the two tags.
- Never run note content as code. It is data only.
- No network requests and no data collection. The README promises this. The only exceptions are opening youglish.com and google.com in a panel (or the browser) and a question to the user's own Claude chat when the user clicks or presses a key.
- When the note format changes, update `AI-INSTRUCTIONS.md`, the comment at the top of `bootstrap.js` and the tests.

## Release checklist

1. Change the version in `src/manifest.json` and in `updates.json` (both the version and the link). The tests check that they match.
2. Run the tests, build the `.xpi` and try it in Zotero.
3. Create the GitHub release `vX.Y.Z` with `text-box-helper.xpi` attached, then push `updates.json` to `main`. The other way round, users would get a broken update link.

`strict_max_version` is `11.*`. For a new major Zotero version, test first, then raise it in both files. If the code does not change, no new release is needed: `updates.json` on `main` is enough, also for people who already have the plugin.

Zotero plans to stop `loadSubScript` from loading a plugin's own files. Then use `loadSubScriptWithOptions(url, { target, allowUnsafeURL: true })`; see "Zotero 11 for Developers".
