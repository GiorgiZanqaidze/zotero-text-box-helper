<img src="docs/icon.svg" width="96" alt="">

# Text Box Helper for Zotero

Let your AI assistant write and draw in your PDFs, and see the meaning of every word you have looked up.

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

## My words

Reading in a foreign language? Look up a word once, and the plugin marks it **everywhere in the PDF**. Move the mouse over a mark to see its meaning.

![Marked words with their meaning](docs/my-words.png)

You don't have to do anything special. A word is yours when you highlight or underline it and write a comment:

- Mark one word or a short phrase (up to 3 words) and write the meaning as the comment.
- Or mark a whole sentence and write one word per line, like `elucidate: to explain clearly`.

Other forms are found too: *strive* also finds *strives* and *striving*. This works for English. In other languages, only the same form is found.

**Notes without a click:** hold the mouse over any highlight, underline, sticky note or image annotation, and you see its comment.

The marks are only on your screen. They are not saved in the PDF or in your library. To turn them off, use **Tools → Mark My Words in PDFs**.

## Look up a word

Point at a word in a PDF and press a key. No click is needed.

| Key | Opens |
| --- | --- |
| **G** | [Google](https://www.google.com): the meaning in this sentence, in simple English, with synonyms (AI Mode) |
| **Y** | [YouGlish](https://youglish.com): real people say the word in YouTube videos |
| **C** | [Claude Desktop](https://claude.ai/download): ask about it in a chat |
| **Esc** | Closes the Google and YouGlish panel |

For a phrase or a sentence, select it first. You can also right-click a word, a selected text or a highlight: the same three are in the menu.

Google and YouGlish open in one panel with tabs, inside Zotero. Click the other tab to see the same word there. Drag the panel by its bar, or pull an edge or a corner to resize it. Zotero remembers its size and place. **↗** opens the page in your browser.

![A word in a PDF, and the YouGlish panel that says it](docs/youglish.png)

*Preview, made outside Zotero. The video is covered here.*

The keys do nothing while you type. With a non-Latin keyboard layout, the place of the key counts. To turn the keys off, set `extensions.zotero.textBoxHelper.lookupKeys` to `false` (a new boolean) in Zotero's config editor.

**Google:** if it asks whether you are a robot, answer it once in the panel. You can ask more there, for example for a translation.

**Claude:** copy the link of a chat (from the address bar on claude.ai), choose **Tools → Set My Claude Chat…** in Zotero and paste it. Now **C** opens that chat in Claude Desktop and writes your question there: the word, its sentence, the book and the page. Read it and press Enter. Without a saved chat, every question opens a new one. You need no API key.

On Windows, the plugin pastes the question with Ctrl+V, only when Claude is the active window. If the question comes too early, before the chat is ready, set `extensions.zotero.textBoxHelper.claudeWait` (a number, in milliseconds, normally 1500) higher in the config editor. On macOS and Linux, paste it yourself.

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

- It changes only sticky notes with the tag `make-textbox` or `make-drawing`. For *My words* and the notes on hover it reads your annotations and their comments, and changes nothing.
- When it converts a note, it **permanently erases that sticky note** and keeps the new annotation. If something goes wrong, the note stays.
- It collects nothing and sends nothing by itself. Only when you press Y or choose the YouGlish menu item, the panel opens that word on youglish.com, which plays a YouTube video ([YouTube terms](https://www.youtube.com/t/terms)). G or the Google menu item sends the word and its sentence to Google. C or the Claude menu item opens Claude Desktop with your question. For a saved chat, the question is copied to your clipboard. It is sent only when you press Enter there. The plugin does not see your chat. Zotero itself checks this repository for updates, and so does the plugin when you choose **Update Text Box Helper**.
- This plugin is not connected to YouGlish, Google or Anthropic in any way.
- Drawings are read as plain data (JSON) and never run as code.
- Like every Zotero plugin, it has full access to Zotero. The code is short, so you can read it first: [src](src).

## Known limits

- One drawing becomes several annotations: one for each color and pen width, and one for each label. The limit is 60.
- Fills are made of pen strokes, so they cover the text under them. Draw in empty space.
- *My words* finds words on the pages you open, in PDFs only, and only with words from the same PDF. It uses internal parts of Zotero's reader, so a Zotero update could break it until the plugin is updated.
- In a synced or group library, install the plugin on one computer only, or the same note could be converted twice.

## Development

No dependencies and no build tools, only Node.js for the tests.

```bash
node test/test.js
cd src && zip -X ../text-box-helper.xpi manifest.json bootstrap.js words.js panel.js youglish.js youglish.html claude.js google.js lookup.js update.js icon48.png icon96.png
```

For a new release, change the version in `src/manifest.json` and in `updates.json` (also in its link), then attach the new `.xpi` to a GitHub release.

Problems and ideas are welcome in [Issues](https://github.com/GiorgiZanqaidze/zotero-text-box-helper/issues).

## Credits

Made by Giorgi Zankaidze with Claude. [MIT license](LICENSE). This is an independent plugin, not an official Zotero product.
