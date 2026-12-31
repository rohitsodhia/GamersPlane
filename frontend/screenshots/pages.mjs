// Add an entry here to cover a new page.
// auth: "out" (logged out), "in" (logged in), or "both" (one set of shots each)
// /forums/thread/5 is the seeded "Test All Elements" thread, with every prose element.
export const pages = [
	{ name: "landing", path: "/", auth: "out" },
	{ name: "home", path: "/", auth: "in" },
	{ name: "login", path: "/login", auth: "out" },
	{ name: "register", path: "/register", auth: "out" },
	{ name: "resend", path: "/register/resend", auth: "out" },
	{ name: "forgot-password", path: "/forgot-password", auth: "out" },
	{ name: "forums", path: "/forums", auth: "in" },
	{ name: "forum-threads", path: "/forums/4", auth: "in" },
	{ name: "forum-recent", path: "/forums/recent", auth: "in" },
	{ name: "forum-search", path: "/forums/search?q=governance", auth: "in" },
	{ name: "forum-subscriptions", path: "/forums/subscriptions", auth: "in" },
	{ name: "forum-thread", path: "/forums/thread/1", auth: "in" },
	{ name: "forum-thread-prose", path: "/forums/thread/5", auth: "in" },
	{
		// Quick Reply with one roll added.
		name: "forum-thread-quick-reply-roll",
		path: "/forums/thread/1",
		auth: "in",
		steps: async (page) => {
			// No seeded thread allows rolls, so the response is patched to.
			await page.route(/\/threads\/1$/, async (route) => {
				const response = await route.fetch();
				const thread = await response.json();
				thread.options.allow_rolls = true;
				await route.fulfill({ response, json: thread });
			});
			await page.reload({ waitUntil: "networkidle" });
			await page.getByRole("button", { name: "Add roll", exact: true }).click();
			await page.waitForTimeout(300);
		},
	},
	{ name: "new-thread", path: "/forums/new-thread/4", auth: "in" },
	{
		// A Star Wars FFG roll row with two dice in the pool and the die popover open.
		name: "new-thread-ffg-roll",
		path: "/forums/new-thread/4",
		auth: "in",
		steps: async (page) => {
			await page.getByText("Allow adding rolls to posts").click();
			await page.getByRole("button", { name: "Rolls and Decks" }).click();
			await page.getByRole("button", { name: /Add new roll/ }).click();
			await page.getByRole("option", { name: "Star Wars FFG" }).click();
			await page.getByRole("button", { name: "Add roll", exact: true }).click();
			await page.getByRole("button", { name: "Add a die" }).click();
			await page.getByRole("button", { name: "Ability", exact: true }).click();
			await page.getByRole("button", { name: "Boost", exact: true }).click();
			await page.waitForTimeout(300);
		},
	},
	{
		// A basic roll row with the dice syntax helper open.
		name: "new-thread-dice-help",
		path: "/forums/new-thread/4",
		auth: "in",
		steps: async (page) => {
			await page.getByText("Allow adding rolls to posts").click();
			await page.getByRole("button", { name: "Rolls and Decks" }).click();
			await page.getByRole("button", { name: "Add roll", exact: true }).click();
			await page.getByRole("button", { name: "Dice syntax help" }).click();
			await page.waitForTimeout(300);
		},
	},
	{ name: "edit-post", path: "/forums/edit-post/1", auth: "in" },
	{ name: "dice", path: "/tools/dice", auth: "in" },
	{
		// The One Ring roller after a hero roll and a favored, weary adversary roll.
		name: "dice-one-ring",
		path: "/tools/dice",
		auth: "in",
		steps: async (page) => {
			const roll = page.getByRole("button", { name: "Roll", exact: true });
			await page.locator('select[name="dice_system"]').selectOption("tor");
			await page.getByRole("textbox", { name: "Success dice" }).fill("6");
			await roll.click();
			await page.getByRole("button", { name: /Feat die/ }).click();
			await page.getByRole("option", { name: "Favored", exact: true }).click();
			await page.getByText("Adversary", { exact: true }).click();
			await page.getByText("Weary", { exact: true }).click();
			await roll.click();
			await page.waitForTimeout(600);
		},
	},
	{
		// Targeted basic rolls, then a rejected target so its error shows too.
		name: "dice-vs",
		path: "/tools/dice",
		auth: "in",
		steps: async (page) => {
			const roll = page.getByRole("button", { name: "Roll", exact: true });
			const dice = page.locator('textarea[name="basic_dice"]');
			await dice.fill("1d20+5 vs 15, 1d20 vs 2, 5d10>=7 vs 3");
			await roll.click();
			await page.waitForTimeout(600);
			await dice.fill("1d20 vs");
			await roll.click();
			await page.waitForTimeout(600);
		},
	},
	{
		// Sorted rolls with exploded and compounded chains, then a rejected sort so its error shows too.
		name: "dice-explode-sort",
		path: "/tools/dice",
		auth: "in",
		steps: async (page) => {
			const roll = page.getByRole("button", { name: "Roll", exact: true });
			const dice = page.locator('textarea[name="basic_dice"]');
			// Enough d6s that a chain all but certainly shows up.
			await dice.fill("30d6!>=5sd, 30d6!!>=5sd, 4d6!sdl1, 6d10s");
			await roll.click();
			await page.waitForTimeout(600);
			await dice.fill("d20advs");
			await roll.click();
			await page.waitForTimeout(600);
		},
	},
	{
		// The PbtA roller after a normal roll and an advanced move with advantage.
		name: "dice-pbta",
		path: "/tools/dice",
		auth: "in",
		steps: async (page) => {
			const roll = page.getByRole("button", { name: "Roll", exact: true });
			await page.locator('select[name="dice_system"]').selectOption("pbta");
			await roll.click();
			await page.getByRole("textbox", { name: "Modifier" }).fill("+2");
			await page.getByRole("button", { name: /Roll type/ }).click();
			await page.getByRole("option", { name: "Advantage", exact: true }).click();
			await page.getByText("Advanced move", { exact: true }).click();
			await roll.click();
			await page.waitForTimeout(600);
		},
	},
	{ name: "cards", path: "/tools/cards", auth: "in" },
	{ name: "faqs", path: "/faqs", auth: "out" },
	{ name: "systems", path: "/systems", auth: "out" },
	{ name: "pm-reply", path: "/pms/reply?pmId=1", auth: "in" },
	{ name: "profile", path: "/profile", auth: "in" },
	{ name: "characters", path: "/characters", auth: "in" },
	{ name: "sheet-templates", path: "/characters/sheet-templates", auth: "in" },
	{ name: "character-library", path: "/characters/library", auth: "in" },
	{ name: "template-library", path: "/characters/sheet-templates/library", auth: "in" },
	{ name: "template-test", path: "/characters/sheet-templates/2", auth: "in" },
	{ name: "template-dnd5", path: "/characters/sheet-templates/3", auth: "in" },
	// The Visual tab is the builder for the template's owner.
	{ name: "template-builder", path: "/characters/sheet-templates/2", auth: "in" },
	{ name: "games", path: "/games", auth: "in" },
	{
		name: "games-list-filters",
		path: "/games/list?status=open&freq_op=gte&freq=3%2Fw",
		auth: "in",
	},
	{ name: "game-new", path: "/games/new", auth: "in" },
	{
		// The dice rules editor with a preset's rules added. Nothing is saved.
		name: "game-new-dice-rules",
		path: "/games/new",
		auth: "in",
		steps: async (page) => {
			await page.getByText("Dice rules", { exact: true }).click();
			await page.getByRole("button", { name: "Add preset" }).click();
			await page.getByRole("menuitem", { name: "d6 pool" }).click();
			await page.getByText("Background", { exact: true }).click();
			await page.waitForTimeout(300);
		},
	},
	{ name: "game-details", path: "/games/1", auth: "in" },
	{ name: "game-npcs", path: "/games/1/npcs", auth: "in" },
	{ name: "gamers", path: "/gamers?inactive=true", auth: "in" },
	{ name: "acp", path: "/acp", auth: "in" },
	{ name: "acp-users", path: "/acp/users", auth: "in" },
	{ name: "acp-reports", path: "/acp/reports", auth: "in" },
	{ name: "acp-rbac", path: "/acp/rbac", auth: "in" },
	{ name: "acp-role", path: "/acp/role/1", auth: "in" },
	{ name: "acp-faqs", path: "/acp/faqs", auth: "in" },
	{ name: "acp-autocomplete", path: "/acp/autocomplete", auth: "in" },
	{ name: "acp-autocomplete-lists", path: "/acp/autocomplete/lists", auth: "in" },
	{ name: "acp-forums", path: "/acp/forums", auth: "in" },
	{ name: "acp-forum-details", path: "/acp/forums/1/details", auth: "in" },
	{ name: "acp-forum-permissions", path: "/acp/forums/1/permissions", auth: "in" },
	{ name: "acp-forum-roles", path: "/acp/forums/9553/roles", auth: "in" },
	{ name: "acp-forum-subforums", path: "/acp/forums/1/subforums", auth: "in" },
];
