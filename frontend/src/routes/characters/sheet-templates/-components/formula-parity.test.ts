import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { expect, it } from "vitest";
import { OP_ARITY } from "./formula";

it("gives each formula op the arity the API checks at publish", () => {
	const source = readFileSync(
		resolve(
			process.cwd(),
			"..",
			"api",
			"src",
			"app",
			"sheet_templates",
			"layout_refs.py",
		),
		"utf8",
	);
	const table = /^_OP_ARITY\b[^\n]*= \{\n(.*?)^\}/ms.exec(source)?.[1] ?? "";

	const api: Record<string, { min: number; max: number }> = {};
	const toMax = (max: string) =>
		max === "None" ? Number.POSITIVE_INFINITY : Number(max);
	// `**dict.fromkeys([ops], (low, high))` groups, then `"op": (low, high)` entries.
	for (const [, ops, min, max] of table.matchAll(
		/dict\.fromkeys\(\s*\[([^\]]*)\],\s*\((\d+), (\d+|None)\)/g,
	)) {
		for (const [, op] of ops.matchAll(/"([^"]+)"/g)) {
			api[op] = { min: Number(min), max: toMax(max) };
		}
	}
	for (const [, op, min, max] of table.matchAll(/"([^"]+)": \((\d+), (\d+|None)\)/g)) {
		api[op] = { min: Number(min), max: toMax(max) };
	}

	expect(api).toEqual(OP_ARITY);
});
