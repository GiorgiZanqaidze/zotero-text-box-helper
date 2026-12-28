/* YouGlish: hear how real people say a word, in YouTube videos.
 *
 * Right-click a word and choose the item from the menu. It opens the YouGlish
 * widget in a small panel inside Zotero. Nothing is sent before that.
 */
var YouGlish = {
	MAX_WORDS: 6,
	PREF: "textBoxHelper.youglishPanel",
	// YouTube wants its player to be at least 200 x 200
	MIN_WIDTH: 300,
	MIN_HEIGHT: 400,
	panels: new Map(),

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
			this.show(reader._window || Zotero.getMainWindow(), word);
		}
		catch (e) {
			// Better in the browser than not at all
			Zotero.logError(e);
			Zotero.launchURL(this.url(word));
		}
	},

	// ---- Panel ----

	show(win, word) {
		let panel = this.panels.get(win);
		if (!panel || !panel.box.isConnected) {
			panel = this.createPanel(win);
			this.panels.set(win, panel);
		}
		panel.word = word;
		panel.browser.loadURI(this.pageURI(word), {
			triggeringPrincipal: Services.scriptSecurityManager.getSystemPrincipal(),
		});
	},

	close(win) {
		let panel = this.panels.get(win);
		if (!panel) return;
		this.panels.delete(win);
		// Removing the browser also stops the video
		panel.box.remove();
		win.removeEventListener("resize", panel.onResize);
	},

	closeAll() {
		for (let win of [...this.panels.keys()]) {
			try {
				this.close(win);
			}
			catch (e) {
				// The window is already closed
			}
		}
	},

	createPanel(win) {
		let doc = win.document;
		let html = (tag, css, text) => {
			let element = doc.createElementNS("http://www.w3.org/1999/xhtml", tag);
			element.style.cssText = css;
			if (text) element.textContent = text;
			return element;
		};
		let box = html("div", "position:fixed;box-sizing:border-box;z-index:10000;display:flex;flex-direction:column;"
			+ "overflow:hidden;background:#fff;"
			+ "border-radius:8px;box-shadow:0 0 0 1px #8888,0 6px 24px rgba(0,0,0,.35);");
		box.className = "tbh-youglish";
		let bar = html("div", "display:flex;align-items:center;flex:none;height:34px;padding:0 6px 0 12px;"
			+ "background:#2f5bea;color:#fff;font:600 13px sans-serif;cursor:move;user-select:none;");
		bar.append(html("span", "flex:1;", "YouGlish"));
		let buttonCSS = "appearance:none;min-width:0;margin:0 0 0 4px;padding:3px 9px;border:0;border-radius:5px;"
			+ "background:rgba(255,255,255,.18);color:#fff;font:13px sans-serif;cursor:pointer;";
		let outside = html("button", buttonCSS, "Open in browser");
		let close = html("button", buttonCSS, "✕");
		close.title = "Close";
		bar.append(outside, close);

		// The same settings as in Zotero's own window for web pages (basicViewer)
		let browser = doc.createXULElement("browser");
		for (let [name, value] of Object.entries({
			type: "content",
			remote: "false",
			maychangeremoteness: "true",
			disableglobalhistory: "true",
		})) {
			browser.setAttribute(name, value);
		}
		browser.style.cssText = "flex:1;min-height:0;width:100%;border:0;";
		box.append(bar, browser);

		let panel = { box, browser, word: "" };
		outside.addEventListener("click", () => Zotero.launchURL(this.url(panel.word)));
		close.addEventListener("click", () => this.close(win));
		this.makeDraggable(win, panel, bar, "");
		let edge = "4px", corner = "12px";
		for (let side of ["n", "s", "w", "e", "nw", "ne", "sw", "se"]) {
			let grip = html("div", `position:absolute;z-index:1;cursor:${side}-resize;`
				+ `${side.includes("s") ? "bottom" : "top"}:0;${side.includes("e") ? "right" : "left"}:0;`
				+ `width:${side.length == 2 ? corner : "ns".includes(side) ? "100%" : edge};`
				+ `height:${side.length == 2 ? corner : "we".includes(side) ? "100%" : edge};`);
			this.makeDraggable(win, panel, grip, side);
			box.append(grip);
		}
		this.allowSound();
		this.place(win, panel, this.savedRect(win));
		panel.onResize = () => this.place(win, panel, panel.rect);
		win.addEventListener("resize", panel.onResize);
		win.addEventListener("unload", () => this.panels.delete(win), { once: true });
		doc.documentElement.append(box);
		return panel;
	},

	// The user asked for the video, so it may start with sound. This is only for our
	// own page, and only until Zotero closes.
	allowSound() {
		let principal = Services.scriptSecurityManager.createContentPrincipal(Services.io.newURI(this.page), {});
		Services.perms.addFromPrincipal(principal, "autoplay-media",
			Services.perms.ALLOW_ACTION, Services.perms.EXPIRE_SESSION);
	},

	// ---- Size and place ----

	// Where the user left the panel last time, or the bottom right corner
	savedRect(win) {
		try {
			let rect = JSON.parse(Zotero.Prefs.get(this.PREF));
			if (["left", "top", "width", "height"].every(key => Number.isFinite(rect[key]))) return rect;
		}
		catch (e) {
			// Nothing saved yet
		}
		let width = 440, height = Math.min(600, win.innerHeight * 0.85);
		return { left: win.innerWidth - width - 24, top: win.innerHeight - height - 24, width, height };
	},

	// Not smaller than the video needs, and always inside the window
	fit(rect, win) {
		let width = Math.min(Math.max(rect.width, this.MIN_WIDTH), win.innerWidth);
		let height = Math.min(Math.max(rect.height, this.MIN_HEIGHT), win.innerHeight);
		return {
			width,
			height,
			left: Math.max(0, Math.min(rect.left, win.innerWidth - width)),
			top: Math.max(0, Math.min(rect.top, win.innerHeight - height)),
		};
	},

	// side: "" moves the panel, "n", "se"... pulls that edge or corner
	dragged(rect, side, dx, dy) {
		let { left, top, width, height } = rect;
		if (!side) return { left: left + dx, top: top + dy, width, height };
		if (side.includes("e")) width = Math.max(this.MIN_WIDTH, width + dx);
		if (side.includes("s")) height = Math.max(this.MIN_HEIGHT, height + dy);
		// The opposite edge stays where it is
		if (side.includes("w")) {
			width = Math.max(this.MIN_WIDTH, width - Math.max(dx, -left));
			left = rect.left + rect.width - width;
		}
		if (side.includes("n")) {
			height = Math.max(this.MIN_HEIGHT, height - Math.max(dy, -top));
			top = rect.top + rect.height - height;
		}
		return { left, top, width, height };
	},

	place(win, panel, rect) {
		panel.rect = this.fit(rect, win);
		for (let [key, value] of Object.entries(panel.rect)) {
			panel.box.style[key] = value + "px";
		}
	},

	makeDraggable(win, panel, element, side) {
		let start = null;
		element.addEventListener("pointerdown", (event) => {
			if (event.button || event.target.localName == "button") return;
			start = { x: event.clientX, y: event.clientY, rect: panel.rect };
			element.setPointerCapture(event.pointerId);
			// Or the web page would take the mouse
			panel.browser.style.pointerEvents = "none";
		});
		element.addEventListener("pointermove", (event) => {
			if (!start) return;
			this.place(win, panel, this.dragged(start.rect, side, event.clientX - start.x, event.clientY - start.y));
		});
		let stop = () => {
			if (!start) return;
			start = null;
			panel.browser.style.pointerEvents = "";
			Zotero.Prefs.set(this.PREF, JSON.stringify(panel.rect));
		};
		element.addEventListener("pointerup", stop);
		element.addEventListener("pointercancel", stop);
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
