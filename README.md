# Text Box Helper for Zotero

Let your AI assistant write and draw in your PDFs.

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

## Install

1. Download `text-box-helper.xpi` from the [latest release](https://github.com/GiorgiZanqaidze/zotero-text-box-helper/releases/latest). In Firefox, right-click the link and choose **Save Link As**.
2. In Zotero, open **Tools → Plugins**.
3. Click the gear and choose **Install Plugin From File…**

It is marked as compatible with Zotero 7 to 10. So far it has been used on Zotero 10 for Windows.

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

- It reacts only to sticky notes with the tag `make-textbox` or `make-drawing`. Everything else is left alone.
- When it converts a note, it **permanently erases that sticky note** and keeps the new annotation. If something goes wrong, the note stays.
- It sends nothing to the internet and collects nothing. Zotero itself checks this repository for updates.
- Drawings are read as plain data (JSON) and never run as code.
- Like every Zotero plugin, it has full access to Zotero. The code is short, so you can read it first: [src/bootstrap.js](src/bootstrap.js).

## Known limits

- One drawing becomes several annotations: one for each color and pen width, and one for each label. The limit is 60.
- Fills are made of pen strokes, so they cover the text under them. Draw in empty space.
- In a synced or group library, install the plugin on one computer only, or the same note could be converted twice.

## Development

No dependencies and no build tools, only Node.js for the tests.

```bash
node test/test.js
cd src && zip -X ../text-box-helper.xpi manifest.json bootstrap.js
```

For a new release, change the version in `src/manifest.json` and in `updates.json` (also in its link), then attach the new `.xpi` to a GitHub release.

Problems and ideas are welcome in [Issues](https://github.com/GiorgiZanqaidze/zotero-text-box-helper/issues).

## Credits

Made by Giorgi Zankaidze with Claude. [MIT license](LICENSE). This is an independent plugin, not an official Zotero product.
