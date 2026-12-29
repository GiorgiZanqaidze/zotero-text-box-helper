/* A floating panel with web pages in tabs, inside the Zotero window.
 *
 * It can be moved by its bar and resized by its edges and corners. Its size and
 * place are saved in a preference.
 */
var WebPanel = class {
	// tabs: { id, title, color, key, stops }. stops: its page is closed when it is not
	// visible, so that a video does not play on.
	// ownsEsc: its page uses Esc itself.
	// onTab(win, id): the user clicked a tab. onHide(win): the panel was closed
	constructor({ pref, width, height, minWidth, minHeight, tabs, onTab, onHide }) {
		Object.assign(this, { pref, width, height, minWidth, minHeight, tabs, onTab, onHide });
		this.panels = new Map();
	}

	get(win) {
		let panel = this.panels.get(win);
		return panel?.box.isConnected ? panel : null;
	}

	// The visible tab, or "" if the panel is hidden
	visible(win) {
		let panel = this.get(win);
		return panel && panel.box.style.display != "none" ? panel.active : "";
	}

	// What a tab shows: { browser, outside, about }, or undefined if it has no page yet
	page(win, id) {
		return this.get(win)?.loaded.get(id);
	}

	// uri: the page to load. outside: the address for "Open in browser".
	// about: what the page is about, to compare later
	load(win, id, { uri, outside, about }) {
		let panel = this.get(win);
		if (!panel) {
			panel = this.createPanel(win);
			this.panels.set(win, panel);
		}
		let page = panel.loaded.get(id);
		if (!page) {
			page = { browser: this.createBrowser(win) };
			panel.loaded.set(id, page);
			panel.pages.append(page.browser);
		}
		Object.assign(page, { outside, about });
		this.show(win, id);
		page.browser.loadURI(uri, {
			triggeringPrincipal: Services.scriptSecurityManager.getSystemPrincipal(),
		});
	}

	// Shows a tab that already has a page
	show(win, id) {
		let panel = this.get(win);
		panel.active = id;
		panel.box.style.display = "flex";
		panel.note.style.display = "none";
		for (let tab of this.tabs) {
			let on = tab.id == id;
			let style = panel.buttons.get(tab.id).style;
			style.background = on ? "#fff" : "transparent";
			style.color = on ? tab.color : "#fff";
			if (on) panel.bar.style.background = tab.color;
			let page = panel.loaded.get(tab.id);
			if (page) page.browser.style.display = on ? "" : "none";
			if (!on) this.stopPage(panel, tab);
		}
	}

	hide(win) {
		let panel = this.get(win);
		if (!panel || !this.visible(win)) return;
		panel.box.style.display = "none";
		for (let tab of this.tabs) this.stopPage(panel, tab);
		this.onHide?.(win);
	}

	stopPage(panel, tab) {
		if (!tab.stops) return;
		panel.loaded.get(tab.id)?.browser.remove();
		panel.loaded.delete(tab.id);
	}

	// A short message under the bar
	say(win, text) {
		let { note } = this.get(win);
		note.textContent = text;
		note.style.display = "block";
		win.clearTimeout(this.noteTimer);
		this.noteTimer = win.setTimeout(() => {
			note.style.display = "none";
		}, 8000);
	}

	closeAll() {
		for (let [win, panel] of this.panels) {
			try {
				panel.box.remove();
				win.removeEventListener("resize", panel.onResize);
			}
			catch (e) {
				// The window is already closed
			}
		}
		this.panels.clear();
	}

	createBrowser(win) {
		// The same settings as in Zotero's own window for web pages (basicViewer)
		let browser = win.document.createXULElement("browser");
		for (let [name, value] of Object.entries({
			type: "content",
			remote: "false",
			maychangeremoteness: "true",
			disableglobalhistory: "true",
		})) {
			browser.setAttribute(name, value);
		}
		browser.style.cssText = "flex:1;min-height:0;width:100%;border:0;";
		return browser;
	}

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
		box.className = "tbh-panel";
		let bar = html("div", "display:flex;align-items:center;flex:none;height:36px;padding:0 6px 0 8px;"
			+ "color:#fff;font:13px sans-serif;cursor:move;user-select:none;");
		let buttonCSS = "appearance:none;min-width:0;margin:0 3px 0 0;padding:4px 9px;border:0;border-radius:5px;"
			+ "background:transparent;color:#fff;font:600 13px sans-serif;cursor:pointer;white-space:nowrap;";
		let note = html("div", "display:none;flex:none;padding:6px 12px;background:#fff4d6;color:#4a3a00;font:12px sans-serif;");
		let pages = html("div", "flex:1;min-height:0;display:flex;flex-direction:column;");
		let panel = { box, bar, note, pages, buttons: new Map(), loaded: new Map(), active: "" };

		for (let tab of this.tabs) {
			let button = html("button", buttonCSS, tab.title);
			button.title = `Key: ${tab.key.toUpperCase()}`;
			button.append(html("span", "margin-left:5px;opacity:.65;font-weight:400;", tab.key.toUpperCase()));
			button.addEventListener("click", () => this.onTab(win, tab.id));
			panel.buttons.set(tab.id, button);
			bar.append(button);
		}
		let outside = html("button", buttonCSS + "margin-left:auto;", "↗");
		outside.title = "Open in browser";
		outside.addEventListener("click", () => Zotero.launchURL(panel.loaded.get(panel.active).outside));
		let close = html("button", buttonCSS + "margin-right:0;", "✕");
		close.title = "Close (Esc)";
		close.addEventListener("click", () => this.hide(win));
		bar.append(outside, close);
		box.append(bar, note, pages);
		box.addEventListener("keydown", (event) => {
			if (event.key == "Escape" && !this.tabs.find(tab => tab.id == panel.active)?.ownsEsc) this.hide(win);
		});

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
		this.place(win, panel, this.savedRect(win));
		panel.onResize = () => this.place(win, panel, panel.rect);
		win.addEventListener("resize", panel.onResize);
		win.addEventListener("unload", () => this.panels.delete(win), { once: true });
		doc.documentElement.append(box);
		return panel;
	}

	// ---- Size and place ----

	// Where the user left the panel last time, or the bottom right corner
	savedRect(win) {
		try {
			let rect = JSON.parse(Zotero.Prefs.get(this.pref));
			if (["left", "top", "width", "height"].every(key => Number.isFinite(rect[key]))) return rect;
		}
		catch (e) {
			// Nothing saved yet
		}
		let width = this.width, height = Math.min(this.height, win.innerHeight * 0.85);
		return { left: win.innerWidth - width - 24, top: win.innerHeight - height - 24, width, height };
	}

	// Not smaller than the video needs, and always inside the window
	fit(rect, win) {
		let width = Math.min(Math.max(rect.width, this.minWidth), win.innerWidth);
		let height = Math.min(Math.max(rect.height, this.minHeight), win.innerHeight);
		return {
			width,
			height,
			left: Math.max(0, Math.min(rect.left, win.innerWidth - width)),
			top: Math.max(0, Math.min(rect.top, win.innerHeight - height)),
		};
	}

	// side: "" moves the panel, "n", "se"... pulls that edge or corner
	dragged(rect, side, dx, dy) {
		let { left, top, width, height } = rect;
		if (!side) return { left: left + dx, top: top + dy, width, height };
		if (side.includes("e")) width = Math.max(this.minWidth, width + dx);
		if (side.includes("s")) height = Math.max(this.minHeight, height + dy);
		// The opposite edge stays where it is
		if (side.includes("w")) {
			width = Math.max(this.minWidth, width - Math.max(dx, -left));
			left = rect.left + rect.width - width;
		}
		if (side.includes("n")) {
			height = Math.max(this.minHeight, height - Math.max(dy, -top));
			top = rect.top + rect.height - height;
		}
		return { left, top, width, height };
	}

	place(win, panel, rect) {
		panel.rect = this.fit(rect, win);
		for (let [key, value] of Object.entries(panel.rect)) {
			panel.box.style[key] = value + "px";
		}
	}

	makeDraggable(win, panel, element, side) {
		let start = null;
		element.addEventListener("pointerdown", (event) => {
			if (event.button || event.target.closest("button")) return;
			start = { x: event.clientX, y: event.clientY, rect: panel.rect };
			element.setPointerCapture(event.pointerId);
			// Or the web page would take the mouse (the pages inherit this)
			panel.pages.style.pointerEvents = "none";
		});
		element.addEventListener("pointermove", (event) => {
			if (!start) return;
			this.place(win, panel, this.dragged(start.rect, side, event.clientX - start.x, event.clientY - start.y));
		});
		let stop = () => {
			if (!start) return;
			start = null;
			panel.pages.style.pointerEvents = "";
			Zotero.Prefs.set(this.pref, JSON.stringify(panel.rect));
		};
		element.addEventListener("pointerup", stop);
		element.addEventListener("pointercancel", stop);
	}
};
