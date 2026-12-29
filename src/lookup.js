/* Look up a word in the PDF: its meaning (Google), its sound (YouGlish), or ask Claude.
 *
 * Point at a word, or select text, and press G, Y or C. Or right-click it. All three
 * open in one panel with tabs (panel.js). Esc closes it. Nothing is sent before that.
 * If the user saved a Claude chat, C opens it in Claude Desktop instead.
 */
var Lookup = {
	PREF_KEYS: "textBoxHelper.lookupKeys",
	MAX_TEXT: 1500,
	services: [GoogleMeaning, YouGlish, ClaudeChat],

	panel: new WebPanel({
		pref: "textBoxHelper.panel",
		width: 460,
		height: 620,
		// YouTube wants its player to be at least 200 x 200
		minWidth: 320,
		minHeight: 400,
		tabs: [GoogleMeaning, YouGlish, ClaudeChat],
		onTab: (win, id) => Lookup.showTab(win, id),
		onHide: win => Lookup.focusPDF(win),
	}),

	// window -> the last lookup in it
	last: new Map(),
	hooks: new Map(),
	mouse: null,

	register(pluginID) {
		let on = (type, handler) => Zotero.Reader.registerEventListener(type, (event) => {
			try {
				handler(event);
			}
			catch (e) {
				Zotero.logError(e);
			}
		}, pluginID);

		on("createViewContextMenu", ({ reader, params, append }) => {
			let found = this.find(reader, view => this.toPage(view, params.x, params.y));
			if (found) this.addItems(reader, found, append);
		});
		on("createAnnotationContextMenu", ({ reader, params, append }) => {
			let found = this.find(reader, view => this.toPage(view, params.x, params.y));
			let marked = params.ids.length == 1 && this.clean(this.annotated(reader, params.ids[0]));
			// YouGlish can't say a long passage: it gets the word under the mouse
			if (marked) found = { text: marked, sentence: found?.sentence || "", word: found?.text };
			if (found) this.addItems(reader, found, append);
		});
	},

	start() {
		this.timer = setInterval(() => this.hookReaders(), 700);
		this.hookReaders();
	},

	stop() {
		clearInterval(this.timer);
		for (let remove of this.hooks.values()) remove();
		this.hooks.clear();
		this.panel.closeAll();
		this.last.clear();
		this.mouse = null;
	},

	window(reader) {
		return reader._window || Zotero.getMainWindow();
	},

	addItems(reader, found, append) {
		for (let service of this.services) {
			let text = service == YouGlish ? YouGlish.accept(found.text) || YouGlish.accept(found.word) : found.text;
			if (!text) continue;
			let short = text.length > 30 ? text.slice(0, 29) + "…" : text;
			append({
				label: `${service.label(short)} (${service.key.toUpperCase()})`,
				onCommand: () => this.open(reader, service, { ...found, text }),
			});
		}
	},

	// ---- Open ----

	open(reader, service, { text, sentence }) {
		let win = this.window(reader);
		// A long text is its own context
		if (sentence == text || !sentence?.includes(text)) sentence = "";
		let lookup = { text, sentence, title: this.title(reader), word: YouGlish.accept(text), reader };
		this.last.set(win, lookup);
		this.load(win, service, lookup);
	},

	load(win, service, lookup) {
		if (service == YouGlish && !lookup.word) return;
		let address;
		try {
			if (service == ClaudeChat) {
				if (ClaudeChat.toDesktop(lookup)) return;
				let page = this.panel.page(win, service.id);
				if (page && ClaudeChat.inChat(page.browser.currentURI?.spec)) {
					page.about = lookup.text;
					this.panel.show(win, service.id);
					this.panel.say(win, ClaudeChat.ask(win, page.browser, lookup));
					return;
				}
			}
			address = service.open(lookup);
			this.panel.load(win, service.id, {
				uri: Services.io.newURI(address.uri), outside: address.outside, about: lookup.text,
			});
			// So that Enter sends the question
			if (service == ClaudeChat) this.panel.page(win, service.id).browser.focus();
		}
		catch (e) {
			// Better in the browser than not at all
			Zotero.logError(e);
			if (address) Zotero.launchURL(address.outside);
		}
	},

	// A click on a tab: the same word there. An open chat with Claude stays as it is.
	showTab(win, id) {
		let service = this.services.find(service => service.id == id);
		let lookup = this.last.get(win);
		let page = this.panel.page(win, id);
		let desktop = service == ClaudeChat && Zotero.Prefs.get(ClaudeChat.PREF_CHAT);
		if (page && !desktop && (service == ClaudeChat || page.about == lookup?.text)) this.panel.show(win, id);
		else if (lookup && (service != YouGlish || lookup.word)) this.load(win, service, lookup);
		else this.home(win, service);
	},

	home(win, service) {
		if (service == ClaudeChat && ClaudeChat.toDesktop()) return;
		this.panel.load(win, service.id, { uri: Services.io.newURI(service.HOME), outside: service.HOME });
	},

	toggleClaude(win) {
		if (ClaudeChat.toDesktop()) return;
		if (this.panel.visible(win) == ClaudeChat.id) this.panel.hide(win);
		else if (this.panel.page(win, ClaudeChat.id)) this.panel.show(win, ClaudeChat.id);
		else this.home(win, ClaudeChat);
	},

	// Back to the book, so that the keys work there again
	focusPDF(win) {
		try {
			this.last.get(win)?.reader._internalReader._primaryView._iframeWindow.focus();
		}
		catch (e) {
			// The PDF is closed
		}
	},

	// ---- Keys ----

	hookReaders() {
		let windows = new Set();
		for (let reader of Zotero.Reader._readers) {
			try {
				if (reader.type != "pdf") continue;
				let outer = reader._iframeWindow;
				if (outer) {
					windows.add(outer);
					if (!this.hooks.has(outer)) this.hook(outer, { keydown: event => this.onKey(reader, event) });
				}
				for (let view of this.views(reader)) {
					let win = view._iframeWindow && MyWords.safe(view._iframeWindow);
					if (!win) continue;
					windows.add(win);
					if (this.hooks.has(win)) continue;
					this.hook(win, {
						keydown: event => this.onKey(reader, event),
						mousemove: (event) => {
							this.mouse = { view, x: event.clientX, y: event.clientY };
						},
						mouseout: (event) => {
							// Out of the PDF, for example over the panel
							if (!event.relatedTarget) this.mouse = null;
						},
					});
				}
			}
			catch (e) {
				// The reader is opening or closing
			}
		}
		for (let [win, remove] of this.hooks) {
			if (windows.has(win)) continue;
			remove();
			this.hooks.delete(win);
		}
	},

	hook(win, listeners) {
		for (let [type, listener] of Object.entries(listeners)) win.addEventListener(type, listener, true);
		this.hooks.set(win, () => {
			try {
				for (let [type, listener] of Object.entries(listeners)) win.removeEventListener(type, listener, true);
			}
			catch (e) {
				// The window is already closed
			}
		});
	},

	onKey(reader, event) {
		try {
			if (event.ctrlKey || event.altKey || event.metaKey || event.shiftKey || event.repeat || event.isComposing) return;
			if (event.target.closest?.("input, textarea, select, [contenteditable]:not([contenteditable=false])")) return;
			let win = this.window(reader);
			// Zotero uses Esc too, so it still gets it
			if (event.key == "Escape") {
				this.panel.hide(win);
				return;
			}
			if (Zotero.Prefs.get(this.PREF_KEYS) === false) return;
			let service = this.services.find(service => service.key == this.letter(event));
			if (!service) return;
			let found = this.selection(reader) || this.pointed(reader) || this.last.get(win);
			if (!found && service != ClaudeChat) return;
			event.preventDefault();
			event.stopPropagation();
			if (found) this.open(reader, service, found);
			else this.toggleClaude(win);
		}
		catch (e) {
			Zotero.logError(e);
		}
	},

	// With a Georgian or another non-Latin keyboard, the place of the key counts
	letter({ key, code }) {
		return /^[a-z]$/i.test(key) ? key.toLowerCase() : (/^Key([A-Z])$/.exec(code)?.[1] || "").toLowerCase();
	},

	// ---- What is in the PDF ----

	// The text at a point: the selected text, or the word, with its sentence
	find(reader, toPoint) {
		if (reader.type != "pdf") return null;
		for (let view of this.views(reader)) {
			let point = toPoint(view);
			if (!point) continue;
			let ranges = this.ranges(view);
			if (ranges.some(range => range.position?.pageIndex == point.pageIndex && this.inside(range.position.rects, point))) {
				return this.selection(reader);
			}
			let chars = view._pdfPages[point.pageIndex]?.chars;
			let token = chars && MyWords.tokens(chars).find(token => this.inside(token.rects, point));
			let text = token && YouGlish.accept(token.text);
			if (text) return { text, sentence: this.sentence(chars, point) };
		}
		return null;
	},

	selection(reader) {
		for (let view of this.views(reader)) {
			let ranges = this.ranges(view);
			let text = this.clean(ranges.map(range => range.text).join(" "));
			if (!text) continue;
			let { pageIndex, rects } = ranges[0].position || {};
			let chars = view._pdfPages?.[pageIndex]?.chars;
			let [x1, y1, , y2] = rects?.[0] || [];
			// Around the first selected letter
			let point = { x: x1 + 2, y: (y1 + y2) / 2 };
			return { text, sentence: chars && rects?.length ? this.sentence(chars, point) : "" };
		}
		return null;
	},

	pointed(reader) {
		let { mouse } = this;
		if (!mouse || !this.views(reader).includes(mouse.view)) return null;
		return this.find(reader, view => view == mouse.view && this.inView(view, mouse.x, mouse.y));
	},

	ranges(view) {
		return Array.from(view._selectionRanges || []).filter(range => !range.collapsed);
	},

	annotated(reader, key) {
		let attachment = Zotero.Items.get(reader.itemID);
		let item = attachment && Zotero.Items.getByLibraryAndKey(attachment.libraryID, key);
		return item && ["highlight", "underline"].includes(item.annotationType) ? item.annotationText : "";
	},

	sentence(chars, point) {
		let index = chars.findIndex(char => this.inside([char.inlineRect || char.rect], point));
		if (index < 0) return "";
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

	clean(text) {
		text = (text || "").normalize("NFKC").replace(/\s+/g, " ").trim();
		return text.length > this.MAX_TEXT ? text.slice(0, this.MAX_TEXT) + "…" : text;
	},

	views(reader) {
		return ["_primaryView", "_secondaryView"].map(name => reader._internalReader?.[name]).filter(Boolean);
	},

	inside(rects, { x, y }) {
		for (let i = 0; i < rects.length; i++) {
			let r = rects[i];
			if (x >= r[0] - 1 && x <= r[2] + 1 && y >= r[1] - 1 && y <= r[3] + 1) return true;
		}
		return false;
	},

	// Position in the reader window -> { pageIndex, x, y } in PDF coordinates
	toPage(view, x, y) {
		if (!view._iframe) return null;
		let frame = MyWords.safe(view._iframe).getBoundingClientRect();
		x -= frame.left;
		y -= frame.top;
		if (x < 0 || y < 0 || x > frame.width || y > frame.height) return null;
		return this.inView(view, x, y);
	},

	// Position in the view itself -> the same
	inView(view, x, y) {
		if (!view._pages) return null;
		for (let i = 0; i < view._pages.length; i++) {
			let page = view._pages[i].originalPage;
			let div = MyWords.safe(page.div);
			let box = div.getBoundingClientRect();
			if (x < box.left || x > box.right || y < box.top || y > box.bottom) continue;
			let [a, b, c, d, e, f] = Array.from({ length: 6 }, (_, j) => page.viewport.transform[j]);
			let px = x - box.left - div.clientLeft - e, py = y - box.top - div.clientTop - f;
			let k = a * d - b * c;
			return { pageIndex: page.id - 1, x: (d * px - c * py) / k, y: (a * py - b * px) / k };
		}
		return null;
	},
};
