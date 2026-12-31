<img src="docs/icon.svg" width="96" alt="">

# Text Box Helper for Zotero

Let your AI assistant write and draw in your PDFs, and look up words while you read.

Many Zotero connectors for AI (MCP servers) can add highlights and sticky notes, but not text boxes or drawings. This small plugin fills that gap. The AI adds a sticky note with a special tag, and the plugin turns it into a real Zotero annotation at the same place.

![Shapes, colors, fills, shadows and labels](docs/examples.png)

*Preview of the shapes, made outside Zotero. Small details may look different in your PDF.*

## What it can add

- **Text boxes** in any language, with a font size you choose
- **Shapes:** boxes, databases, clouds, people, diamonds, stars, check marks, crosses, circles, polygons
- **Lines:** straight, curved or dashed, with or without arrows
- **Shading:** solid, gradient, slanted lines, drop shadows
- **Labels** inside shapes

The results are normal Zotero text and ink annotations. You can move, recolor or delete them.

## See your notes without a click

Hold the mouse over a highlight, an underline, a sticky note or an image annotation, and its comment appears. Click it to edit it in Zotero, as always.

## Look up a word

Point at a word in a PDF and press a key. No click is needed.

| Key | Opens |
| --- | --- |
| **G** | [Google](https://www.google.com): the meaning in this sentence, in simple English, with synonyms (AI Mode) |
| **Y** | [YouGlish](https://youglish.com): real people say the word in YouTube videos |
| **C** | Nothing: it sends a question about the word to your Claude chat, and you stay in the book |
| **C + X** | The same, and it opens the chat |
| **Esc** | Closes the Google and YouGlish panel |

For a phrase or a sentence, select it first. You can also right-click a word, a selected text or a highlight: the same three are in the menu.

Google and YouGlish open in one panel with tabs, inside Zotero. Click the other tab to see the same word there. Drag the panel by its bar, or pull an edge or a corner to resize it. Zotero remembers its size and place. **↗** opens the page in your browser.

![A word in a PDF, and the YouGlish panel that says it](docs/youglish.png)

*Preview, made outside Zotero. The video is covered here.*

The keys do nothing while you type. With a non-Latin keyboard layout, the place of the key counts. To turn the keys off, set `extensions.zotero.textBoxHelper.lookupKeys` to `false` (a new boolean) in Zotero's config editor.

**Google:** if it asks whether you are a robot, answer it once in the panel. You can ask more there, for example for a translation.

**Claude:** C sends the word, its sentence, the book and the page to one Claude chat, and Claude starts to answer. You stay in the book. To set it up:

1. Install [Claude Code](https://code.claude.com/docs/en/setup) and run `claude auth login` in a terminal. It needs a paid Claude plan, but no API key. The questions count toward the limits of your plan.
2. Get the session ID of the chat. It starts with `cse_` or `session_`. For a session on [claude.ai/code](https://claude.ai/code), open its **⋯** menu and choose **Copy > Session ID**. In a chat where Claude has its own cloud workspace, ask: *What is your CLAUDE_CODE_REMOTE_SESSION_ID?*
3. In Zotero, choose **Tools → Set My Claude Chat…** and paste the session ID and the link of the chat, with a space between them.

For **C + X**, hold C and press X, or press X soon after C.

Without a session ID, C opens [Claude Desktop](https://claude.ai/download) and writes the question in the chat with the saved link, or in a new chat. Read it and press Enter. On Windows, the plugin pastes the question with Ctrl+V, only when Claude is the active window. If the question comes too early, before the chat is ready, set `extensions.zotero.textBoxHelper.claudeWait` (a number, in milliseconds, normally 1500) higher in the config editor. On macOS and Linux, paste it yourself.

## Update

Zotero updates the plugin by itself, usually within a day. To get a new version at once, choose **Tools → Update Text Box Helper**. An AI assistant can do it for you with a sticky note tagged `update-plugin`: the plugin removes the note and updates itself. This works only in your own library, not in a shared group.

## Install

1. Download `text-box-helper.xpi` from the [latest release](https://github.com/GiorgiZanqaidze/zotero-text-box-helper/releases/latest). In Firefox, right-click the link and choose **Save Link As**.
2. In Zotero, open **Tools → Plugins**.
3. Click the gear and choose **Install Plugin From File…**

It is marked as compatible with Zotero 7 to 11. So far, it has been used on Zotero 10 for Windows, and its main features were tested on Zotero 11 for Windows.

## Use it with an AI assistant

You need an AI assistant with a Zotero connector that can create **sticky notes with tags** on a PDF. It was built and tried with a Zotero MCP server whose `zotero_create_annotation` tool accepts `note`, `comment`, `color` and `tags`.

Give your assistant the instructions in [AI-INSTRUCTIONS.md](AI-INSTRUCTIONS.md): paste them into the chat, or into your project or custom instructions. Then ask for things like:

- "Add a text box next to *compliance* with the translation."
- "Circle this word and draw an arrow to it."
- "Draw a small diagram of this section in the empty space on page 5."

## Use it by hand

1. Add a sticky note to a PDF and write your text in it.
2. Add the tag `make-textbox` to the note.

After about a second, the note becomes a text box.

## Privacy and safety

- It changes only sticky notes with the tag `make-textbox` or `make-drawing`. To show your notes it reads your annotations and their comments, and changes nothing.
- When it converts a note, it **permanently erases that sticky note** and keeps the new annotation. If something goes wrong, the note stays.
- It collects nothing and sends nothing by itself. Only when you press Y or choose the YouGlish menu item, the panel opens that word on youglish.com, which plays a YouTube video ([YouTube terms](https://www.youtube.com/t/terms)). G or the Google menu item sends the word and its sentence to Google. C or the Claude menu item sends the word, its sentence, the title of the book and the page to the Claude chat that you saved, with Claude Code on your computer. Without a session ID, it opens Claude Desktop with the question, and only you send it. For a saved chat, the question is then copied to your clipboard. The plugin does not see your chat. Zotero itself checks this repository for updates, and so does the plugin when you choose **Update Text Box Helper**.
- This plugin is not connected to YouGlish, Google or Anthropic in any way.
- Drawings are read as plain data (JSON) and never run as code.
- Like every Zotero plugin, it has full access to Zotero. The code is short, so you can read it first: [src](src).

## Known limits

- One drawing becomes several annotations: one for each color and pen width, and one for each label. The limit is 60.
- Fills are made of pen strokes, so they cover the text under them. Draw in empty space.
- Looking up words and showing notes work only in PDFs. They use internal parts of Zotero's reader, so a Zotero update could break them until the plugin is updated.
- In a synced or group library, install the plugin on one computer only, or the same note could be converted twice.

## Development

No dependencies and no build tools, only Node.js for the tests.

```bash
node test/test.js
cd src && zip -X ../text-box-helper.xpi manifest.json bootstrap.js notes.js panel.js youglish.js youglish.html claude.js google.js lookup.js update.js icon48.png icon96.png
```

For a new release, change the version in `src/manifest.json` and in `updates.json` (also in its link), then attach the new `.xpi` to a GitHub release.

Problems and ideas are welcome in [Issues](https://github.com/GiorgiZanqaidze/zotero-text-box-helper/issues).

## Credits

Made by Giorgi Zankaidze with Claude. [MIT license](LICENSE). This is an independent plugin, not an official Zotero product.
