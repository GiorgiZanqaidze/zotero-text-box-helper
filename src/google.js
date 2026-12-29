/* Google: the meaning of a word, explained by Google's AI Mode.
 *
 * Right-click a word, selected text or a highlight and choose the item from the menu.
 * It opens a Google page in a small panel inside Zotero. Nothing is sent before that.
 */
var GoogleMeaning = {
	// AI Mode (udm=50) fits a narrow panel. The normal results page does not.
	URL: "https://www.google.com/search?udm=50&hl=en&q=",
	panel: new WebPanel({
		title: "Google",
		pref: "textBoxHelper.googlePanel",
		color: "#1a7f4b",
		width: 480,
		height: 600,
		minWidth: 320,
		minHeight: 320,
	}),

	register(pluginID) {
		ClaudeChat.onMenu(pluginID, (reader, text, sentence, append) => {
			let short = text.length > 30 ? text.slice(0, 29) + "…" : text;
			append({
				label: `Explain “${short}” with Google`,
				onCommand: () => this.open(reader, this.question(text, sentence)),
			});
		});
	},

	question(text, sentence) {
		let context = sentence && sentence != text && sentence.includes(text);
		return `What does “${text}” mean${context ? " here" : ""}? Use simple English and give synonyms.`
			+ (context ? ` The sentence: “${sentence}”` : "");
	},

	open(reader, question) {
		let url = this.URL + encodeURIComponent(question);
		try {
			this.panel.show(reader._window || Zotero.getMainWindow(), Services.io.newURI(url), url);
		}
		catch (e) {
			Zotero.logError(e);
			Zotero.launchURL(url);
		}
	},
};
