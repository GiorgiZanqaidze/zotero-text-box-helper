/* Update this plugin when the user asks, without waiting for Zotero's daily check.
 *
 * From the Tools menu, or with a sticky note tagged "update-plugin" (for AI assistants).
 * It uses Zotero's own update system and installs only a newer version of this plugin,
 * from the address in manifest.json.
 */
var Updater = {
	busy: false,
	menus: new Map(),

	async run() {
		if (this.busy) return;
		this.busy = true;
		try {
			this.say("Looking for a new version…");
			let install = await this.find();
			if (install) {
				this.say(`Installing version ${install.version}…`);
				// Zotero stops this version and starts the new one, so nothing may come after this
				await install.install();
			}
			else {
				this.say("You already have the latest version.");
			}
		}
		catch (e) {
			Zotero.logError(e);
			this.say("The update did not work. Try Tools → Plugins → Check for Updates.");
		}
		finally {
			this.busy = false;
		}
	},

	// The newer version, or null
	async find() {
		let { AddonManager } = ChromeUtils.importESModule("resource://gre/modules/AddonManager.sys.mjs");
		let addon = await AddonManager.getAddonByID(this.id);
		return new Promise((resolve, reject) => {
			addon.findUpdates({
				onUpdateAvailable: (_, install) => resolve(install),
				onNoUpdateAvailable: () => {},
				// Comes last, and also after an error
				onUpdateFinished: (_, error) => {
					if (error) reject(new Error("Update check failed: " + error));
					else resolve(null);
				},
			}, AddonManager.UPDATE_WHEN_USER_REQUESTED);
		});
	},

	say(text) {
		this.message?.close();
		this.message = new Zotero.ProgressWindow({ closeOnClick: true });
		this.message.changeHeadline("Text Box Helper");
		this.message.addDescription(text);
		this.message.show();
		this.message.startCloseTimer(5000);
	},

	addMenu(win) {
		let popup = win.document.getElementById("menu_ToolsPopup");
		if (!popup || this.menus.has(win)) return;
		let item = win.document.createXULElement("menuitem");
		item.id = "tbh-update";
		item.setAttribute("label", "Update Text Box Helper");
		item.addEventListener("command", () => this.run());
		popup.appendChild(item);
		this.menus.set(win, item);
	},

	removeMenu(win) {
		this.menus.get(win)?.remove();
		this.menus.delete(win);
	},
};
