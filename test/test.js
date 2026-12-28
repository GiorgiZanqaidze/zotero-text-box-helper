// Runs the plugin against a small fake Zotero: node test/test.js
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

let saved = [], erased = [], errors = [], observer = null;
let notes = [];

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
		async erase() { erased.push(id); },
	};
	notes.push(item);
	return id;
}

const Zotero = {
	Item,
	Items: { getAsync: async id => notes[id] },
	DB: { executeTransaction: async fn => fn() },
	Promise: { delay: async () => {} },
	Notifier: {
		registerObserver(o) { observer = o; return "id"; },
		unregisterObserver() { observer = null; },
	},
	logError: e => errors.push(e.message),
	getMainWindow() { throw new Error("no window in tests"); },
};

const context = vm.createContext({ Zotero });
vm.runInContext(fs.readFileSync(path.join(__dirname, "../src/bootstrap.js"), "utf8"), context);

async function run(type, tags, comment) {
	saved = []; erased = []; errors = [];
	let id = note(type, tags, comment);
	observer.notify("add", "item", [id]);
	await new Promise(resolve => setTimeout(resolve, 20));
	return { saved, erased, errors, id };
}
const draw = shapes => run("note", ["make-drawing"], JSON.stringify({ s: shapes }));

(async () => {
	context.startup();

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
