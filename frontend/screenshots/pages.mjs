// auth: "out" (logged out), "in" (logged in), or "both" (one set of shots each)
export const pages = [
	{ name: "landing", path: "/", auth: "out" },
	{ name: "home", path: "/", auth: "in" },
	{ name: "login", path: "/login", auth: "out" },
	{ name: "forums", path: "/forums", auth: "in" },
	{ name: "dice", path: "/tools/dice", auth: "in" },
	{ name: "cards", path: "/tools/cards", auth: "in" },
	{ name: "faqs", path: "/faqs", auth: "out" },
	{ name: "systems", path: "/systems", auth: "out" },
	{ name: "pm-reply", path: "/pms/reply?pmId=1", auth: "in" },
	{ name: "profile", path: "/profile", auth: "in" },
	{ name: "gamers", path: "/gamers?inactive=true", auth: "in" },
];
