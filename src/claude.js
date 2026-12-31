/* Claude: ask about a word in the Claude Desktop app.
 *
 * The user saves one chat (Tools menu): its session ID, its link, or both.
 *
 * With a session ID, Claude Code (its command line program) sends the question to the
 * chat in the background. No window opens and Claude starts to answer. C + X also opens
 * the chat.
 *
 * Without a session ID, the question goes into the text box of the chat, and the user
 * sends it. A link can open a chat but can't bring text with it, so the question is
 * copied, and on Windows also pasted. Without a saved chat it is a new chat.
 *
 * This plugin does not see the chat, and it needs no API key.
 */
var ClaudeChat = {
	id: "claude",
	key: "c",
	PREF_CHAT: "textBoxHelper.claudeChat",
	// How long Claude needs to show the chat, in milliseconds
	PREF_WAIT: "textBoxHelper.claudeWait",
	PREF_SESSION: "textBoxHelper.claudeSession",
	// Claude Code gets this long to send a question, in milliseconds
	SEND_TIME: 60000,
	lastSent: "",
	queue: Promise.resolve(),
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

	// ---- Send in the background ----

	session() {
		return this.sessionID(Zotero.Prefs.get(this.PREF_SESSION));
	},

	// Sends the question to the saved session. The user stays in the book.
	send(win, lookup) {
		let question = this.question(lookup), session = this.session();
		let short = lookup.text.length > 30 ? lookup.text.slice(0, 29) + "…" : lookup.text;
		// C + X on the same word only opens the chat
		if (question == this.lastSent) {
			this.toast(win, `Claude already has “${short}”. C + X opens the chat.`);
			return this.queue;
		}
		this.lastSent = question;
		this.toast(win, `Sending “${short}” to Claude…`, this.SEND_TIME);
		// One after another, so that the questions arrive in order
		this.queue = this.queue.then(async () => {
			try {
				await this.runClaudeCode(["-p", "--cloud", session], question);
				this.toast(win, `Sent “${short}” to Claude. C + X opens the chat.`);
			}
			catch (e) {
				Zotero.logError(e);
				if (this.lastSent == question) this.lastSent = "";
				this.toast(win, `Not sent: “${short}”. ${this.reason(e)}`, 10000);
			}
		});
		return this.queue;
	},

	reason(error) {
		let text = String(error?.message || error);
		if (/authenticat|log ?in/i.test(text)) return "Run this in a terminal: claude auth login";
		if (/is not recognized as/.test(text)) return "Claude Code is not installed on this computer.";
		return text.replace(/^Error: /, "").slice(0, 250);
	},

	// The text goes in through stdin: it can be long, and nothing in it can become an option
	async runClaudeCode(args, text) {
		let { Subprocess } = ChromeUtils.importESModule("resource://gre/modules/Subprocess.sys.mjs");
		let process = await Subprocess.call({
			...await this.claudeCode(Subprocess, args),
			workdir: this.home(),
			stderr: "stdout",
		});
		let late = false;
		let timer = setTimeout(() => {
			late = true;
			process.kill();
		}, this.SEND_TIME);
		try {
			try {
				await process.stdin.write(text);
				await process.stdin.close();
			}
			catch (e) {
				// Claude Code stopped before it read the question. Its output says why
			}
			let output = "", part;
			while ((part = await process.stdout.readString())) output += part;
			let { exitCode } = await process.wait();
			if (late) throw new Error("Claude Code did not answer.");
			if (exitCode) throw new Error(output.trim() || `Claude Code stopped with code ${exitCode}.`);
		}
		finally {
			clearTimeout(timer);
		}
	},

	home() {
		return Services.dirsvc.get("Home", Components.interfaces.nsIFile).path;
	},

	// How to start Claude Code -> { command, arguments }
	async claudeCode(Subprocess, args) {
		// Where the installer puts it. Zotero may have started before it was in PATH
		let file = PathUtils.join(this.home(), ".local", "bin", Zotero.isWin ? "claude.exe" : "claude");
		if (await IOUtils.exists(file)) return { command: file, arguments: args };
		if (Zotero.isWin) {
			// npm installs claude.cmd. Subprocess.pathSearch misses it: it reads PATH, but
			// Windows calls it Path. So cmd.exe finds it, as in a terminal. The arguments are
			// only options and a checked session ID
			let system = Services.dirsvc.get("SysD", Components.interfaces.nsIFile).path;
			return { command: PathUtils.join(system, "cmd.exe"), arguments: ["/C", ["claude", ...args].join(" ")] };
		}
		try {
			return { command: await Subprocess.pathSearch("claude"), arguments: args };
		}
		catch (e) {
			throw new Error("Claude Code is not installed on this computer.");
		}
	},

	// Opens the chat of the session
	show() {
		let chat = this.link(Zotero.Prefs.get(this.PREF_CHAT));
		if (chat) this.launch(chat);
		else Zotero.launchURL("https://claude.ai/code/" + this.session().replace(/^cse_/, "session_"));
	},

	// ---- Or open Claude with the question ----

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

	// A session ID or the link of a session -> the ID, or ""
	sessionID(text) {
		return /^(?:https:\/\/claude\.ai\/code\/)?((?:cse|session)_\w+)(?:[?#].*)?$/.exec((text || "").trim())?.[1] || "";
	},

	// A text with a link, a session ID or both -> { chat, session }
	parse(text) {
		let parts = (text || "").trim().split(/\s+/).filter(Boolean);
		let session = parts.map(part => this.sessionID(part)).find(Boolean) || "";
		let chat = parts.map(part => this.sessionID(part) ? "" : this.link(part)).find(Boolean) || "";
		return { chat, session, ok: parts.length == !!chat + !!session };
	},

	say(text) {
		let message = new Zotero.ProgressWindow({ closeOnClick: true });
		message.changeHeadline("Claude");
		message.addDescription(text);
		message.show();
		message.startCloseTimer(6000);
	},

	// A short message in the Zotero window. A window of its own could take the keyboard
	// from the book, and then the X of C + X would not arrive.
	toast(win, text, time = 2500) {
		this.hideToast();
		let toast = win.document.createElementNS("http://www.w3.org/1999/xhtml", "div");
		toast.className = "tbh-toast";
		toast.textContent = text;
		toast.style.cssText = "position:fixed;right:24px;bottom:24px;z-index:10001;max-width:360px;padding:8px 14px;"
			+ "border-radius:8px;background:#333;color:#fff;font:13px sans-serif;pointer-events:none;"
			+ "box-shadow:0 2px 12px rgba(0,0,0,.35);";
		win.document.documentElement.append(toast);
		this.shown = { toast, timer: setTimeout(() => this.hideToast(), time) };
	},

	hideToast() {
		if (!this.shown) return;
		clearTimeout(this.shown.timer);
		try {
			this.shown.toast.remove();
		}
		catch (e) {
			// The window is already closed
		}
		this.shown = null;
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
		let copied = this.parse(Zotero.Utilities.Internal.getClipboard("text/plain"));
		if (!copied.ok) copied = {};
		let input = { value: [
			copied.chat || this.link(Zotero.Prefs.get(this.PREF_CHAT)),
			copied.session || this.session(),
		].filter(Boolean).join(" ") };
		let ok = Services.prompt.prompt(win, title,
			"Paste the session ID of a Claude chat (cse_...), its link, or both with a space between them.\n\n"
			+ "With a session ID, the key C sends your question at once, in the background. "
			+ "C + X also opens the chat.\n\n"
			+ "With only a link, C opens the chat and writes your question there. You press Enter.\n\n"
			+ "Leave it empty to ask every question in a new chat.", input, null, {});
		if (!ok) return;
		let found = this.parse(input.value);
		if (!found.ok) {
			Services.prompt.alert(win, title, "This is not a Claude chat. A link looks like this: "
				+ "https://claude.ai/chat/... and a session ID looks like this: cse_...");
			return;
		}
		Zotero.Prefs.set(this.PREF_CHAT, found.chat);
		Zotero.Prefs.set(this.PREF_SESSION, found.session);
		this.lastSent = "";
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
