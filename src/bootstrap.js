/* Text Box Helper
 * Works only on new sticky notes that carry one of these tags:
 *
 * "make-textbox": the note's text becomes a text box at the same place.
 *   Optional tag "size-N" sets the font size (default 10).
 *
 * "make-drawing": the note's text is JSON and becomes pen drawings and labels:
 *   {"w": 1.5, "c": "#2ea8e5", "size": 9, "s": [shape, shape, ...]}
 *   shape = [kind, numbers..., "label"?, {options}?]
 *   Units are PDF points from the note's top-left corner, y pointing down.
 *
 *   line/arrow/arrow2  x1, y1, x2, y2          (arrow2 = both ends)
 *   curve/curvearrow   x1, y1, cx, cy, x2, y2  (bends towards cx, cy)
 *   path/polygon       x, y, x, y, ...         (polygon is closed)
 *   rect/round/diamond/db/cloud/person/check/cross/star  x, y, width, height
 *   ellipse            cx, cy, rx, ry
 *   text               x, y, "words"           (top-left corner)
 *   options: c (color), w (pen width), dash (true), size (label font size),
 *   tc (label color), shadow (true), fc (fill color, else a light tint of c),
 *   fill ("solid", "gradient", "hatch"; true = "solid")
 *
 * All parts are saved in one step. After that, the sticky note is erased.
 *
 * Two separate features: words.js marks words that the user has looked up, and
 * lookup.js opens a word on Google (google.js), YouGlish (youglish.js) or in a chat
 * with Claude (claude.js), all in one panel (panel.js).
 */
var TEXT_TAG = "make-textbox";
var DRAW_TAG = "make-drawing";
var UPDATE_TAG = "update-plugin";
var observerID = null;
var busy = new Set();

function measure(lines, fontSize) {
	try {
		let doc = Zotero.getMainWindow().document;
		let ctx = doc.createElementNS("http://www.w3.org/1999/xhtml", "canvas").getContext("2d");
		ctx.font = fontSize + "px sans-serif";
		return Math.max(...lines.map(l => ctx.measureText(l).width));
	}
	catch (e) {
		return Math.max(...lines.map(l => l.length)) * fontSize * 0.65;
	}
}

function textPosition(note, old, text) {
	let sizeTag = note.getTags().map(t => /^size-(\d{1,2})$/.exec(t.tag)).find(Boolean);
	let fontSize = sizeTag ? Math.min(48, Math.max(6, Number(sizeTag[1]))) : 10;
	let left = old.rects[0][0];
	let top = old.rects[0][3];
	let lines = text.split("\n");
	let width = Math.ceil(measure(lines, fontSize) * 1.08) + 6;
	// Extra room so that letters with tails (g, y) are not cut off
	let height = Math.ceil(lines.length * fontSize * 1.4 + fontSize * 0.4);
	return {
		pageIndex: old.pageIndex,
		fontSize,
		rotation: 0,
		rects: [[left, top - height, left + width, top]],
	};
}

// Points along a straight line, close together so that it stays straight
function segment(x1, y1, x2, y2) {
	let n = Math.max(1, Math.ceil(Math.hypot(x2 - x1, y2 - y1) / 4));
	let pts = [];
	for (let i = 0; i <= n; i++) {
		pts.push([x1 + (x2 - x1) * i / n, y1 + (y2 - y1) * i / n]);
	}
	return pts;
}

function polyline(corners) {
	let pts = [corners[0]];
	for (let i = 1; i < corners.length; i++) {
		pts.push(...segment(...corners[i - 1], ...corners[i]).slice(1));
	}
	return pts;
}

function ellipsePoints(cx, cy, rx, ry, from = 0, to = 360) {
	let n = Math.max(6, Math.ceil(Math.abs(to - from) / 7.5));
	let pts = [];
	for (let i = 0; i <= n; i++) {
		let t = (from + (to - from) * i / n) * Math.PI / 180;
		pts.push([cx + rx * Math.cos(t), cy + ry * Math.sin(t)]);
	}
	return pts;
}

function curvePoints(x1, y1, cx, cy, x2, y2) {
	let pts = [];
	for (let i = 0; i <= 24; i++) {
		let t = i / 24, u = 1 - t;
		pts.push([u * u * x1 + 2 * u * t * cx + t * t * x2, u * u * y1 + 2 * u * t * cy + t * t * y2]);
	}
	return pts;
}

// Arrow head at (x, y), for a line that comes from (fx, fy)
function headAt(x, y, fx, fy, size) {
	let angle = Math.atan2(y - fy, x - fx);
	let wing = d => [x - size * Math.cos(angle + d), y - size * Math.sin(angle + d)];
	return polyline([wing(0.5), [x, y], wing(-0.5)]);
}

const NUMBERS = {
	line: 4, arrow: 4, arrow2: 4, curve: 6, curvearrow: 6, rect: 4, round: 4, diamond: 4,
	db: 4, cloud: 4, person: 4, check: 4, cross: 4, star: 4, ellipse: 4, text: 2,
};

// Returns { strokes: [points], outline: points to shade or null, center: [x, y] for the label }
function build(kind, a) {
	let [x, y, w, h] = a;
	let mid = [x + w / 2, y + h / 2];
	switch (kind) {
		case "line":
		case "arrow":
		case "arrow2": {
			let [x1, y1, x2, y2] = a;
			let size = Math.min(8, Math.hypot(x2 - x1, y2 - y1) / 2);
			let strokes = [segment(x1, y1, x2, y2)];
			if (kind != "line") strokes.push(headAt(x2, y2, x1, y1, size));
			if (kind == "arrow2") strokes.push(headAt(x1, y1, x2, y2, size));
			return { strokes, heads: kind == "line" ? 0 : strokes.length - 1, center: [(x1 + x2) / 2, (y1 + y2) / 2 - 7] };
		}
		case "curve":
		case "curvearrow": {
			let [x1, y1, cx, cy, x2, y2] = a;
			let strokes = [curvePoints(...a)];
			if (kind == "curvearrow") strokes.push(headAt(x2, y2, cx, cy, 8));
			return { strokes, heads: strokes.length - 1, center: [(x1 + 2 * cx + x2) / 4, (y1 + 2 * cy + y2) / 4 - 7] };
		}
		case "path":
		case "polygon": {
			let corners = [];
			for (let i = 0; i < a.length; i += 2) corners.push([a[i], a[i + 1]]);
			if (kind == "polygon") corners.push(corners[0]);
			let pts = polyline(corners);
			let xs = corners.map(p => p[0]), ys = corners.map(p => p[1]);
			return {
				strokes: [pts],
				outline: kind == "polygon" ? pts : null,
				center: [(Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...ys) + Math.max(...ys)) / 2],
			};
		}
		case "ellipse": {
			let pts = ellipsePoints(...a);
			return { strokes: [pts], outline: pts, center: [a[0], a[1]] };
		}
		case "rect": {
			let pts = polyline([[x, y], [x + w, y], [x + w, y + h], [x, y + h], [x, y]]);
			return { strokes: [pts], outline: pts, center: mid };
		}
		case "round": {
			let r = Math.min(7, w / 2, h / 2);
			let corners = [
				...ellipsePoints(x + w - r, y + r, r, r, -90, 0),
				...ellipsePoints(x + w - r, y + h - r, r, r, 0, 90),
				...ellipsePoints(x + r, y + h - r, r, r, 90, 180),
				...ellipsePoints(x + r, y + r, r, r, 180, 270),
			];
			let pts = polyline([...corners, corners[0]]);
			return { strokes: [pts], outline: pts, center: mid };
		}
		case "diamond": {
			let pts = polyline([[mid[0], y], [x + w, mid[1]], [mid[0], y + h], [x, mid[1]], [mid[0], y]]);
			return { strokes: [pts], outline: pts, center: mid };
		}
		case "db": {
			let ry = Math.min(h / 6, w / 5);
			let body = [
				...polyline([[x, y + ry], [x, y + h - ry]]),
				...ellipsePoints(mid[0], y + h - ry, w / 2, ry, 180, 0),
				...polyline([[x + w, y + h - ry], [x + w, y + ry]]),
			];
			let front = ellipsePoints(mid[0], y + ry, w / 2, ry, 0, 180);
			return {
				strokes: [body, ellipsePoints(mid[0], y + ry, w / 2, ry)],
				outline: [...body, ...front],
				center: [mid[0], mid[1] + ry],
			};
		}
		case "cloud": {
			// Bumps around an oval: [center x, center y, radius x, radius y, from, to]
			let bumps = [
				[0.22, 0.62, 0.20, 0.30, 90, 259], [0.38, 0.36, 0.20, 0.30, 190, 309],
				[0.63, 0.34, 0.19, 0.27, 229, 356], [0.80, 0.62, 0.19, 0.30, -84, 90],
			];
			let pts = [];
			for (let [cx, cy, rx, ry, from, to] of bumps) {
				pts.push(...ellipsePoints(x + cx * w, y + cy * h, rx * w, ry * h, from, to));
			}
			pts = polyline([...pts, pts[0]]);
			return { strokes: [pts], outline: pts, center: [mid[0], y + h * 0.6] };
		}
		case "person": {
			let r = Math.min(w / 2, h / 5);
			let neck = y + 2 * r, hip = y + h * 0.68;
			return {
				strokes: [
					ellipsePoints(mid[0], y + r, r, r),
					segment(mid[0], neck, mid[0], hip),
					polyline([[x, y + h * 0.52], [mid[0], neck + h * 0.06], [x + w, y + h * 0.52]]),
					polyline([[x + w * 0.1, y + h], [mid[0], hip], [x + w * 0.9, y + h]]),
				],
				center: [mid[0], y + h + 8],
			};
		}
		case "check":
			return { strokes: [polyline([[x, y + h * 0.55], [x + w * 0.38, y + h], [x + w, y]])], center: mid };
		case "cross":
			return { strokes: [segment(x, y, x + w, y + h), segment(x + w, y, x, y + h)], center: mid };
		case "star": {
			let corners = [];
			for (let i = 0; i <= 10; i++) {
				let t = (i * 36 - 90) * Math.PI / 180, k = i % 2 ? 0.4 : 1;
				corners.push([mid[0] + k * w / 2 * Math.cos(t), mid[1] + k * h / 2 * Math.sin(t)]);
			}
			let pts = polyline(corners);
			return { strokes: [pts], outline: pts, center: mid };
		}
		case "text":
			return { strokes: [], center: null };
	}
	throw new Error("Unknown shape " + kind);
}

function dashed(pts) {
	let out = [], cur = [pts[0]], left = 5, on = true;
	for (let i = 1; i < pts.length; i++) {
		let [ax, ay] = pts[i - 1], [bx, by] = pts[i];
		let len = Math.hypot(bx - ax, by - ay), done = 0;
		while (len - done > left) {
			done += left;
			let p = [ax + (bx - ax) * done / len, ay + (by - ay) * done / len];
			if (on) { cur.push(p); out.push(cur); }
			cur = [p];
			on = !on;
			left = on ? 5 : 3.5;
		}
		left -= len - done;
		if (on) cur.push([bx, by]);
	}
	if (on && cur.length > 1) out.push(cur);
	return out;
}

// Slanted shading lines inside a closed outline
function shade(outline) {
	let out = [];
	let sums = outline.map(([x, y]) => x + y);
	for (let k = Math.min(...sums) + 3; k < Math.max(...sums); k += 6) {
		let hits = [];
		for (let i = 0; i < outline.length; i++) {
			let [ax, ay] = outline[i], [bx, by] = outline[(i + 1) % outline.length];
			let da = ax + ay - k, db = bx + by - k;
			if ((da < 0) != (db < 0)) {
				let t = da / (da - db);
				hits.push([ax + (bx - ax) * t, ay + (by - ay) * t]);
			}
		}
		hits.sort((p, q) => p[0] - q[0]);
		for (let i = 0; i + 1 < hits.length; i += 2) out.push([hits[i], hits[i + 1]]);
	}
	return out;
}

// Mix a color with white: 0 = the color itself, 1 = white
function tint(color, amount) {
	let parts = [1, 3, 5].map(i => parseInt(color.substr(i, 2), 16));
	return "#" + parts.map(v => Math.round(v + (255 - v) * amount).toString(16).padStart(2, "0")).join("");
}

const FILL_PEN = 3;

// Horizontal strokes, close enough together to look like a solid area
function solid(outline) {
	let ys = outline.map(p => p[1]);
	let min = Math.min(...ys) + FILL_PEN / 2, max = Math.max(...ys) - FILL_PEN / 2;
	if (max <= min) return [];
	let n = Math.ceil((max - min) / 2);
	let rows = [];
	for (let i = 0; i <= n; i++) {
		let y = min + (max - min) * i / n;
		// Stay inside the outline for the whole thickness of the stroke
		let spans = [[-Infinity, Infinity]];
		for (let level of [y - 1.2, y, y + 1.2]) {
			let xs = [];
			for (let j = 0; j < outline.length; j++) {
				let [ax, ay] = outline[j], [bx, by] = outline[(j + 1) % outline.length];
				if ((ay < level) != (by < level)) xs.push(ax + (bx - ax) * (level - ay) / (by - ay));
			}
			xs.sort((a, b) => a - b);
			let next = [];
			for (let [from, to] of spans) {
				for (let j = 0; j + 1 < xs.length; j += 2) {
					let lo = Math.max(from, xs[j]), hi = Math.min(to, xs[j + 1]);
					if (hi > lo) next.push([lo, hi]);
				}
			}
			spans = next;
		}
		for (let [from, to] of spans) {
			if (to - from > 2.2) rows.push([[from + 1, y], [to - 1, y]]);
		}
	}
	return rows;
}

function parseShape(shape) {
	let kind = shape[0], rest = shape.slice(1), opt = {}, label = "";
	if (rest.length && typeof rest.at(-1) == "object" && rest.at(-1)) opt = rest.pop();
	if (typeof rest.at(-1) == "string") label = rest.pop();
	let free = kind == "path" || kind == "polygon";
	if (!free && !NUMBERS[kind]) throw new Error("Unknown shape " + kind);
	if (!rest.every(Number.isFinite) || (free ? rest.length < 4 || rest.length % 2 : rest.length != NUMBERS[kind])) {
		throw new Error("Bad numbers in shape " + kind);
	}
	return { kind, nums: rest, label, opt };
}

// JSON -> list of { type, color, position, comment }
function drawing(note, old, text) {
	let spec = JSON.parse(text);
	let left = old.rects[0][0];
	let top = old.rects[0][3];
	let round = n => Math.round(n * 100) / 100;
	let color = c => (/^#[0-9a-f]{6}$/i.test(c || "") ? c.toLowerCase() : null);
	let base = color(spec.c) || note.annotationColor;
	// Layers from back to front, so that fills never cover lines
	let layers = [new Map(), new Map(), new Map()];
	let labels = [];
	let draw = (c, w, strokes, pens = layers[2]) => {
		let key = c + "|" + w;
		if (!pens.has(key)) pens.set(key, { c, w, paths: [] });
		for (let pts of strokes) {
			pens.get(key).paths.push(pts.flatMap(([x, y]) => [round(left + x), round(top - y)]));
		}
	};
	for (let shape of spec.s) {
		let { kind, nums, label, opt } = parseShape(shape);
		let c = color(opt.c) || base;
		let w = Math.min(20, Math.max(0.3, Number(opt.w || spec.w) || 1.5));
		let built = build(kind, nums);
		if (built.outline) {
			if (opt.shadow) {
				draw("#cfcfcf", FILL_PEN, solid(built.outline.map(([x, y]) => [x + 3, y + 3])), layers[0]);
			}
			let fill = opt.fill === true ? "solid" : opt.fill;
			// A shadow needs something in front of it
			if (!fill && opt.shadow) fill = "solid";
			let soft = color(opt.fc);
			if (fill == "hatch") {
				draw(soft || c, 0.4, shade(built.outline));
			}
			else if (fill == "solid") {
				draw(soft || tint(c, 0.8), FILL_PEN, solid(built.outline), layers[1]);
			}
			else if (fill == "gradient") {
				let rows = solid(built.outline);
				let strong = soft || tint(c, 0.35);
				let steps = 6;
				let top = rows[0]?.[0][1], range = (rows.at(-1)?.[0][1] - top) || 1;
				for (let row of rows) {
					let step = Math.min(steps - 1, Math.floor((row[0][1] - top) / range * steps));
					draw(tint(strong, 0.85 * (1 - step / (steps - 1))), FILL_PEN, [row], layers[1]);
				}
			}
		}
		let strokes = built.strokes;
		if (opt.dash) {
			let solid = built.heads ? strokes.slice(-built.heads) : [];
			let lines = built.heads ? strokes.slice(0, -built.heads) : strokes;
			strokes = [...lines.flatMap(dashed), ...solid];
		}
		if (strokes.length) draw(c, w, strokes);
		if (label) {
			let size = Math.min(48, Math.max(5, Number(opt.size || spec.size) || 9));
			let lines = label.split("\n");
			let width = Math.ceil(measure(lines, size) * 1.08) + 6;
			let height = Math.ceil(lines.length * size * 1.4 + size * 0.4);
			let x = built.center ? built.center[0] - width / 2 + 2 : nums[0];
			let y = built.center ? built.center[1] - lines.length * size * 0.65 - size * 0.12 : nums[1];
			labels.push({
				type: "text",
				color: color(opt.tc) || c,
				comment: label,
				position: {
					pageIndex: old.pageIndex,
					fontSize: size,
					rotation: 0,
					rects: [[round(left + x), round(top - y - height), round(left + x + width), round(top - y)]],
				},
			});
		}
	}
	let inks = layers.flatMap(pens => [...pens.values()]).filter(p => p.paths.length).map(p => ({
		type: "ink", color: p.c, position: { pageIndex: old.pageIndex, width: p.w, paths: p.paths },
	}));
	if (!inks.length && !labels.length) throw new Error("Empty drawing");
	return [...inks, ...labels];
}

async function convert(id) {
	if (busy.has(id)) return;
	busy.add(id);
	try {
		let note = await Zotero.Items.getAsync(id);
		if (!note || note.deleted || !note.isAnnotation()) return;
		if (note.annotationType != "note") return;
		if (note.hasTag(UPDATE_TAG)) {
			// Only from the user's own library, not from a shared group
			if (note.libraryID != Zotero.Libraries.userLibraryID) return;
			await Zotero.Promise.delay(300);
			await note.eraseTx();
			// Not awaited: the update stops this version of the plugin
			Updater.run();
			return;
		}
		let isText = note.hasTag(TEXT_TAG);
		if (!isText && !note.hasTag(DRAW_TAG)) return;
		let text = (note.annotationComment || "").trim();
		if (!text) return;

		// Let an open PDF tab finish showing the sticky note first
		await Zotero.Promise.delay(300);
		if (!await Zotero.Items.getAsync(id)) return;

		let old = JSON.parse(note.annotationPosition);
		let parts = isText
			? [{ type: "text", color: note.annotationColor, comment: text, position: textPosition(note, old, text) }]
			: drawing(note, old, text);
		if (parts.length > 60) throw new Error("Too many parts in one drawing");

		// Count up in the sort index, so that the parts keep their order
		let [page, offset, rest] = note.annotationSortIndex.split("|");
		let items = parts.map((part, i) => {
			let position = JSON.stringify(part.position);
			if (position.length > 60000) throw new Error("Drawing is too big");
			let item = new Zotero.Item("annotation");
			item.libraryID = note.libraryID;
			item.parentID = note.parentID;
			item.annotationType = part.type;
			if (part.comment) item.annotationComment = part.comment;
			item.annotationColor = part.color;
			item.annotationPageLabel = note.annotationPageLabel;
			item.annotationSortIndex = rest
				? [page, String(Math.min(999999, Number(offset) + i)).padStart(6, "0"), rest].join("|")
				: note.annotationSortIndex;
			item.annotationPosition = position;
			return item;
		});
		// All or nothing: if anything fails, the sticky note stays
		await Zotero.DB.executeTransaction(async () => {
			for (let item of items) await item.save({ skipSelect: true });
		});
		// Not in the same transaction: Zotero's reader would hear about the new
		// annotations first, find the note already gone from its list, and then
		// never remove the note's icon from the screen.
		await note.eraseTx();
	}
	catch (e) {
		Zotero.logError(e);
	}
	finally {
		busy.delete(id);
	}
}

function startup({ id, rootURI }) {
	Services.scriptloader.loadSubScript(rootURI + "words.js");
	Services.scriptloader.loadSubScript(rootURI + "panel.js");
	Services.scriptloader.loadSubScript(rootURI + "youglish.js");
	Services.scriptloader.loadSubScript(rootURI + "claude.js");
	Services.scriptloader.loadSubScript(rootURI + "google.js");
	Services.scriptloader.loadSubScript(rootURI + "lookup.js");
	Services.scriptloader.loadSubScript(rootURI + "update.js");
	// Zotero removes these again when the plugin is turned off
	Updater.id = id;
	YouGlish.page = rootURI + "youglish.html";
	ClaudeChat.register(id);
	Lookup.register(id);
	Lookup.start();
	observerID = Zotero.Notifier.registerObserver({
		notify(event, type, ids) {
			if (type != "item") return;
			if (event == "add" || event == "modify") {
				for (let id of ids) convert(id);
			}
			MyWords.reset();
		},
	}, ["item"], "text-box-helper");
	for (let win of Zotero.getMainWindows()) onMainWindowLoad({ window: win });
	MyWords.start();
}

function shutdown() {
	if (observerID) Zotero.Notifier.unregisterObserver(observerID);
	observerID = null;
	MyWords.stop();
	ClaudeChat.stop();
	Lookup.stop();
	for (let win of [...MyWords.menus.keys()]) onMainWindowUnload({ window: win });
}

function onMainWindowLoad({ window }) {
	MyWords.addMenu(window);
	ClaudeChat.addMenu(window);
	Updater.addMenu(window);
}

function onMainWindowUnload({ window }) {
	MyWords.removeMenu(window);
	ClaudeChat.removeMenu(window);
	Updater.removeMenu(window);
}

function install() {}
function uninstall() {}
