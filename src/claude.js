/* Claude: ask about a word in the Claude Desktop app.
 *
 * The user saves the link of one chat (Tools menu). Then a question goes into the text
 * box of that chat: a link can open a chat but can't bring text with it, so the question
 * is copied, and on Windows also pasted. Without a saved chat it is a new chat.
 *
 * The user reads and sends every question. This plugin does not see the chat, and it
 * needs no API key.
 */
var ClaudeChat = {
	id: "claude",
	key: "c",
	PREF_CHAT: "textBoxHelper.claudeChat",
	// How long Claude needs to show the chat, in milliseconds
	PREF_WAIT: "textBoxHelper.claudeWait",
	menus: new Map(),

	label(text) {
		return `Ask Claude about “${text}”`;
	},

	question({ text, sentence, title, page }) {
		let lines = [text.split(" ").length > 6
			? `Explain this in simple words: “${text}”`
			: `What does “${text}” mean here? Explain it shortly, in simple words.`];
		if (sentence) lines.push(`The sentence: “${sentence}”`);
		if (title) lines.push(`From: ${title}${page ? `, page ${page}` : ""}`);
		return lines.join("\n");
	},

	// Opens the chat, with the question if there is one
	async ask(lookup) {
		let chat = this.link(Zotero.Prefs.get(this.PREF_CHAT));
		let question = lookup ? this.question(lookup) : "";
		if (!chat) {
			this.launch("claude://claude.ai/new" + (question ? "?q=" + encodeURIComponent(question) : ""));
			return;
		}
		if (question) Zotero.Utilities.Internal.copyTextToClipboard(question);
		let opened = this.launch(chat);
		if (!question) return;
		let pasted = false;
		try {
			pasted = opened && Zotero.isWin && await this.paste();
		}
		catch (e) {
			Zotero.logError(e);
		}
		if (!pasted) this.say("Your question is copied. Press Ctrl+V in the chat.");
	},

	// Opens a link of ours without Zotero's question "Open the claude link with Claude?".
	// Other links still ask. Returns false if it opened in the browser instead.
	launch(link) {
		let { classes, interfaces } = Components;
		let service = classes["@mozilla.org/uriloader/external-protocol-service;1"]
			.getService(interfaces.nsIExternalProtocolService);
		let found = {};
		let handler = service.getProtocolHandlerInfoFromOS("claude", found);
		if (!found.value) {
			// Claude Desktop is not installed
			Zotero.launchURL(link.replace(/^claude:/, "https:"));
			return false;
		}
		handler.preferredAction = interfaces.nsIHandlerInfo.useSystemDefault;
		handler.launchWithURI(Services.io.newURI(link), null);
		return true;
	},

	// A link or an ID that the user pasted -> a link for Claude Desktop, or ""
	link(text) {
		text = (text || "").trim();
		if (/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(text)) text = "https://claude.ai/chat/" + text;
		let path = /^(?:https|claude):\/\/claude\.ai\/([\w/-]+)(?:[?#].*)?$/.exec(text)?.[1];
		return path && !/^(new|login|logout|magic|onboarding)\b/.test(path) ? "claude://claude.ai/" + path : "";
	},

	say(text) {
		let message = new Zotero.ProgressWindow({ closeOnClick: true });
		message.changeHeadline("Claude");
		message.addDescription(text);
		message.show();
		message.startCloseTimer(6000);
	},

	// ---- Paste (Windows) ----

	// Waits until Claude is the active window, then presses Ctrl+V. Never presses Enter.
	async paste() {
		let windows = this.windows();
		try {
			for (let i = 0; !windows.claudeIsActive(); i++) {
				if (i == 40) return false;
				await Zotero.Promise.delay(150);
			}
			let wait = Zotero.Prefs.get(this.PREF_WAIT);
			await Zotero.Promise.delay(Number.isFinite(wait) ? wait : 1500);
			for (let i = 0; windows.keyIsHeld(); i++) {
				if (i == 20) return false;
				await Zotero.Promise.delay(100);
			}
			// The user may have gone to another window meanwhile
			if (!windows.claudeIsActive()) return false;
			windows.pressCtrlV();
			return true;
		}
		finally {
			windows.close();
		}
	},

	windows() {
		let { ctypes } = ChromeUtils.importESModule("resource://gre/modules/ctypes.sys.mjs");
		let user32 = ctypes.open("user32.dll"), kernel32 = ctypes.open("kernel32.dll");
		let { winapi_abi: abi, voidptr_t: HANDLE, uint32_t: DWORD, int: BOOL, uint8_t: BYTE } = ctypes;
		let getForegroundWindow = user32.declare("GetForegroundWindow", abi, HANDLE);
		let getProcessID = user32.declare("GetWindowThreadProcessId", abi, DWORD, HANDLE, DWORD.ptr);
		let getKeyState = user32.declare("GetAsyncKeyState", abi, ctypes.int16_t, ctypes.int);
		let keyEvent = user32.declare("keybd_event", abi, ctypes.void_t, BYTE, BYTE, DWORD, ctypes.uintptr_t);
		let openProcess = kernel32.declare("OpenProcess", abi, HANDLE, DWORD, BOOL, DWORD);
		let getProcessPath = kernel32.declare("QueryFullProcessImageNameW", abi, BOOL, HANDLE, DWORD, ctypes.char16_t.ptr, DWORD.ptr);
		let closeHandle = kernel32.declare("CloseHandle", abi, BOOL, HANDLE);
		// The key and its place on the keyboard
		const CTRL = [0x11, 0x1D], V = [0x56, 0x2F], KEY_UP = 2, QUERY_LIMITED_INFORMATION = 0x1000;
		return {
			claudeIsActive() {
				let window = getForegroundWindow();
				if (window.isNull()) return false;
				let id = DWORD(0);
				getProcessID(window, id.address());
				let process = openProcess(QUERY_LIMITED_INFORMATION, 0, id.value);
				if (process.isNull()) return false;
				let path = ctypes.char16_t.array(1024)(), size = DWORD(1024);
				let ok = getProcessPath(process, 0, path, size.address());
				closeHandle(process);
				return !!ok && /\\claude\.exe$/i.test(path.readString());
			},
			// Shift, Ctrl, Alt or a Windows key would change what Ctrl+V does
			keyIsHeld: () => [0x10, 0x11, 0x12, 0x5B, 0x5C].some(key => getKeyState(key) < 0),
			pressCtrlV() {
				keyEvent(...CTRL, 0, 0);
				keyEvent(...V, 0, 0);
				keyEvent(...V, KEY_UP, 0);
				keyEvent(...CTRL, KEY_UP, 0);
			},
			close() {
				user32.close();
				kernel32.close();
			},
		};
	},

	// ---- Menu ----

	chooseChat(win) {
		let title = "Claude chat for your questions";
		let saved = Zotero.Prefs.get(this.PREF_CHAT) || "";
		let copied = Zotero.Utilities.Internal.getClipboard("text/plain") || "";
		let input = { value: this.link(copied) ? copied.trim() : saved };
		let ok = Services.prompt.prompt(win, title,
			"Paste the link of a Claude chat. The key C then writes your question in this chat, "
			+ "in Claude Desktop. You read it and press Enter.\n\n"
			+ "Leave it empty to ask every question in a new chat.", input, null, {});
		if (!ok) return;
		let link = this.link(input.value);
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
};
