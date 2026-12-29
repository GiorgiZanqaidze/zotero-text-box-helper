/* Google: the meaning of a word, explained by Google's AI Mode.
 *
 * lookup.js shows it in the panel.
 */
var GoogleMeaning = {
	id: "google",
	title: "Google",
	key: "g",
	color: "#1a7f4b",
	// AI Mode (udm=50) fits a narrow panel. The normal results page does not.
	HOME: "https://www.google.com/search?udm=50&hl=en",

	label(text) {
		return `Explain “${text}” with Google`;
	},

	question(text, sentence) {
		return `What does “${text}” mean${sentence ? " here" : ""}? Use simple English and give synonyms.`
			+ (sentence ? ` The sentence: “${sentence}”` : "");
	},

	open({ text, sentence }) {
		let url = this.HOME + "&q=" + encodeURIComponent(this.question(text, sentence));
		return { uri: url, outside: url };
	},
};
