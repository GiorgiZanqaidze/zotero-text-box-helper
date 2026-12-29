/* Claude: a chat with Claude (claude.ai) next to the book.
 *
 * lookup.js shows it in the panel. The button in the reader's toolbar shows and hides it.
 *
 * It is the normal claude.ai page, where the user signs in. This plugin does not see
 * the chat or the password, and it needs no API key. The user sends every question.
 *
 * Or the user saves the link of one chat (Tools menu). Then Claude Desktop opens that
 * chat, and the question is copied, because such a link can't bring text with it.
 */
var ClaudeChat = {
	id: "claude",
	title: "Claude",
	key: "c",
	color: "#3d3d3a",
	// Esc stops an answer there
	ownsEsc: true,
	HOME: "https://claude.ai/new",
	PREF_CHAT: "textBoxHelper.claudeChat",
	menus: new Map(),

	label(text) {
		return `Ask Claude about “${text}”`;
	},

	question({ text, sentence, title }) {
		let lines = [`What does “${text}” mean here? Explain it shortly, in simple words.`];
		if (sentence) lines.push(`The sentence: “${sentence}”`);
		if (title) lines.push(`I am reading: ${title}`);
		return lines;
	},

	// A new chat, with the question in the text box
	open(lookup) {
		let url = this.HOME + "?q=" + encodeURIComponent(this.question(lookup).join("\n\n"));
		return { uri: url, outside: url };
	},

	// Is a chat open at this address? Then a new question belongs to it.
	inChat(address) {
		return /^https:\/\/claude\.ai\/(?!new\b|login|logout|magic|onboarding|$)/.test(address || "");
	},

	// Writes the question into the text box of the open chat, if the cursor is there.
	// It is also copied, so that the user can paste it.
	ask(win, browser, lookup) {
		let text = this.question(lookup).join(" ");
		Zotero.Utilities.Internal.copyTextToClipboard(text);
		browser.focus();
		win.windowUtils.sendContentCommandEvent("insertText", null, text);
		return "If the question is not in the text box, click there and press Ctrl+V.";
	},

	// ---- Claude Desktop ----

	// A link or an ID that the user pasted -> a link for Claude Desktop, or ""
	desktopLink(text) {
		text = (text || "").trim();
		if (/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(text)) text = "https://claude.ai/chat/" + text;
		let path = /^(?:https|claude):\/\/claude\.ai\/([\w/-]+)(?:[?#].*)?$/.exec(text)?.[1];
		return path && this.inChat("https://claude.ai/" + path) ? "claude://claude.ai/" + path : "";
	},

	// Opens the saved chat and copies the question. Returns false if no chat is saved
	// or Claude Desktop is not installed.
	toDesktop(lookup) {
		let link = this.desktopLink(Zotero.Prefs.get(this.PREF_CHAT));
		if (!link) return false;
		if (lookup) Zotero.Utilities.Internal.copyTextToClipboard(this.question(lookup).join("\n"));
		try {
			Zotero.launchURL(link);
			return true;
		}
		catch (e) {
			Zotero.logError(e);
			return false;
		}
	},

	chooseChat(win) {
		let title = "Claude chat for your questions";
		let saved = Zotero.Prefs.get(this.PREF_CHAT) || "";
		let copied = Zotero.Utilities.Internal.getClipboard("text/plain") || "";
		let input = { value: this.desktopLink(copied) ? copied.trim() : saved };
		let ok = Services.prompt.prompt(win, title,
			"Paste the link of a Claude chat. The key C then opens it in Claude Desktop, "
			+ "with your question copied: press Ctrl+V and Enter there.\n\n"
			+ "Leave it empty to use the Claude panel in Zotero.", input, null, {});
		if (!ok) return;
		let link = this.desktopLink(input.value);
		if (input.value.trim() && !link) {
			Services.prompt.alert(win, title, "This is not a link of a Claude chat. It looks like this: https://claude.ai/chat/...");
			return;
		}
		Zotero.Prefs.set(this.PREF_CHAT, link);
	},

	addMenu(win) {
		let popup = win.document.getElementById("menu_ToolsPopup");
		if (!popup || this.menus.has(win)) return;
		let item = win.document.createXULElement("menuitem");
		item.id = "tbh-claude-chat";
		item.setAttribute("label", "Set My Claude Chat…");
		item.addEventListener("command", () => this.chooseChat(win));
		popup.appendChild(item);
		this.menus.set(win, item);
	},

	removeMenu(win) {
		this.menus.get(win)?.remove();
		this.menus.delete(win);
	},

	// ---- Button in the toolbar ----

	register(pluginID) {
		Zotero.Reader.registerEventListener("renderToolbar", ({ reader, doc, append }) => {
			append(this.button(reader, doc));
		}, pluginID);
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
	},

	stop() {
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
		button.addEventListener("click", () => Lookup.toggleClaude(Lookup.window(reader)));
		return button;
	},
};
