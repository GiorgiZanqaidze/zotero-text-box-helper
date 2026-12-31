/* Shows the comment of an annotation when the mouse is over it, without a click.
 *
 * It only reads the annotations. Nothing is drawn on the page except the small box with
 * the comment, and nothing is saved.
 */
var HoverNotes = {
	// These can have a comment that is not visible on the page
	TYPES: ["highlight", "underline", "note", "image"],
	MAX_TEXT: 700,

	version: 1,
	cache: new Map(),
	hooked: new Set(),
	timer: null,
	running: false,

	start() {
		this.timer = setInterval(() => this.update(), 700);
	},

	stop() {
		clearInterval(this.timer);
		this.timer = null;
		for (let hook of this.hooked) this.unhook(hook);
		this.hooked.clear();
	},

	// Annotations changed, so read them again
	reset() {
		this.version++;
		this.cache.clear();
	},

	// ---- Annotations ----

	// One annotation -> where it is and its comment: [{ page, rects, text, size }]
	parse({ annotationComment, annotationPosition }) {
		let text = annotationComment.replace(/<\/?(i|b|sub|sup)>/g, "").trim();
		if (text.length > this.MAX_TEXT) text = text.slice(0, this.MAX_TEXT) + "…";
		try {
			let { pageIndex, rects, nextPageRects } = JSON.parse(annotationPosition);
			return [[pageIndex, rects], [pageIndex + 1, nextPageRects]]
				.filter(([, rects]) => rects?.length)
				.map(([page, rects]) => ({
					page, rects, text,
					size: rects.reduce((sum, r) => sum + Math.abs((r[2] - r[0]) * (r[3] - r[1])), 0),
				}));
		}
		catch (e) {
			return [];
		}
	},

	// All comments in one PDF. Small ones come first, so that a word wins over a
	// sentence around it.
	async load(itemID) {
		let cached = this.cache.get(itemID);
		if (cached) return cached;
		let version = this.version;
		let attachment = await Zotero.Items.getAsync(itemID);
		let notes = attachment.getAnnotations()
			.filter(a => this.TYPES.includes(a.annotationType) && a.annotationComment?.trim())
			.flatMap(a => this.parse(a))
			.sort((one, two) => one.size - two.size);
		if (version == this.version) this.cache.set(itemID, notes);
		return notes;
	},

	at(notes, point) {
		return notes.find(note => note.page == point.pageIndex && Lookup.inside(note.rects, point)) || null;
	},

	// ---- Reader ----

	async update() {
		if (this.running) return;
		this.running = true;
		try {
			for (let hook of this.hooked) {
				if (this.isOpen(hook)) continue;
				this.unhook(hook);
				this.hooked.delete(hook);
			}
			for (let reader of Zotero.Reader._readers) {
				if (reader.type != "pdf" || !reader._internalReader) continue;
				let notes = await this.load(reader.itemID);
				for (let view of Lookup.views(reader)) {
					if (view._iframeWindow && view._pages) this.hook(view).notes = notes;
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

	isOpen({ win }) {
		try {
			return !win.closed && !!win.document;
		}
		catch (e) {
			return false;
		}
	},

	unhook({ listeners, tip }) {
		try {
			for (let [target, type, listener] of listeners) target.removeEventListener(type, listener, true);
			tip.remove();
		}
		catch (e) {
			// The PDF tab is already closed
		}
	},

	hook(view) {
		let win = Lookup.safe(view._iframeWindow);
		for (let hook of this.hooked) {
			if (hook.win === win) return hook;
		}
		let doc = win.document;
		let tip = doc.createElement("div");
		tip.className = "tbh-note-tip";
		tip.style.cssText = "position:fixed;z-index:100000;display:none;max-width:320px;padding:6px 10px;"
			+ "border-radius:6px;background:#222;color:#fff;font:13px/1.4 sans-serif;white-space:pre-wrap;"
			+ "pointer-events:none;box-shadow:0 2px 8px rgba(0,0,0,.35);";
		doc.body.appendChild(tip);
		let hook = { win, tip, notes: [], listeners: null };
		let shown = null;
		let hide = () => {
			tip.style.display = "none";
			shown = null;
		};
		let onMove = (event) => {
			// After a click, Zotero shows the note itself
			let point = !event.buttons && !view._selectedAnnotationIDs?.length && hook.notes.length
				&& Lookup.inView(view, event.clientX, event.clientY);
			let note = point ? this.at(hook.notes, point) : null;
			if (!note) {
				if (shown) hide();
				return;
			}
			if (note !== shown) tip.textContent = note.text;
			shown = note;
			tip.style.display = "block";
			let box = tip.getBoundingClientRect();
			let left = Math.min(event.clientX + 12, win.innerWidth - box.width - 8);
			let top = event.clientY + 18;
			if (top + box.height > win.innerHeight - 8) top = event.clientY - box.height - 12;
			tip.style.left = Math.max(8, left) + "px";
			tip.style.top = Math.max(8, top) + "px";
		};
		hook.listeners = [
			[win, "mousemove", onMove], [win, "scroll", hide], [win, "blur", hide], [win, "pointerdown", hide],
			[doc.documentElement, "mouseleave", hide],
		];
		for (let [target, type, listener] of hook.listeners) target.addEventListener(type, listener, true);
		this.hooked.add(hook);
		return hook;
	},
};
