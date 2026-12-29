# Instructions for AI assistants

The user has the Zotero plugin **Text Box Helper**. It turns tagged sticky notes in a PDF into text boxes and drawings. Create the sticky note with your Zotero tool, and the plugin does the rest while Zotero is open.

## Text box

Create a sticky note with:

- **comment:** the text (line breaks are kept)
- **tag:** `make-textbox`
- **optional tag:** `size-12` for the font size in points, 6 to 48 (default 10)
- **color:** the text color

The top-left corner of the text box is the top-left corner of the sticky note.

## Drawing

Create a sticky note with the tag `make-drawing` and JSON as its comment:

```json
{"w": 1.5, "c": "#2ea8e5", "size": 9, "s": [
  ["person", 0, 5, 24, 46, "User"],
  ["arrow", 34, 28, 78, 28, "HTTP"],
  ["round", 82, 8, 80, 40, "API", {"c": "#a28ae5", "fill": "gradient", "shadow": true, "tc": "#333333"}],
  ["arrow", 166, 28, 206, 28, {"dash": true}],
  ["db", 210, 4, 50, 48, "Data", {"c": "#f19837", "fill": "solid"}]
]}
```

Top level: `w` pen width, `c` color, `size` label font size, `s` list of shapes. Only `s` is required. Without `c`, the note's own color is used.

A shape is `[kind, numbers..., "label", {options}]`. The label and the options may be left out.

| Kind | Numbers |
|---|---|
| `line`, `arrow`, `arrow2` (arrow at both ends) | x1, y1, x2, y2 |
| `curve`, `curvearrow` | x1, y1, cx, cy, x2, y2 (bends towards cx, cy) |
| `path`, `polygon` (closed) | x, y, x, y, ... |
| `rect`, `round`, `diamond`, `db`, `cloud`, `person`, `check`, `cross`, `star` | x, y, width, height |
| `ellipse` | cx, cy, rx, ry |
| `text` | x, y, then the words as the label |

| Option | Meaning |
|---|---|
| `c`, `w` | color (`#rrggbb`) and pen width of this shape |
| `dash` | `true` for a dashed line |
| `fill` | `"solid"`, `"gradient"` or `"hatch"` |
| `fc` | fill color (default: a light tint of `c`) |
| `shadow` | `true` for a drop shadow |
| `size`, `tc` | font size and color of the label |

## Word meanings

The plugin also marks words that the user has looked up, everywhere in the same PDF, and shows the meaning on hover. It finds them in the comments of highlights and underlines. When the user asks for the meaning or translation of a word, write the comment so that the plugin understands it:

- One word or short phrase marked: `strive: to try very hard`
- A longer passage marked: one line for each word, `word: meaning`. The word must appear in the marked text.

Use at most 3 words before the colon. Put other explanations on their own lines.

## Update the plugin

When the user asks you to update this plugin, create a sticky note with the tag `update-plugin` anywhere in one of their PDFs (version 1.11.0 or newer). The plugin removes the note, then installs the newest version from its GitHub releases. Do this only when the user asks.

## Coordinates

- Units are **PDF points**, starting at the sticky note's **top-left corner**. x goes right, y goes **down**.
- A sticky note is 22 × 22 points. If your tool places it by its center, the corner is 11 points up and 11 points left of that spot.
- If your tool uses positions from 0 to 1, multiply by the page width and height in points. Get the page size from the PDF. Do not assume A4 or Letter.

## Good habits

- Look at the page as an image first and use empty space. Fills cover the text under them.
- Labels are about 0.55 × font size wide per letter, a little more for some scripts. Leave room or use a line break.
- Use a dark label color (`tc`) on filled shapes.
- Keep it small: a drawing may become at most 60 annotations. Each color and pen width is one, each label is one, and each gradient adds up to 6.
- Wait about 2 seconds, then check that the sticky note is gone. **If it is still there, it failed:** the plugin is missing or older than 1.2.1, the PDF library is read-only, or the JSON is wrong. Do not send the same note again. Fix or delete it first.
- A drawing is saved as several annotations. To remove one, delete all its parts, and only parts that you made yourself.
