/* Claude: a chat with Claude (claude.ai) next to the book.
 *
 * lookup.js shows it in the panel. The button in the reader's toolbar shows and hides it.
 *
 * It is the normal claude.ai page, where the user signs in. This plugin does not see
 * the chat or the password, and it needs no API key. The user sends every question.
 */
var ClaudeChat = {
	id: "claude",
	title: "Claude",
	key: "c",
	color: "#3d3d3a",
	// Esc stops an answer there
	ownsEsc: true,
	HOME: "https://claude.ai/new",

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
