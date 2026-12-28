/* A floating panel with a web page, inside the Zotero window.
 *
 * It can be moved by its bar and resized by its edges and corners. Its size and
 * place are saved in a preference.
 */
var WebPanel = class {
	// keep: the close button only hides the panel, so its page stays as it is
	constructor({ title, pref, color, width, height, minWidth, minHeight, keep = false }) {
		Object.assign(this, { title, pref, color, width, height, minWidth, minHeight, keep });
		this.panels = new Map();
	}

	// uri: the page to load. outside: the address for "Open in browser"
	show(win, uri, outside) {
		let panel = this.panels.get(win);
		if (!panel || !panel.box.isConnected) {
			panel = this.createPanel(win);
			this.panels.set(win, panel);
		}
		panel.box.style.display = "flex";
		panel.outside = outside;
		panel.browser.loadURI(uri, {
			triggeringPrincipal: Services.scriptSecurityManager.getSystemPrincipal(),
		});
	}

	// Shows the panel again as it was, or hides it. Returns false if there is none yet.
	toggle(win) {
		let panel = this.panels.get(win);
		if (!panel || !panel.box.isConnected) return false;
		let style = panel.box.style;
		style.display = style.display == "none" ? "flex" : "none";
		return true;
	}

	close(win) {
		let panel = this.panels.get(win);
		if (!panel) return;
		this.panels.delete(win);
		// Removing the browser also stops the video
		panel.box.remove();
		win.removeEventListener("resize", panel.onResize);
	}

	closeAll() {
		for (let win of [...this.panels.keys()]) {
			try {
				this.close(win);
			}
			catch (e) {
				// The window is already closed
			}
		}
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
		let bar = html("div", "display:flex;align-items:center;flex:none;height:34px;padding:0 6px 0 12px;"
			+ `background:${this.color};color:#fff;font:600 13px sans-serif;cursor:move;user-select:none;`);
		bar.append(html("span", "flex:1;", this.title));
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

		let panel = { box, browser, outside: "" };
		outside.addEventListener("click", () => Zotero.launchURL(panel.outside));
		close.addEventListener("click", () => this.keep ? this.toggle(win) : this.close(win));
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
			Zotero.Prefs.set(this.pref, JSON.stringify(panel.rect));
		};
		element.addEventListener("pointerup", stop);
		element.addEventListener("pointercancel", stop);
	}
};
