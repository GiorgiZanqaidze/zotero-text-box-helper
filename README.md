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

The marks are only on your screen. They are not saved in the PDF or in your library. To turn them off, use **Tools → Mark My Words in PDFs**.

## Hear a word

Right-click a word in a PDF and choose **Search “word” on YouGlish**. A small [YouGlish](https://youglish.com) panel opens inside Zotero, where real people say the word in YouTube videos. Drag the panel by its blue bar, or pull an edge or a corner to resize it. Zotero remembers its size and place. **Open in browser** shows the full page. To search for a short phrase, select it first and right-click the selection.

![A word in a PDF, and the YouGlish panel that says it](docs/youglish.png)

*Preview, made outside Zotero. The video is covered here.*

## Explain a word

Right-click a word, a selected text or a highlight and choose **Explain “word” with Google**. A panel opens with an answer from Google's AI Mode: the meaning in this sentence, in simple English, with synonyms. You can ask more in the same panel, for example for a translation. If Google asks whether you are a robot, answer it once in the panel.

## Ask Claude

Click **Claude** in the toolbar of a PDF to show or hide a chat with [Claude](https://claude.ai) next to the book. Or right-click a word or a selected text and choose **Ask Claude about “word”**: a new chat opens with a question, the sentence and the title of the book. Check the question, then send it.

It is the normal claude.ai page. You sign in with your own account, and you need no API key. If signing in with Google does not work in the panel, use your email.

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

- It changes only sticky notes with the tag `make-textbox` or `make-drawing`. For *My words* it reads your highlights, underlines and their comments, and changes nothing.
- When it converts a note, it **permanently erases that sticky note** and keeps the new annotation. If something goes wrong, the note stays.
- It collects nothing and sends nothing by itself. Only when you choose the YouGlish menu item, the panel opens that word on youglish.com, which plays a YouTube video ([YouTube terms](https://www.youtube.com/t/terms)). The Google menu item sends the word and its sentence to Google. The Claude panel opens claude.ai, and only when you click. The question is sent when you send it, but its text is already in the address of the page. The plugin does not see your chat or your password. Zotero itself checks this repository for updates.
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
cd src && zip -X ../text-box-helper.xpi manifest.json bootstrap.js words.js panel.js youglish.js youglish.html claude.js google.js icon48.png icon96.png
```

For a new release, change the version in `src/manifest.json` and in `updates.json` (also in its link), then attach the new `.xpi` to a GitHub release.

Problems and ideas are welcome in [Issues](https://github.com/GiorgiZanqaidze/zotero-text-box-helper/issues).

## Credits

Made by Giorgi Zankaidze with Claude. [MIT license](LICENSE). This is an independent plugin, not an official Zotero product.
