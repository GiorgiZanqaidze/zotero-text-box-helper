/* Claude: a chat with Claude (claude.ai) next to the book.
 *
 * The button in the reader's toolbar shows and hides the chat. In the right-click
 * menu, "Ask Claude about ..." starts a new chat with a question about the word or
 * the selected text. The user reads the question and sends it.
 *
 * It is the normal claude.ai page, where the user signs in. This plugin does not see
 * the chat or the password, and it needs no API key.
 */
var ClaudeChat = {
	URL: "https://claude.ai/new",
	MAX_TEXT: 1500,
	panel: new WebPanel({
		title: "Claude",
		pref: "textBoxHelper.claudePanel",
		color: "#3d3d3a",
		width: 460,
		height: 700,
		minWidth: 320,
		minHeight: 360,
		keep: true,
	}),

	on(pluginID, type, handler) {
		Zotero.Reader.registerEventListener(type, (event) => {
			try {
				handler(event);
			}
			catch (e) {
				Zotero.logError(e);
			}
		}, pluginID);
	},

	// Calls add(reader, text, sentence, append) for a right-click on a word,
	// on selected text or on a highlight
	onMenu(pluginID, add) {
		this.on(pluginID, "createViewContextMenu", ({ reader, params, append }) => {
			let text = this.selected(reader, params);
			let word = !text && YouGlish.wordAt(reader, params.x, params.y);
			if (text || word) add(reader, text || word, word ? this.sentenceAt(reader, params) : "", append);
		});
		this.on(pluginID, "createAnnotationContextMenu", ({ reader, params, append }) => {
			let attachment = Zotero.Items.get(reader.itemID);
			let item = params.ids.length == 1 && attachment
				&& Zotero.Items.getByLibraryAndKey(attachment.libraryID, params.ids[0]);
			let text = item && ["highlight", "underline"].includes(item.annotationType) && this.clean(item.annotationText);
			if (text) add(reader, text, this.sentenceAt(reader, params), append);
		});
	},

	register(pluginID) {
		this.on(pluginID, "renderToolbar", ({ reader, doc, append }) => {
			append(this.button(reader, doc));
		});
		// PDFs that are already open have drawn their toolbar before
		for (let reader of Zotero.Reader._readers) {
			let doc = reader._iframeWindow?.document;
			let place = doc?.querySelector(".toolbar .custom-sections");
			if (!place || doc.querySelector(".tbh-claude")) continue;
			let section = doc.createElement("div");
			section.className = "section";
			section.append(this.button(reader, doc));
			place.append(section);
		}
		this.onMenu(pluginID, (reader, text, sentence, append) => append(this.menuItem(reader, text, sentence)));
	},

	stop() {
		this.panel.closeAll();
		for (let reader of Zotero.Reader._readers) {
			reader._iframeWindow?.document?.querySelector(".tbh-claude")?.remove();
		}
	},

	button(reader, doc) {
		let button = doc.createElement("button");
		button.className = "toolbar-button tbh-claude";
		button.textContent = "Claude";
		button.title = "Show or hide the chat with Claude";
		button.style.cssText = "width:auto;padding:0 8px;font-size:13px;";
		button.addEventListener("click", () => this.toggle(reader));
		return button;
	},

	menuItem(reader, text, sentence) {
		let label = `Ask Claude about “${text.length > 30 ? text.slice(0, 29) + "…" : text}”`;
		return { label, onCommand: () => this.open(reader, this.question(text, sentence, this.title(reader))) };
	},

	question(text, sentence, title) {
		let lines = [`What does “${text}” mean here? Explain it shortly, in simple words.`];
		// A long text is its own context
		if (sentence && sentence != text && sentence.includes(text)) lines.push(`The sentence: “${sentence}”`);
		if (title) lines.push(`I am reading: ${title}`);
		return lines.join("\n\n");
	},

	title(reader) {
		try {
			let attachment = Zotero.Items.get(reader.itemID);
			return (attachment.parentItem || attachment).getField("title") || "";
		}
		catch (e) {
			return "";
		}
	},

	toggle(reader) {
		if (!this.panel.toggle(reader._window || Zotero.getMainWindow())) this.open(reader);
	},

	open(reader, question) {
		let url = this.URL + (question ? "?q=" + encodeURIComponent(question) : "");
		try {
			this.panel.show(reader._window || Zotero.getMainWindow(), Services.io.newURI(url), url);
		}
		catch (e) {
			Zotero.logError(e);
			Zotero.launchURL(url);
		}
	},

	clean(text) {
		text = (text || "").normalize("NFKC").replace(/\s+/g, " ").trim();
		return text.length > this.MAX_TEXT ? text.slice(0, this.MAX_TEXT) + "…" : text;
	},

	// The selected text, if the click was on it
	selected(reader, { x, y }) {
		if (reader.type != "pdf") return "";
		for (let view of YouGlish.views(reader)) {
			let point = YouGlish.toPage(view, x, y);
			let ranges = (view._selectionRanges || []).filter(range => !range.collapsed);
			let hit = point && ranges.some(range => range.position?.pageIndex == point.pageIndex
				&& YouGlish.inside(range.position.rects, point));
			if (hit) return this.clean(ranges.map(range => range.text).join(" "));
		}
		return "";
	},

	// The sentence around the clicked letter
	sentenceAt(reader, { x, y }) {
		if (reader.type != "pdf") return "";
		for (let view of YouGlish.views(reader)) {
			let point = YouGlish.toPage(view, x, y);
			let chars = point && view._pdfPages[point.pageIndex]?.chars;
			if (!chars) continue;
			let index = chars.findIndex(char => YouGlish.inside([char.inlineRect || char.rect], point));
			if (index < 0) continue;
			let ends = char => char.paragraphBreakAfter
				|| (/[.!?]/.test(char.c) && (char.spaceAfter || char.lineBreakAfter));
			let start = index, end = index;
			while (start > 0 && !ends(chars[start - 1])) start--;
			while (end < chars.length - 1 && !ends(chars[end])) end++;
			let text = "";
			for (let char of chars.slice(start, end + 1)) {
				// The hyphen of a word that is split between two lines
				if (char.ignorable) continue;
				text += char.c + (char.spaceAfter || char.lineBreakAfter ? " " : "");
			}
			return this.clean(text);
		}
		return "";
	},
};
