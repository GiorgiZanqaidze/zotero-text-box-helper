// Runs the plugin against a small fake Zotero: node test/test.js
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

let saved = [], erased = [], errors = [], observer = null;
let notes = [];
let inTransaction = false;

class Item {
	constructor(type) { this.itemType = type; }
	async save() { saved.push(this); }
}

function note(type, tags, comment) {
	let id = notes.length;
	let item = {
		isAnnotation: () => true,
		annotationType: type,
		annotationComment: comment,
		annotationColor: "#2ea8e5",
		annotationPageLabel: "8",
		annotationSortIndex: "00027|000100|00492",
		annotationPosition: JSON.stringify({ pageIndex: 27, rects: [[100, 378, 122, 400]] }),
		libraryID: 1,
		parentID: 5,
		hasTag: tag => tags.includes(tag),
		getTags: () => tags.map(tag => ({ tag })),
		async eraseTx() {
			// Erasing together with saving leaves the icon on the screen
			assert.equal(inTransaction, false);
			erased.push(id);
		},
	};
	notes.push(item);
	return id;
}

const Zotero = {
	Item,
	Items: { getAsync: async id => notes[id] },
	DB: {
		async executeTransaction(fn) {
			inTransaction = true;
			await fn();
			inTransaction = false;
		},
	},
	Promise: { delay: async () => {} },
	Libraries: { userLibraryID: 1 },
	Notifier: {
		registerObserver(o) { observer = o; return "id"; },
		unregisterObserver() { observer = null; },
	},
	logError: e => errors.push(e.message),
	getMainWindow() { throw new Error("no window in tests"); },
};

let prefs = {};
Zotero.Prefs = { get: name => prefs[name], set: (name, value) => { prefs[name] = value; } };
let listeners = [], launched = [];
Zotero.Reader = {
	_readers: [],
	registerEventListener: (type, handler, id) => listeners.push({ type, handler, id }),
};
Zotero.launchURL = url => launched.push(url);
Zotero.getMainWindows = () => [];

const load = file => vm.runInContext(fs.readFileSync(path.join(__dirname, "../src", file), "utf8"), context);
const context = vm.createContext({
	Zotero,
	Services: { io: { newURI: url => url }, scriptloader: { loadSubScript: url => load(url.replace("root/", "")) } },
	setInterval: () => 1,
	clearInterval() {},
});
load("bootstrap.js");

async function run(type, tags, comment) {
	saved = []; erased = []; errors = [];
	let id = note(type, tags, comment);
	observer.notify("add", "item", [id]);
	await new Promise(resolve => setTimeout(resolve, 20));
	return { saved, erased, errors, id };
}
const draw = shapes => run("note", ["make-drawing"], JSON.stringify({ s: shapes }));

// "Two words-\nhere" -> letters like the ones from Zotero's PDF reader
function letters(text) {
	let chars = [], x = 0, y = 700;
	for (let c of text) {
		let last = chars.at(-1);
		if (c == "\n") {
			last.lineBreakAfter = true;
			if (last.c == "-") last.ignorable = true;
			x = 0;
			y -= 20;
			continue;
		}
		if (c == " ") last.spaceAfter = true;
		else chars.push({ c, rect: [x, y, x + 5, y + 10] });
		x += 5;
	}
	return chars;
}

async function testNotes(hover, lookup) {
	let plain = value => JSON.parse(JSON.stringify(value));
	let annotation = (type, comment, position) => ({
		annotationType: type, annotationComment: comment, annotationPosition: JSON.stringify(position),
	});
	let list = [
		annotation("underline", "my <b>own</b> thoughts", { pageIndex: 0, rects: [[0, 0, 100, 10], [0, 10, 100, 20]] }),
		annotation("highlight", "strive: to try hard", { pageIndex: 0, rects: [[40, 0, 60, 10]], nextPageRects: [[1, 1, 2, 2]] }),
		annotation("note", "sticky", { pageIndex: 2, rects: [[1, 1, 23, 23]] }),
		annotation("image", "x".repeat(900), { pageIndex: 3, rects: [[1, 1, 23, 23]] }),
		// Visible anyway, empty or broken
		annotation("text", "already visible", { pageIndex: 2, rects: [[1, 1, 2, 2]] }),
		annotation("ink", "", { pageIndex: 2, paths: [] }),
		annotation("highlight", " ", { pageIndex: 2, rects: [[1, 1, 2, 2]] }),
		{ annotationType: "highlight", annotationComment: "broken", annotationPosition: "{" },
	];
	hover.reset();
	let id = notes.push({ getAnnotations: () => list }) - 1;
	let found = await hover.load(id);
	assert.equal(found.length, 5);
	let at = (pageIndex, x, y) => hover.at(found, { pageIndex, x, y })?.text;
	assert.equal(at(0, 10, 5), "my own thoughts");
	assert.equal(at(0, 50, 15), "my own thoughts");
	// The word wins over the sentence around it
	assert.equal(at(0, 50, 5), "strive: to try hard");
	assert.equal(at(1, 1.5, 1.5), "strive: to try hard");
	assert.equal(at(2, 12, 12), "sticky");
	assert.equal(at(3, 12, 12).length, 701);
	assert.equal(at(0, 50, 50), undefined);
	assert.equal(await hover.load(id), found);
	list.pop();
	hover.reset();
	assert.notEqual(await hover.load(id), found);

	// Words split over two lines, for the lookup keys
	let words = plain(lookup.tokens(letters("One trade-\noff to eluci-\ndate it."))).map(t => [t.text, t.rects.length]);
	assert.deepEqual(words.filter(([, n]) => n == 2), [["tradeoff", 2], ["elucidate", 2]]);
}

async function testLookup({ Lookup, YouGlish, ClaudeChat, GoogleMeaning }) {
	assert.equal(YouGlish.accept(" “Trade-offs”, "), "Trade-offs");
	assert.equal(YouGlish.accept("lags\nbehind"), "lags behind");
	assert.equal(YouGlish.accept("this selection has many more words than one search needs"), "");
	assert.equal(YouGlish.accept("..."), "");
	assert.equal(YouGlish.url("lags behind?"), "https://youglish.com/pronounce/lags%20behind%3F/english");

	assert.deepEqual(listeners.map(l => l.type),
		["createViewContextMenu", "createAnnotationContextMenu"]);
	assert.ok(listeners.every(l => l.id == "test-id"));
	let page = {
		id: 1,
		div: { clientLeft: 0, clientTop: 0, getBoundingClientRect: () => ({ left: 0, top: 10, right: 500, bottom: 810 }) },
		viewport: { transform: [1, 0, 0, -1, 0, 800] },
	};
	let view = {
		_iframe: { getBoundingClientRect: () => ({ left: 100, top: 40, width: 500, height: 900 }) },
		_pages: [{ originalPage: page }],
		_pdfPages: { 0: { chars: letters("we strive hard") } },
		_pageLabels: { 0: "10" },
		_selectionRanges: [],
	};
	let reader = { type: "pdf", itemID: 1, _window: "win", _internalReader: { _primaryView: view } };
	let menu = (x, y) => {
		let items = [];
		listeners[0].handler({ reader, params: { x, y }, append: item => items.push(item) });
		return items;
	};

	// A fake panel that only writes down what it is told
	let pages = {}, visible = "";
	let panel = Lookup.panel;
	let real = { showTab: panel.onTab };
	YouGlish.allowSound = () => {};
	panel.page = (win, id) => pages[id];
	panel.visible = () => visible;
	panel.load = (win, id, { uri, outside, about }) => {
		pages[id] = { uri: decodeURIComponent(uri), outside, about, browser: { focus() {}, currentURI: { spec: uri } } };
		visible = id;
	};
	panel.show = (win, id) => { visible = id; };
	panel.hide = () => { visible = ""; };

	// A fake Claude Desktop
	let opened = [], installed = true, copied = "", pasted = [], canPaste = true, notes = [];
	context.Zotero.isWin = true;
	context.Components = {
		interfaces: { nsIHandlerInfo: { useSystemDefault: 4 } },
		classes: { "@mozilla.org/uriloader/external-protocol-service;1": { getService: () => ({
			getProtocolHandlerInfoFromOS(scheme, found) {
				assert.equal(scheme, "claude");
				found.value = installed;
				return { launchWithURI(uri) { assert.equal(this.preferredAction, 4); opened.push(decodeURIComponent(uri)); } };
			},
		}) } },
	};
	context.Zotero.Utilities = { Internal: { copyTextToClipboard: text => { copied = text; }, getClipboard: () => copied } };
	ClaudeChat.say = text => notes.push(text);
	let realPaste = ClaudeChat.paste;
	ClaudeChat.paste = async () => { if (canPaste) pasted.push(copied); return canPaste; };
	let settle = () => new Promise(resolve => setTimeout(resolve, 5));

	// Right-click: nothing opens before the click
	let items = menu(100 + 25, 40 + 10 + 95);
	assert.deepEqual(items.map(i => i.label), ["Explain “strive” with Google (G)", "Hear “strive” on YouGlish (Y)", "Ask Claude about “strive” (C)"]);
	assert.deepEqual(pages, {});
	items[0].onCommand();
	assert.equal(pages.google.uri, "https://www.google.com/search?udm=50&hl=en&q=What does “strive” mean here? "
		+ "Use simple English and give synonyms. The sentence: “we strive hard”");
	items[1].onCommand();
	assert.equal(pages.youglish.uri, "root/youglish.html#strive");
	assert.equal(pages.youglish.outside, "https://youglish.com/pronounce/strive/english");
	items[2].onCommand();
	// No saved chat: a new chat, and the link brings the question
	assert.deepEqual(opened, ["claude://claude.ai/new?q=What does “strive” mean here? Explain it shortly, in simple words.\n"
		+ "The sentence: “we strive hard”"]);
	assert.deepEqual([copied, pages.claude], ["", undefined]);
	assert.equal(menu(100 + 25, 40 + 10 + 300).length, 0);

	// Keys
	let used;
	let press = (key, more = {}) => {
		used = false;
		Lookup.onKey(reader, {
			key, code: "Key" + key.toUpperCase(), target: { closest: () => null },
			preventDefault() { used = true; }, stopPropagation() {}, ...more,
		});
		return used;
	};
	pages = {};
	Lookup.last.clear();
	assert.equal(press("g"), false);
	Lookup.mouse = { view, x: 25, y: 10 + 95 };
	assert.equal(press("g"), true);
	assert.equal(pages.google.about, "strive");
	assert.equal(visible, "google");
	// Not while typing, not with Ctrl, and not other keys
	pages = {};
	assert.equal(press("g", { target: { closest: () => ({}) } }), false);
	assert.equal(press("g", { ctrlKey: true }), false);
	assert.equal(press("h"), false);
	assert.deepEqual(pages, {});
	// The Georgian keyboard
	assert.equal(press("გ", { code: "KeyG" }), true);
	assert.equal(pages.google.about, "strive");
	// The mouse is over the panel: the last word again
	Lookup.mouse = null;
	assert.equal(press("y"), true);
	assert.equal(pages.youglish.about, "strive");
	press("Escape");
	assert.equal(visible, "");
	// Selected text wins over the mouse
	view._selectionRanges = [{ collapsed: false, text: "strive hard", position: { pageIndex: 0, rects: [[15, 700, 70, 710]] } }];
	press("g");
	assert.equal(pages.google.about, "strive hard");
	assert.ok(menu(100 + 25, 40 + 10 + 95)[1].label.includes("“strive hard”"));
	view._selectionRanges = [];
	// Turned off
	prefs[Lookup.PREF_KEYS] = false;
	assert.equal(press("g"), false);
	delete prefs[Lookup.PREF_KEYS];

	// Tabs show the same word
	real.showTab("win", "youglish");
	assert.equal(pages.youglish.about, "strive hard");

	// Only a link of a Claude chat is accepted
	let id = "0f8fad5b-d9cb-469f-a165-70867728950e", chat = `claude://claude.ai/chat/${id}`;
	for (let link of [`https://claude.ai/chat/${id}`, ` ${id}\n`, `https://claude.ai/chat/${id}?a=b#c`, chat]) {
		assert.equal(ClaudeChat.link(link), chat);
	}
	for (let link of ["", null, "hello", "https://claude.ai/new", "https://claude.ai/login", "https://claude.ai/",
		"https://evil.example/chat/1", "https://claude.ai.evil.example/chat/1", "javascript:alert(1)",
		'https://claude.ai/chat/1" & calc']) {
		assert.equal(ClaudeChat.link(link), "");
	}

	// The saved chat opens, and the question is pasted
	context.Zotero.Items.get = () => ({ getField: () => "My Book" });
	prefs[ClaudeChat.PREF_CHAT] = chat;
	opened = [];
	visible = "";
	assert.equal(press("c"), true);
	await settle();
	assert.deepEqual([opened, visible, notes], [[chat], "", []]);
	assert.deepEqual(pasted, ["What does “strive hard” mean here? Explain it shortly, in simple words.\n"
		+ "The sentence: “we strive hard”\nFrom: My Book, page 10"]);
	// If that fails, the user is told to paste
	canPaste = false;
	press("c");
	await settle();
	assert.equal(notes.length, 1);
	// Claude Desktop is not installed: the browser
	installed = false;
	press("c");
	await settle();
	assert.deepEqual(launched, [`https://claude.ai/chat/${id}`]);
	assert.equal(notes.length, 2);
	installed = true;
	launched.length = 0;

	// With a session ID, C sends the question in the background and nothing opens
	let sent = [], toasts = [], fail = "";
	let realRun = ClaudeChat.runClaudeCode;
	ClaudeChat.toast = (win, text) => toasts.push(text);
	ClaudeChat.runClaudeCode = async (args, text) => {
		await settle();
		if (fail) throw new Error(fail);
		sent.push([args.join(" "), text]);
	};
	prefs[ClaudeChat.PREF_SESSION] = "cse_01Abc";
	opened = [];
	Lookup.mouse = { view, x: 25, y: 10 + 95 };
	Lookup.lastC = -Infinity;
	assert.equal(press("x"), false);
	assert.equal(press("c"), true);
	press("c");
	await ClaudeChat.queue;
	assert.deepEqual(sent, [["-p --cloud cse_01Abc", "What does “strive” mean here? Explain it shortly, in simple words.\n"
		+ "The sentence: “we strive hard”\nFrom: My Book, page 10"]]);
	assert.deepEqual(toasts, ["Sending “strive” to Claude…", "Claude already has “strive”. C + X opens the chat.",
		"Sent “strive” to Claude. C + X opens the chat."]);
	assert.deepEqual(opened, []);
	// X too late, or after another key, is not C + X
	Lookup.lastC -= Lookup.COMBO;
	assert.equal(press("x"), false);
	press("c");
	press("h");
	assert.equal(press("x"), false);
	assert.deepEqual(opened, []);
	// C + X also opens the chat. C may be held for long
	press("c");
	Lookup.lastC -= Lookup.COMBO;
	press("c", { repeat: true });
	assert.equal(press("x"), true);
	assert.equal(press("x"), false);
	assert.deepEqual([opened, sent.length], [[chat], 1]);
	// Nothing under the mouse: an old word is not sent
	Lookup.mouse = null;
	ClaudeChat.lastSent = "";
	press("c");
	await ClaudeChat.queue;
	assert.equal(sent.length, 1);
	// A question that failed can be sent again
	Lookup.mouse = { view, x: 25, y: 10 + 95 };
	fail = "Error: sessions require authentication with a Claude.ai account";
	press("c");
	await ClaudeChat.queue;
	assert.equal(toasts.at(-1), "Not sent: “strive”. Run this in a terminal: claude auth login");
	fail = "";
	press("c");
	await ClaudeChat.queue;
	assert.equal(sent.length, 2);
	// Only a session ID, no link: the browser
	prefs[ClaudeChat.PREF_CHAT] = "";
	press("c");
	press("x");
	assert.deepEqual(launched, ["https://claude.ai/code/session_01Abc"]);
	launched.length = 0;
	prefs[ClaudeChat.PREF_CHAT] = chat;
	prefs[ClaudeChat.PREF_SESSION] = "";

	// Claude Code gets the question through stdin
	let ran, output, exitCode;
	Object.assign(context, { setTimeout, clearTimeout });
	context.ChromeUtils = { importESModule: () => ({ Subprocess: {
		pathSearch: async () => { throw new Error("not found"); },
		call: async (options) => {
			ran = { ...options, text: "" };
			return {
				stdin: { write: async (text) => { ran.text += text; }, close: async () => {} },
				stdout: { readString: async () => { let part = output; output = ""; return part; } },
				wait: async () => ({ exitCode }), kill() {},
			};
		},
	} }) };
	context.Components.interfaces.nsIFile = {};
	context.Services.dirsvc = { get: name => ({ path: name }) };
	context.PathUtils = { join: (...parts) => parts.join("/") };
	context.IOUtils = { exists: async () => true };
	[output, exitCode] = ["Sent", 0];
	await realRun.call(ClaudeChat, ["-p"], "--help");
	assert.deepEqual([ran.command, [...ran.arguments], ran.text], ["Home/.local/bin/claude.exe", ["-p"], "--help"]);
	[output, exitCode] = ["Error: no", 1];
	await assert.rejects(realRun.call(ClaudeChat, ["-p"], ""), /Error: no/);
	// Installed with npm: cmd.exe finds it
	context.IOUtils.exists = async () => false;
	[output, exitCode] = ["Sent", 0];
	await realRun.call(ClaudeChat, ["-p", "--cloud", "cse_1"], "a & b");
	assert.deepEqual([ran.command, [...ran.arguments], ran.text], ["SysD/cmd.exe", ["/C", "claude -p --cloud cse_1"], "a & b"]);
	assert.equal(ClaudeChat.reason(new Error("'claude' is not recognized as an internal or external command")),
		"Claude Code is not installed on this computer.");
	context.Zotero.isWin = false;
	await assert.rejects(realRun.call(ClaudeChat, ["-p"], ""), /not installed/);
	context.Zotero.isWin = true;

	// Pasting: only into Claude, and only when no other key is held
	let active, held, pressed, closed;
	ClaudeChat.windows = () => ({
		claudeIsActive: () => active.length > 1 ? active.shift() : active[0],
		keyIsHeld: () => held-- > 0,
		pressCtrlV: () => { pressed++; },
		close: () => { closed++; },
	});
	for (let [when, keys, result] of [
		[[false, false, true], 2, true], [[false], 0, false],
		// The user went to another window
		[[true, false], 0, false],
		[[true], 100, false],
	]) {
		[active, held, pressed, closed] = [when, keys, 0, 0];
		assert.equal(await realPaste.call(ClaudeChat), result);
		assert.deepEqual([pressed, closed], [result ? 1 : 0, 1]);
	}

	// The menu item
	let answer = "nonsense", alerts = 0, offered;
	context.Services.prompt = {
		prompt: (win, title, text, input) => { offered = input.value; input.value = answer; return answer !== null; },
		alert: () => { alerts++; },
	};
	copied = id;
	ClaudeChat.chooseChat("win");
	assert.deepEqual([offered, alerts, prefs[ClaudeChat.PREF_CHAT]], [chat, 1, chat]);
	answer = "";
	ClaudeChat.chooseChat("win");
	assert.equal(prefs[ClaudeChat.PREF_CHAT], "");
	answer = id;
	ClaudeChat.chooseChat("win");
	assert.equal(prefs[ClaudeChat.PREF_CHAT], chat);
	// A copied session ID is added to the saved link
	copied = "https://claude.ai/code/session_01Abc?from=cli&m=0";
	answer = `cse_01Abc https://claude.ai/chat/${id}`;
	ClaudeChat.chooseChat("win");
	assert.equal(offered, chat + " session_01Abc");
	assert.deepEqual([prefs[ClaudeChat.PREF_CHAT], prefs[ClaudeChat.PREF_SESSION]], [chat, "cse_01Abc"]);
	for (let text of ["cse_1 and more", "cse_1;calc", "cse_1 cse_2", "--help"]) assert.equal(ClaudeChat.parse(text).ok, false);
	prefs[ClaudeChat.PREF_SESSION] = "";

	// If the panel can't open, the word opens in the browser
	panel.load = () => { throw new Error("no panel"); };
	press("y");
	assert.deepEqual(launched, ["https://youglish.com/pronounce/strive/english"]);

	// The panel can be moved and resized, but not lost
	let win = { innerWidth: 1200, innerHeight: 800 }, rect = { left: 700, top: 150, width: 440, height: 600 };
	let drag = (...args) => ({ ...panel.fit(panel.dragged(rect, ...args), win) });
	assert.deepEqual(drag("", -100, 20), { ...rect, left: 600, top: 170 });
	assert.deepEqual(drag("", 5000, 5000), { ...rect, left: 760, top: 200 });
	assert.deepEqual(drag("se", 30, -100), { ...rect, width: 470, height: 500 });
	assert.deepEqual(drag("nw", 5000, 5000), { left: 820, top: 350, width: 320, height: 400 });
	assert.deepEqual(drag("nw", -5000, 0), { ...rect, left: 0, width: 1140 });
	assert.deepEqual({ ...panel.savedRect(win) }, { left: 716, top: 156, width: 460, height: 620 });
	prefs[panel.pref] = JSON.stringify(rect);
	assert.deepEqual({ ...panel.savedRect(win) }, rect);
}

async function testUpdate(updater) {
	assert.equal(updater.id, "test-id");
	// A sticky note asks for the update, and is then removed
	let real = updater.run, runs = 0;
	updater.run = () => { runs++; };
	let r = await run("note", ["update-plugin"], "");
	assert.deepEqual([runs, r.erased, r.saved], [1, [r.id], []]);
	await run("highlight", ["update-plugin"], "");
	assert.equal(runs, 1);
	// Not from a shared group library
	let id = note("note", ["update-plugin"], "");
	notes[id].libraryID = 2;
	erased = [];
	observer.notify("add", "item", [id]);
	await new Promise(resolve => setTimeout(resolve, 20));
	assert.deepEqual([runs, erased], [1, []]);
	updater.run = real;

	let said = [], installed = 0, answer;
	updater.say = text => said.push(text);
	updater.find = async () => answer();
	answer = () => null;
	await updater.run();
	answer = () => ({ version: "9.9.9", install: async () => { installed++; } });
	await updater.run();
	errors = [];
	answer = () => { throw new Error("offline"); };
	await updater.run();
	assert.equal(installed, 1);
	assert.deepEqual(errors, ["offline"]);
	assert.ok(said.includes("You already have the latest version."));
	assert.ok(said.includes("Installing version 9.9.9…"));
	assert.ok(said.at(-1).startsWith("The update did not work."));
	assert.equal(updater.busy, false);
}

(async () => {
	context.startup({ id: "test-id", rootURI: "root/" });

	let r = await run("note", ["make-textbox", "size-12"], "one\ntwo");
	assert.equal(r.saved.length, 1);
	assert.equal(r.saved[0].annotationType, "text");
	assert.equal(r.saved[0].annotationComment, "one\ntwo");
	let position = JSON.parse(r.saved[0].annotationPosition);
	assert.equal(position.fontSize, 12);
	assert.equal(position.rects[0][0], 100);
	assert.equal(position.rects[0][3], 400);
	assert.deepEqual(r.erased, [r.id]);

	// Things that must be left alone
	for (let [type, tags] of [["note", []], ["highlight", ["make-textbox"]]]) {
		r = await run(type, tags, "mine");
		assert.equal(r.saved.length + r.erased.length, 0);
	}

	// Every kind of shape
	let kinds = {
		line: [0, 0, 50, 0], arrow: [0, 0, 50, 0], arrow2: [0, 0, 50, 0],
		curve: [0, 0, 20, 30, 50, 0], curvearrow: [0, 0, 20, 30, 50, 0],
		path: [0, 0, 10, 10, 20, 0], polygon: [0, 0, 10, 10, 20, 0], ellipse: [30, 30, 20, 10],
	};
	for (let kind of ["rect", "round", "diamond", "db", "cloud", "person", "check", "cross", "star"]) {
		kinds[kind] = [0, 0, 60, 40];
	}
	for (let [kind, numbers] of Object.entries(kinds)) {
		for (let fill of [undefined, "solid", "gradient", "hatch"]) {
			r = await draw([[kind, ...numbers, "label", { fill, shadow: true, dash: true }]]);
			assert.deepEqual(r.errors, [], kind);
			assert.deepEqual(r.erased, [r.id], kind);
			assert.equal(r.saved.at(-1).annotationComment, "label", kind);
			for (let item of r.saved) {
				assert.match(item.annotationColor, /^#[0-9a-f]{6}$/);
				assert.match(item.annotationSortIndex, /^\d{5}\|\d{6}\|\d{5}$/);
				if (item.annotationType != "ink") continue;
				for (let stroke of JSON.parse(item.annotationPosition).paths) {
					assert.ok(stroke.length >= 4 && stroke.every(Number.isFinite), kind);
				}
			}
		}
	}

	// Bad input keeps the sticky note
	for (let comment of ["not json", "{}", '{"s":[["blob",1,2]]}', '{"s":[["rect",1,2]]}', '{"s":[]}']) {
		r = await run("note", ["make-drawing"], comment);
		assert.equal(r.saved.length + r.erased.length, 0, comment);
		assert.equal(r.errors.length, 1, comment);
	}

	await testNotes(context.HoverNotes, context.Lookup);
	await testLookup(context);
	await testUpdate(context.Updater);

	context.shutdown();
	assert.equal(observer, null);

	// The version must be the same everywhere
	let read = file => JSON.parse(fs.readFileSync(path.join(__dirname, "..", file), "utf8"));
	let manifest = read("src/manifest.json");
	let update = read("updates.json").addons[manifest.applications.zotero.id].updates.at(-1);
	assert.equal(update.version, manifest.version);
	assert.ok(update.update_link.includes(`/v${manifest.version}/`));

	console.log("All tests passed");
})().catch((e) => {
	console.error(e);
	process.exit(1);
});
