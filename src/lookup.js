/* Look up a word in the PDF: its meaning (Google), its sound (YouGlish), or ask Claude.
 *
 * Point at a word, or select text, and press G, Y or C. Or right-click it. Google and
 * YouGlish open in one panel with tabs (panel.js), and Esc closes it. C saves the word
 * for Claude, and C + X opens Claude Desktop (claude.js). Nothing is sent before that.
 */
var Lookup = {
	PREF_KEYS: "textBoxHelper.lookupKeys",
	MAX_TEXT: 1500,
	// X counts as C + X while C is held, or this soon after it, in milliseconds
	COMBO: 2000,
	lastC: -Infinity,
	services: [GoogleMeaning, YouGlish, ClaudeChat],

	panel: new WebPanel({
		pref: "textBoxHelper.panel",
		width: 460,
		height: 620,
		// YouTube wants its player to be at least 200 x 200
		minWidth: 320,
		minHeight: 400,
		tabs: [GoogleMeaning, YouGlish],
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
			if (marked) found = { ...found, text: marked, word: found?.text };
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
		ClaudeChat.hideToast();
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
				label: `${service.label(short)} (${service == ClaudeChat ? "C + X" : service.key.toUpperCase()})`,
				onCommand: () => this.open(reader, service, { ...found, text }),
			});
		}
	},

	// ---- Open ----

	open(reader, service, found) {
		this.load(this.window(reader), service, this.remember(reader, found));
	},

	remember(reader, { text, sentence, page }) {
		// A long text is its own context
		if (sentence == text || !sentence?.includes(text)) sentence = "";
		let lookup = { text, sentence, page, title: this.title(reader), word: YouGlish.accept(text), reader };
		this.last.set(this.window(reader), lookup);
		return lookup;
	},

	load(win, service, lookup) {
		if (service == ClaudeChat) {
			ClaudeChat.save(lookup);
			this.askClaude();
			return;
		}
		if (service == YouGlish && !lookup.word) return;
		let address;
		try {
			address = service.open(lookup);
			this.panel.load(win, service.id, {
				uri: Services.io.newURI(address.uri), outside: address.outside, about: lookup.text,
			});
		}
		catch (e) {
			// Better in the browser than not at all
			Zotero.logError(e);
			if (address) Zotero.launchURL(address.outside);
		}
	},

	askClaude() {
		ClaudeChat.hideToast();
		ClaudeChat.ask().catch(e => Zotero.logError(e));
	},

	// C: the user stays in the book
	saveForClaude(reader, found) {
		let count = ClaudeChat.save(this.remember(reader, found));
		let short = found.text.length > 30 ? found.text.slice(0, 29) + "…" : found.text;
		ClaudeChat.toast(this.window(reader), `Saved “${short}” for Claude${count > 1 ? ` (${count} saved)` : ""}. C + X opens Claude.`);
	},

	// A click on a tab: the same word there
	showTab(win, id) {
		let service = this.services.find(service => service.id == id);
		let lookup = this.last.get(win);
		let page = this.panel.page(win, id);
		if (page && page.about == lookup?.text) this.panel.show(win, id);
		else if (lookup && (service != YouGlish || lookup.word)) this.load(win, service, lookup);
		else this.panel.load(win, id, { uri: Services.io.newURI(service.HOME), outside: service.HOME });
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
					let win = view._iframeWindow && this.safe(view._iframeWindow);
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
			if (event.ctrlKey || event.altKey || event.metaKey || event.shiftKey || event.isComposing) return;
			if (event.target.closest?.("input, textarea, select, [contenteditable]:not([contenteditable=false])")) return;
			let letter = this.letter(event);
			if (event.repeat) {
				if (letter == "c" && this.lastC > 0) this.lastC = Date.now();
				return;
			}
			let win = this.window(reader);
			// Zotero uses Esc too, so it still gets it
			if (event.key == "Escape") {
				this.panel.hide(win);
				return;
			}
			if (Zotero.Prefs.get(this.PREF_KEYS) === false) return;
			let use = () => {
				event.preventDefault();
				event.stopPropagation();
			};
			let combo = letter == "x" && Date.now() - this.lastC < this.COMBO;
			this.lastC = letter == "c" ? Date.now() : -Infinity;
			if (combo) {
				use();
				this.askClaude();
				return;
			}
			let service = this.services.find(service => service.key == letter);
			if (!service) return;
			let found = this.selection(reader) || this.pointed(reader);
			if (service == ClaudeChat) {
				use();
				if (found) this.saveForClaude(reader, found);
				return;
			}
			found ||= this.last.get(win);
			if (!found) return;
			use();
			this.open(reader, service, found);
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
			let token = chars && this.tokens(chars).find(token => this.inside(token.rects, point));
			let text = token && YouGlish.accept(token.text);
			if (text) return { text, sentence: this.sentence(chars, point), page: this.pageLabel(view, point.pageIndex) };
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
			return {
				text,
				sentence: chars && rects?.length ? this.sentence(chars, point) : "",
				page: this.pageLabel(view, pageIndex),
			};
		}
		return null;
	},

	pointed(reader) {
		let { mouse } = this;
		if (!mouse || !this.views(reader).includes(mouse.view)) return null;
		return this.find(reader, view => view == mouse.view && this.inView(view, mouse.x, mouse.y));
	},

	// Letters from Zotero's PDF reader -> [{ text, rects }] in PDF coordinates
	tokens(chars) {
		let tokens = [], text = "", rects = [], open = false;
		let finish = () => {
			if (text) tokens.push({ text, rects });
			text = "";
			rects = [];
			open = false;
		};
		for (let i = 0; i < chars.length; i++) {
			let char = chars[i];
			// A hyphen at the end of a line: the word goes on in the next line
			if (char.ignorable) {
				open = false;
				continue;
			}
			let c = char.c;
			if (!/^[\p{L}\p{M}\p{N}]+$/u.test(c.normalize("NFKC"))) {
				finish();
				continue;
			}
			text += c;
			let r = char.rect;
			let box = [Math.min(r[0], r[2]), Math.min(r[1], r[3]), Math.max(r[0], r[2]), Math.max(r[1], r[3])];
			let last = rects[rects.length - 1];
			if (open && last) {
				last[0] = Math.min(last[0], box[0]);
				last[1] = Math.min(last[1], box[1]);
				last[2] = Math.max(last[2], box[2]);
				last[3] = Math.max(last[3], box[3]);
			}
			else {
				rects.push(box);
				open = true;
			}
			if (char.spaceAfter || char.lineBreakAfter || char.paragraphBreakAfter) finish();
		}
		finish();
		return tokens;
	},

	// The safe view of an object that belongs to a web page
	safe(object) {
		try {
			return Components.utils.unwaiveXrays(object);
		}
		catch (e) {
			return object;
		}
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

	// The number printed on the page, if the PDF has it
	pageLabel(view, index) {
		return Number.isInteger(index) ? String(view._pageLabels?.[index] || index + 1) : "";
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
		let frame = this.safe(view._iframe).getBoundingClientRect();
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
			let div = this.safe(page.div);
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
