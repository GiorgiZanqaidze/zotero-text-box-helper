/* YouGlish: hear how real people say a word, in YouTube videos.
 *
 * Right-click a word and choose the item from the menu. It opens the YouGlish
 * widget in a small panel inside Zotero. Nothing is sent before that.
 */
var YouGlish = {
	MAX_WORDS: 6,
	// YouTube wants its player to be at least 200 x 200
	panel: new WebPanel({
		title: "YouGlish",
		pref: "textBoxHelper.youglishPanel",
		color: "#2f5bea",
		width: 440,
		height: 600,
		minWidth: 300,
		minHeight: 400,
	}),

	register(pluginID, rootURI) {
		this.page = rootURI + "youglish.html";
		let on = (type, handler) => Zotero.Reader.registerEventListener(type, (event) => {
			try {
				handler(event);
			}
			catch (e) {
				Zotero.logError(e);
			}
		}, pluginID);

		on("createViewContextMenu", ({ reader, params, append }) => {
			let word = this.selected(reader, params) || this.wordAt(reader, params.x, params.y);
			if (word) append(this.menuItem(reader, word));
		});
		on("createAnnotationContextMenu", ({ reader, params, append }) => {
			let word = params.ids.length == 1 ? this.annotated(reader, params.ids[0]) : "";
			// A long passage is marked: take the word under the mouse
			word ||= this.wordAt(reader, params.x, params.y);
			if (word) append(this.menuItem(reader, word));
		});
	},

	menuItem(reader, word) {
		return { label: this.label(word), onCommand: () => this.open(reader, word) };
	},

	label(word) {
		return `Search “${word.length > 30 ? word.slice(0, 29) + "…" : word}” on YouGlish`;
	},

	url(word) {
		return `https://youglish.com/pronounce/${encodeURIComponent(word)}/english`;
	},

	// Our own page with the YouGlish widget. It takes the word after the #.
	pageURI(word) {
		return Services.io.newURI(this.page + "#" + encodeURIComponent(word));
	},

	open(reader, word) {
		try {
			this.allowSound();
			this.panel.show(reader._window || Zotero.getMainWindow(), this.pageURI(word), this.url(word));
		}
		catch (e) {
			// Better in the browser than not at all
			Zotero.logError(e);
			Zotero.launchURL(this.url(word));
		}
	},

	// The user asked for the video, so it may start with sound. This is only for our
	// own page, and only until Zotero closes.
	allowSound() {
		let principal = Services.scriptSecurityManager.createContentPrincipal(Services.io.newURI(this.page), {});
		Services.perms.addFromPrincipal(principal, "autoplay-media",
			Services.perms.ALLOW_ACTION, Services.perms.EXPIRE_SESSION);
	},

	// Selected text -> what to search for, or "" when it is too long
	clean(text) {
		let word = (text || "")
			.normalize("NFKC")
			.replace(/\s+/g, " ")
			.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, "");
		return word.length <= 80 && word.split(" ").length <= this.MAX_WORDS ? word : "";
	},

	views(reader) {
		return ["_primaryView", "_secondaryView"].map(name => reader._internalReader?.[name]).filter(Boolean);
	},

	// The selected text, if the click was on it
	selected(reader, { x, y }) {
		if (reader.type != "pdf") return "";
		for (let view of this.views(reader)) {
			let point = this.toPage(view, x, y);
			let ranges = view._selectionRanges;
			if (!point || !ranges?.length) continue;
			for (let i = 0; i < ranges.length; i++) {
				let range = ranges[i];
				if (range.collapsed || range.position?.pageIndex != point.pageIndex) continue;
				if (this.inside(range.position.rects, point)) return ranges.length == 1 ? this.clean(range.text) : "";
			}
		}
		return "";
	},

	annotated(reader, key) {
		let attachment = Zotero.Items.get(reader.itemID);
		let item = attachment && Zotero.Items.getByLibraryAndKey(attachment.libraryID, key);
		if (!item || !["highlight", "underline"].includes(item.annotationType)) return "";
		return MyWords.words(item.annotationText || "").length <= MyWords.MAX_TERM_WORDS + 1
			? this.clean(item.annotationText)
			: "";
	},

	wordAt(reader, x, y) {
		if (reader.type != "pdf") return "";
		for (let view of this.views(reader)) {
			let point = this.toPage(view, x, y);
			let chars = point && view._pdfPages[point.pageIndex]?.chars;
			if (!chars) continue;
			let token = MyWords.tokens(chars).find(t => this.inside(t.rects, point));
			if (token) return this.clean(token.text);
		}
		return "";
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
		if (!view._iframe || !view._pages) return null;
		let frame = MyWords.safe(view._iframe).getBoundingClientRect();
		x -= frame.left;
		y -= frame.top;
		if (x < 0 || y < 0 || x > frame.width || y > frame.height) return null;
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
