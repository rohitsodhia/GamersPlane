import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { expect, it } from "vitest";
import { ELEMENT_TYPES } from "./descriptors";

it("describes exactly the element types the API accepts", () => {
	const source = readFileSync(
		resolve(
			process.cwd(),
			"..",
			"api",
			"src",
			"app",
			"character_sheets",
			"layout_validation.py",
		),
		"utf8",
	);
	const block = /KNOWN_ELEMENT_TYPES\s*=\s*frozenset\(\s*\{([^}]*)\}/.exec(source);
	expect(block, "KNOWN_ELEMENT_TYPES not found in layout_validation.py").not.toBeNull();
	const apiTypes = [...(block?.[1] ?? "").matchAll(/"([^"]+)"/g)].map((m) => m[1]);
	expect(apiTypes.length).toBeGreaterThan(0);
	expect([...ELEMENT_TYPES].sort()).toEqual(apiTypes.sort());
});
