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

async function testWords(words) {
	let plain = value => JSON.parse(JSON.stringify(value));

	for (let group of [
		["stride", "strides", "Strides"], ["strive", "strives", "striving", "strived"],
		["lag", "lags", "lagging", "lagged"], ["facet", "facets"], ["embody", "embodies", "embodied"],
		["approach", "approaches"], ["compliance", "Compliance"], ["rethink", "rethinking"],
	]) {
		assert.equal(new Set(group.map(w => words.stem(w))).size, 1, group.join());
	}
	assert.notEqual(words.stem("stride"), words.stem("strive"));
	assert.notEqual(words.stem("process"), words.stem("proces"));
	assert.equal(words.stem("κανόνες"), "κανόνες");

	let parse = (text, comment) => plain(words.parse(text, comment));
	assert.deepEqual(parse("strive", "strive: to try hard"), [{ term: "strive", meaning: "to try hard" }]);
	assert.deepEqual(parse("Trade-offs.", "a compromise"), [{ term: "Trade-offs", meaning: "a compromise" }]);
	assert.deepEqual(
		parse("It does not wholly elucidate it.", "wholly: completely\nelucidate: explain\n\nMeaning: not clear"),
		[{ term: "wholly", meaning: "completely" }, { term: "elucidate", meaning: "explain" }]
	);
	assert.deepEqual(parse("a long sentence with many words", "my own thoughts"), []);
	assert.deepEqual(parse("strive", ""), []);

	let annotation = (text, comment, rects = [[0, 0, 1, 1]]) => ({
		annotationType: "underline",
		annotationText: text,
		annotationComment: comment,
		annotationColor: "#ffd400",
		annotationPosition: JSON.stringify({ pageIndex: 0, rects }),
	});
	let search = async (annotations, text) => {
		words.reset();
		let id = notes.push({ getAnnotations: () => annotations }) - 1;
		let vocabulary = await words.load(id);
		return words.find(vocabulary, words.tokens(letters(text)), 0);
	};
	let found = await search(
		[annotation("lags behind", "to be slower than the others"), annotation("trade-off", "giving up one thing to get another"), annotation("elucidate", "explain")],
		"We were lagging behind. Trade-offs! One trade-\noff to eluci-\ndate. Behind lags nothing."
	);
	assert.deepEqual(found.map(f => f.entry.term), ["lags behind", "trade-off", "trade-off", "elucidate"]);
	assert.deepEqual(found.map(f => f.rects.length), [1, 1, 2, 2]);

	// The word that the user marked does not get a second mark
	found = await search([annotation("strive", "try", [[0, 700, 30, 710]])], "strive and strive");
	assert.equal(found.length, 1);

	words.toggle(false);
	assert.equal(words.enabled, false);
	words.toggle(true);
	assert.equal(words.enabled, true);
}

function testYouGlish(youglish, claude, google) {
	assert.equal(youglish.clean(" “Trade-offs”, "), "Trade-offs");
	assert.equal(youglish.clean("lags\nbehind"), "lags behind");
	assert.equal(youglish.clean("this selection has many more words than one search needs"), "");
	assert.equal(youglish.clean("..."), "");
	assert.equal(youglish.url("lags behind?"), "https://youglish.com/pronounce/lags%20behind%3F/english");

	// Only in the right-click menus, and nothing opens before the click
	assert.deepEqual(listeners.map(l => l.type), ["createViewContextMenu", "createAnnotationContextMenu",
		"renderToolbar", "createViewContextMenu", "createAnnotationContextMenu",
		"createViewContextMenu", "createAnnotationContextMenu"]);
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
		_selectionRanges: [],
	};
	let reader = { type: "pdf", itemID: 1, _internalReader: { _primaryView: view } };
	let menu = (x, y) => {
		let items = [];
		listeners[0].handler({ reader, params: { x, y }, append: item => items.push(item) });
		return items;
	};
	let items = menu(100 + 25, 40 + 10 + 95);
	assert.deepEqual(items.map(i => i.label), ["Search “strive” on YouGlish"]);
	assert.deepEqual(launched, []);
	let shown = [];
	youglish.allowSound = () => {};
	youglish.panel.show = (win, uri, outside) => shown.push([win, uri, outside]);
	reader._window = "reader window";
	items[0].onCommand();
	assert.deepEqual(shown, [["reader window", "root/youglish.html#strive", "https://youglish.com/pronounce/strive/english"]]);
	assert.deepEqual(launched, []);
	// If the panel can't open, the word opens in the browser
	youglish.panel.show = () => { throw new Error("no panel"); };
	items[0].onCommand();
	assert.deepEqual(launched, ["https://youglish.com/pronounce/strive/english"]);

	// The panel can be moved and resized, but not lost
	let win = { innerWidth: 1200, innerHeight: 800 }, rect = { left: 700, top: 150, width: 440, height: 600 };
	let drag = (...args) => ({ ...youglish.panel.fit(youglish.panel.dragged(rect, ...args), win) });
	assert.deepEqual(drag("", -100, 20), { ...rect, left: 600, top: 170 });
	assert.deepEqual(drag("", 5000, 5000), { ...rect, left: 760, top: 200 });
	assert.deepEqual(drag("se", 30, -100), { ...rect, width: 470, height: 500 });
	assert.deepEqual(drag("nw", 5000, 5000), { left: 840, top: 350, width: 300, height: 400 });
	assert.deepEqual(drag("nw", -5000, 0), { ...rect, left: 0, width: 1140 });
	assert.deepEqual({ ...youglish.panel.savedRect(win) }, { left: 736, top: 176, width: 440, height: 600 });
	prefs[youglish.panel.pref] = JSON.stringify(rect);
	assert.deepEqual({ ...youglish.panel.savedRect(win) }, rect);
	assert.equal(menu(100 + 25, 40 + 10 + 300).length, 0);
	view._selectionRanges = [{ collapsed: false, text: "strive hard", position: { pageIndex: 0, rects: [[15, 700, 70, 710]] } }];
	assert.deepEqual(menu(100 + 25, 40 + 10 + 95).map(i => i.label), ["Search “strive hard” on YouGlish"]);

	// Claude: a new chat with a question, and only after a click
	let asked = [];
	claude.panel.show = (win, uri) => asked.push(decodeURIComponent(uri));
	let claudeMenu = (x, y) => {
		let items = [];
		listeners[3].handler({ reader, params: { x, y }, append: item => items.push(item) });
		return items;
	};
	items = claudeMenu(100 + 25, 40 + 10 + 95);
	assert.deepEqual(items.map(i => i.label), ["Ask Claude about “strive hard”"]);
	view._selectionRanges = [];
	items = claudeMenu(100 + 25, 40 + 10 + 95);
	assert.deepEqual(items.map(i => i.label), ["Ask Claude about “strive”"]);
	assert.deepEqual(asked, []);
	items[0].onCommand();
	assert.equal(asked.length, 1);
	assert.ok(asked[0].startsWith("https://claude.ai/new?q=What does “strive” mean here?"));
	assert.ok(asked[0].includes("The sentence: “we strive hard”"));
	assert.equal(claudeMenu(100 + 25, 40 + 10 + 300).length, 0);

	// Google: the meaning in this sentence
	let opened = [];
	google.panel.show = (win, uri) => opened.push(decodeURIComponent(uri));
	items = [];
	listeners[5].handler({ reader, params: { x: 100 + 25, y: 40 + 10 + 95 }, append: item => items.push(item) });
	assert.deepEqual(items.map(i => i.label), ["Explain “strive” with Google"]);
	assert.deepEqual(opened, []);
	items[0].onCommand();
	assert.equal(opened[0], "https://www.google.com/search?udm=50&hl=en&q=What does “strive” mean here? "
		+ "Use simple English and give synonyms. The sentence: “we strive hard”");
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

	await testWords(context.MyWords);
	testYouGlish(context.YouGlish, context.ClaudeChat, context.GoogleMeaning);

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
