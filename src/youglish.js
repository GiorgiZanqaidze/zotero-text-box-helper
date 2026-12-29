/* YouGlish: hear how real people say a word, in YouTube videos.
 *
 * lookup.js shows it in the panel. The page is youglish.html, with the YouGlish widget.
 */
var YouGlish = {
	id: "youglish",
	title: "YouGlish",
	key: "y",
	color: "#2f5bea",
	// The video must not play on in a hidden tab
	stops: true,
	HOME: "https://youglish.com/",
	MAX_WORDS: 6,

	label(word) {
		return `Hear “${word}” on YouGlish`;
	},

	url(word) {
		return `https://youglish.com/pronounce/${encodeURIComponent(word)}/english`;
	},

	open({ word }) {
		this.allowSound();
		// Our own page takes the word after the #
		return { uri: this.page + "#" + encodeURIComponent(word), outside: this.url(word) };
	},

	// The user asked for the video, so it may start with sound. This is only for our
	// own page, and only until Zotero closes.
	allowSound() {
		let principal = Services.scriptSecurityManager.createContentPrincipal(Services.io.newURI(this.page), {});
		Services.perms.addFromPrincipal(principal, "autoplay-media",
			Services.perms.ALLOW_ACTION, Services.perms.EXPIRE_SESSION);
	},

	// Selected text -> what to search for, or "" when it is too long
	accept(text) {
		let word = (text || "")
			.normalize("NFKC")
			.replace(/\s+/g, " ")
			.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, "");
		return word.length <= 80 && word.split(" ").length <= this.MAX_WORDS ? word : "";
	},
};
