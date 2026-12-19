// Full-page screenshots of every page in pages.mjs across viewports and color schemes.
// Usage (dev server on :3000): npm run screenshots -- [name-filter] [--viewport mobile|tablet|desktop] [--scheme light|dark]
// Writes {page}-{viewport}-{scheme}.png and report.json to out/, and reports horizontal
// overflow and console errors per shot. A page may give `steps(page)` to interact
// (open a panel, click a control) after it loads and before the shot. Logged-in pages sign in as the seeded Keleth
// user and cache the session in .auth.json. out/ and .auth.json are gitignored.
import { existsSync } from "node:fs";
import { mkdir, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { chromium } from "playwright";
import { pages } from "./pages.mjs";

const BASE_URL = "http://gamersplane.local:3000";
const LOGIN = { identifier: "Keleth", password: "test1234" };

const VIEWPORTS = {
	mobile: { width: 360, height: 800 },
	tablet: { width: 768, height: 1024 },
	desktop: { width: 1280, height: 800 },
};
const SCHEMES = ["light", "dark"];

const here = dirname(fileURLToPath(import.meta.url));
const outDir = join(here, "out");
const authFile = join(here, ".auth.json");

const { values, positionals } = parseArgs({
	allowPositionals: true,
	options: {
		viewport: { type: "string" },
		scheme: { type: "string" },
	},
});

function fail(message) {
	console.error(`\n${message}`);
	process.exit(1);
}

const viewports = Object.entries(VIEWPORTS).filter(
	([name]) => !values.viewport || name === values.viewport,
);
const schemes = SCHEMES.filter((s) => !values.scheme || s === values.scheme);
if (!viewports.length) fail(`Unknown viewport "${values.viewport}".`);
if (!schemes.length) fail(`Unknown scheme "${values.scheme}".`);

const entries = pages
	.flatMap((page) =>
		(page.auth === "both" ? ["out", "in"] : [page.auth]).map((auth) => ({
			...page,
			auth,
			name: page.auth === "both" ? `${page.name}-${auth}` : page.name,
		})),
	)
	.filter(
		(page) =>
			!positionals.length || positionals.some((p) => page.name.includes(p)),
	);
if (!entries.length) fail("No pages match the given names.");

try {
	await fetch(BASE_URL);
} catch {
	fail(`Cannot reach ${BASE_URL}. Start the dev server with "npm run dev".`);
}

const browser = await chromium.launch();

async function saveLoginState() {
	const context = await browser.newContext();
	const page = await context.newPage();
	await page.goto(`${BASE_URL}/login`, { waitUntil: "networkidle" });
	await page.fill("#identifier", LOGIN.identifier);
	await page.fill("#password", LOGIN.password);
	await page.click('button[type="submit"]');
	try {
		await page.waitForFunction(
			() => {
				try {
					return !!JSON.parse(localStorage.getItem("token") ?? "null")?.state
						?.token;
				} catch {
					return false;
				}
			},
			null,
			{ timeout: 15000 },
		);
	} catch {
		await browser.close();
		fail(
			`Login as ${LOGIN.identifier} failed: no token appeared in localStorage.`,
		);
	}
	await context.storageState({ path: authFile });
	await context.close();
}

if (entries.some((e) => e.auth === "in")) await saveLoginState();

await rm(outDir, { recursive: true, force: true });
await mkdir(outDir, { recursive: true });

function inspectOverflow() {
	const width = window.innerWidth;
	const overflowPx = document.documentElement.scrollWidth - width;
	const offenders = [];
	for (const el of document.querySelectorAll("body *")) {
		const right = el.getBoundingClientRect().right;
		if (right > width + 0.5) {
			offenders.push({
				tag: el.tagName.toLowerCase(),
				class: typeof el.className === "string" ? el.className : "",
				right: Math.round(right),
			});
			if (offenders.length >= 5) break;
		}
	}
	return { overflowPx, offenders };
}

const results = [];

for (const entry of entries) {
	for (const scheme of schemes) {
		const context = await browser.newContext({
			colorScheme: scheme,
			storageState:
				entry.auth === "in" && existsSync(authFile) ? authFile : undefined,
		});
		for (const [viewportName, size] of viewports) {
			const page = await context.newPage();
			await page.setViewportSize(size);
			const errors = [];
			page.on("console", (msg) => {
				if (msg.type() === "error") errors.push(msg.text());
			});
			page.on("pageerror", (err) => errors.push(String(err)));

			const file = `${entry.name}-${viewportName}-${scheme}.png`;
			await page.goto(`${BASE_URL}${entry.path}`, { waitUntil: "networkidle" });
			await page
				.waitForFunction(() => {
					const main = document.querySelector("main");
					return !!main && main.children.length > 0;
				})
				.catch(() => errors.push("main never rendered content"));
			await page.waitForTimeout(500);
			if (entry.steps) await entry.steps(page);

			const { overflowPx, offenders } = await page.evaluate(inspectOverflow);
			await page.screenshot({ path: join(outDir, file), fullPage: true });
			results.push({
				file,
				page: entry.name,
				viewport: viewportName,
				scheme,
				overflowPx: Math.max(overflowPx, 0),
				offenders: overflowPx > 0 ? offenders : [],
				errors,
			});
			await page.close();
		}
		await context.close();
	}
}

await browser.close();
await writeFile(join(outDir, "report.json"), JSON.stringify(results, null, 2));

const pad = Math.max(...results.map((r) => r.file.length));
console.log("\nScreenshots in screenshots/out/\n");
for (const r of results) {
	const status = r.overflowPx > 0 ? `OVERFLOW (+${r.overflowPx}px)` : "ok";
	console.log(`${r.file.padEnd(pad)}  ${status}`);
	for (const o of r.offenders) {
		console.log(`    <${o.tag}> .${o.class || "(no class)"} right=${o.right}`);
	}
}

const withErrors = results.filter((r) => r.errors.length);
if (withErrors.length) {
	console.log("\nConsole/page errors:");
	for (const r of withErrors) {
		console.log(`  ${r.file}`);
		for (const e of new Set(r.errors)) console.log(`    ${e.slice(0, 200)}`);
	}
}
