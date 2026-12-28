/* My words: marks the words you have already looked up, everywhere in the PDF.
 *
 * A word counts as yours when it is highlighted or underlined in the PDF and
 * the annotation has a comment. Two kinds of comments are understood:
 *
 *   1. The marked text is short (up to 3 words): the comment is its meaning.
 *   2. Comment lines like "word: meaning", if the word is in the marked text.
 *
 * The marks are only drawn on the screen. Nothing is saved in the PDF or in
 * the Zotero library, so turning them off leaves no trace.
 */
var MyWords = {
	PREF: "textBoxHelper.markWords",
	LAYER: "tbh-words",
	MAX_TERM_WORDS: 3,
	MAX_MARKS: 300,

	version: 1,
	cache: new Map(),
	hooked: new Set(),
	signatures: new WeakMap(),
	marks: new WeakMap(),
	timer: null,
	running: false,

	get enabled() {
		return Zotero.Prefs.get(this.PREF) !== false;
	},

	start() {
		this.timer = setInterval(() => this.update(), 700);
	},

	stop() {
		clearInterval(this.timer);
		this.timer = null;
		this.clear();
	},

	toggle(on) {
		Zotero.Prefs.set(this.PREF, on);
		if (on) this.update();
		else this.clear();
	},

	// Annotations changed, so read the words again
	reset() {
		this.version++;
		this.cache.clear();
	},

	clear() {
		for (let { win, listeners, tip } of this.hooked) {
			try {
				for (let [target, type, listener] of listeners) target.removeEventListener(type, listener, true);
				tip.remove();
				for (let layer of win.document.querySelectorAll("." + this.LAYER)) layer.remove();
			}
			catch (e) {
				// The PDF tab is already closed
			}
		}
		this.hooked.clear();
	},

	// ---- Words ----

	// "Strides," -> "strid": the same form for stride, strides, striding...
	stem(word) {
		let w = word.normalize("NFKC").toLowerCase();
		if (!/^[a-z]+$/.test(w)) return w;
		let base = w;
		if (/ies$/.test(w) && w.length > 4) base = w.slice(0, -3) + "y";
		else if (/ied$/.test(w) && w.length > 4) base = w.slice(0, -3) + "y";
		else if (/(ss|sh|ch|x|z)es$/.test(w)) base = w.slice(0, -2);
		else if (/[^su]s$/.test(w) && w.length > 3) base = w.slice(0, -1);
		else if (/ing$/.test(w) && w.length > 5 && /[aeiouy]/.test(w.slice(0, -3))) base = w.slice(0, -3);
		else if (/ed$/.test(w) && w.length > 4 && /[aeiouy]/.test(w.slice(0, -2))) base = w.slice(0, -2);
		if (base != w && /([bdgmnprt])\1$/.test(base)) base = base.slice(0, -1);
		if (/e$/.test(base) && base.length > 3) base = base.slice(0, -1);
		return base.length < 3 ? w : base;
	},

	words(text) {
		return text.normalize("NFKC").match(/[\p{L}\p{M}\p{N}]+/gu) || [];
	},

	// One annotation -> [{ term, meaning }]
	parse(text, comment) {
		text = (text || "").trim();
		comment = (comment || "").trim();
		if (!text || !comment) return [];
		let inText = new Set(this.words(text).map(w => this.stem(w)));
		let found = [];
		for (let line of comment.split("\n")) {
			let match = /^["“”„]?([\p{L}\p{M}][\p{L}\p{M}'’ -]*)["“”]?\s*[:=]\s*(\S.*)$/u.exec(line.trim());
			if (!match) continue;
			let words = this.words(match[1]);
			if (words.length > this.MAX_TERM_WORDS || !words.every(w => inText.has(this.stem(w)))) continue;
			found.push({ term: match[1].trim(), meaning: match[2] });
		}
		if (!found.length && this.words(text).length <= this.MAX_TERM_WORDS) {
			found.push({ term: text.replace(/[\s.,;:!?]+$/, ""), meaning: comment });
		}
		return found.filter(({ term }) => this.words(term).join("").length > 2);
	},

	// All words of one PDF, prepared for searching
	async load(itemID) {
		let cached = this.cache.get(itemID);
		if (cached) return cached;
		let version = this.version;
		let result = { key: "", terms: new Map(), sources: [] };
		let attachment = await Zotero.Items.getAsync(itemID);
		let annotations = attachment.getAnnotations().filter(
			a => ["highlight", "underline"].includes(a.annotationType) && a.annotationComment
		);
		for (let annotation of annotations) {
			let entries = this.parse(annotation.annotationText, annotation.annotationComment);
			if (!entries.length) continue;
			for (let { term, meaning } of entries) {
				let stems = this.words(term).map(w => this.stem(w));
				let entry = { term, meaning, stems, color: annotation.annotationColor };
				// Also the word in one piece, for "trade-off" split over two lines
				let first = [stems[0]];
				if (stems.length > 1) first.push(this.stem(this.words(term).join("")));
				for (let key of first) {
					if (!result.terms.has(key)) result.terms.set(key, []);
					let list = result.terms.get(key);
					if (!list.some(e => e.stems.join(" ") == stems.join(" "))) list.push(entry);
				}
			}
			try {
				let position = JSON.parse(annotation.annotationPosition);
				result.sources.push({ page: position.pageIndex, rects: position.rects });
				if (position.nextPageRects) {
					result.sources.push({ page: position.pageIndex + 1, rects: position.nextPageRects });
				}
			}
			catch (e) {
				// Without a position, the original word just gets a mark too
			}
		}
		// Changes only when the words change, so that pages are not redrawn for nothing
		result.key = JSON.stringify([[...result.terms], result.sources]);
		if (version == this.version) this.cache.set(itemID, result);
		return result;
	},

	// ---- Finding words on a page ----

	// Letters from Zotero's PDF reader -> [{ text, stem, rects }] in PDF coordinates
	tokens(chars) {
		let tokens = [], text = "", rects = [], open = false;
		let finish = () => {
			if (text) tokens.push({ text, stem: this.stem(text), rects });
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

	// One box instead of two for "great strides" or "trade-off" on the same line
	join(rects) {
		let joined = [];
		for (let rect of rects) {
			let last = joined[joined.length - 1];
			let height = rect[3] - rect[1];
			if (last && Math.min(last[3], rect[3]) - Math.max(last[1], rect[1]) > height / 2
					&& rect[0] >= last[0] && rect[0] - last[2] < height * 1.5) {
				last[1] = Math.min(last[1], rect[1]);
				last[2] = Math.max(last[2], rect[2]);
				last[3] = Math.max(last[3], rect[3]);
			}
			else {
				joined.push([...rect]);
			}
		}
		return joined;
	},

	// [{ entry, rects }] for one page
	find(vocabulary, tokens, pageIndex) {
		let covered = vocabulary.sources.filter(s => s.page == pageIndex).flatMap(s => s.rects);
		let found = [];
		for (let i = 0; i < tokens.length && found.length < this.MAX_MARKS; i++) {
			let best = null, length = 0;
			for (let entry of vocabulary.terms.get(tokens[i].stem) || []) {
				let n = entry.stems.length;
				if (n > 1 && tokens[i].stem != entry.stems[0]) n = 1;
				else if (!entry.stems.every((stem, j) => tokens[i + j]?.stem == stem)) continue;
				if (n > length) {
					best = entry;
					length = n;
				}
			}
			if (!best) continue;
			let rects = this.join(tokens.slice(i, i + length).flatMap(t => t.rects));
			i += length - 1;
			// The place where the user marked the word needs no second mark
			let [x1, y1, x2, y2] = rects[0];
			let x = (x1 + x2) / 2, y = (y1 + y2) / 2;
			if (covered.some(r => x >= r[0] && x <= r[2] && y >= r[1] && y <= r[3])) continue;
			found.push({ entry: best, rects });
		}
		return found;
	},

	// ---- Drawing ----

	async update() {
		if (this.running || !this.enabled) return;
		this.running = true;
		try {
			for (let reader of Zotero.Reader._readers) {
				if (reader.type != "pdf" || !reader._internalReader) continue;
				let vocabulary = await this.load(reader.itemID);
				for (let name of ["_primaryView", "_secondaryView"]) {
					let view = reader._internalReader[name];
					if (view?._iframeWindow && view._pages) this.updateView(view, vocabulary);
				}
			}
		}
		catch (e) {
			// Log each problem once, not every 700 ms
			if (this.lastError != e.message) Zotero.logError(e);
			this.lastError = e.message;
		}
		finally {
			this.running = false;
		}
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

	updateView(view, vocabulary) {
		let win = this.safe(view._iframeWindow);
		this.hook(win);
		for (let i = 0; i < view._pages.length; i++) {
			let pageView = view._pages[i].originalPage;
			let pageIndex = pageView.id - 1;
			let chars = view._pdfPages[pageIndex]?.chars;
			let div = this.safe(pageView.div);
			if (!chars || !div) continue;
			let transform = Array.from({ length: 6 }, (_, j) => pageView.viewport.transform[j]);
			let signature = [chars.length, ...transform, vocabulary.key].join(",");
			let layer = div.querySelector(":scope > ." + this.LAYER);
			if (layer && this.signatures.get(layer) == signature) continue;
			let found = vocabulary.terms.size
				? this.find(vocabulary, this.tokens(chars), pageIndex)
				: [];
			if (layer) layer.remove();
			this.drawLayer(div, found, transform, signature);
		}
	},

	drawLayer(div, found, [a, b, c, d, e, f], signature) {
		let doc = div.ownerDocument;
		let layer = doc.createElement("div");
		layer.className = this.LAYER;
		layer.setAttribute("aria-hidden", "true");
		// Clicks and text selection go through to the page
		layer.style.cssText = "position:absolute;inset:0;pointer-events:none;overflow:hidden;";
		let marks = [];
		for (let { entry, rects } of found) {
			let color = /^#[0-9a-f]{6}$/i.test(entry.color) ? entry.color : "#ffd400";
			for (let [x1, y1, x2, y2] of rects) {
				let xs = [a * x1 + c * y1 + e, a * x2 + c * y2 + e];
				let ys = [b * x1 + d * y1 + f, b * x2 + d * y2 + f];
				let left = Math.min(...xs), top = Math.min(...ys);
				let width = Math.abs(xs[0] - xs[1]), height = Math.abs(ys[0] - ys[1]);
				let mark = doc.createElement("div");
				mark.style.cssText = `position:absolute;box-sizing:border-box;left:${left}px;top:${top}px;`
					+ `width:${width}px;height:${height + 2}px;`
					+ `background:${color}26;border-bottom:2px dotted ${color};border-radius:2px;`;
				layer.appendChild(mark);
				marks.push({ left, top, right: left + width, bottom: top + height + 2, entry });
			}
		}
		this.signatures.set(layer, signature);
		this.marks.set(layer, marks);
		div.appendChild(layer);
	},

	// ---- Meaning on hover ----

	hook(win) {
		for (let hook of this.hooked) {
			if (hook.win === win) return;
			// Forget closed tabs
			try {
				if (hook.win.closed || !hook.win.document) this.hooked.delete(hook);
			}
			catch (e) {
				this.hooked.delete(hook);
			}
		}
		let doc = win.document;
		let tip = doc.createElement("div");
		tip.className = "tbh-word-tip";
		tip.style.cssText = "position:fixed;z-index:100000;display:none;max-width:320px;padding:6px 10px;"
			+ "border-radius:6px;background:#222;color:#fff;font:13px/1.4 sans-serif;white-space:pre-wrap;"
			+ "pointer-events:none;box-shadow:0 2px 8px rgba(0,0,0,.35);";
		doc.body.appendChild(tip);
		let shown = null;
		let onMove = (event) => {
			let entry = event.buttons ? null : this.entryAt(doc, event.clientX, event.clientY);
			if (entry) {
				if (entry !== shown) tip.textContent = `${entry.term}\n${entry.meaning}`;
				tip.style.display = "block";
				let box = tip.getBoundingClientRect();
				let left = Math.min(event.clientX + 12, win.innerWidth - box.width - 8);
				let top = event.clientY + 18;
				if (top + box.height > win.innerHeight - 8) top = event.clientY - box.height - 12;
				tip.style.left = Math.max(8, left) + "px";
				tip.style.top = Math.max(8, top) + "px";
			}
			else if (shown) {
				tip.style.display = "none";
			}
			shown = entry;
		};
		let hide = () => {
			tip.style.display = "none";
			shown = null;
		};
		let listeners = [
			[win, "mousemove", onMove], [win, "scroll", hide], [win, "blur", hide],
			[doc.documentElement, "mouseleave", hide],
		];
		for (let [target, type, listener] of listeners) target.addEventListener(type, listener, true);
		this.hooked.add({ win, listeners, tip });
	},

	entryAt(doc, x, y) {
		for (let layer of doc.querySelectorAll("." + this.LAYER)) {
			let box = layer.getBoundingClientRect();
			if (x < box.left || x > box.right || y < box.top || y > box.bottom) continue;
			let px = x - box.left, py = y - box.top;
			let mark = (this.marks.get(layer) || []).find(
				m => px >= m.left && px <= m.right && py >= m.top && py <= m.bottom
			);
			return mark ? mark.entry : null;
		}
		return null;
	},

	// ---- Menu: Tools > Mark My Words in PDFs ----

	addMenu(win) {
		let doc = win.document;
		let popup = doc.getElementById("menu_ToolsPopup");
		if (!popup || doc.getElementById("tbh-mark-words")) return;
		let item = doc.createXULElement("menuitem");
		item.id = "tbh-mark-words";
		item.setAttribute("type", "checkbox");
		item.setAttribute("label", "Mark My Words in PDFs");
		item.setAttribute("autocheck", "false");
		let show = () => {
			if (this.enabled) item.setAttribute("checked", "true");
			else item.removeAttribute("checked");
		};
		show();
		item.addEventListener("command", () => {
			this.toggle(!this.enabled);
			show();
		});
		popup.addEventListener("popupshowing", show);
		popup.appendChild(item);
		this.menus.set(win, { item, popup, show });
	},

	menus: new Map(),

	removeMenu(win) {
		let menu = this.menus.get(win);
		if (!menu) return;
		menu.popup.removeEventListener("popupshowing", menu.show);
		menu.item.remove();
		this.menus.delete(win);
	},
};
