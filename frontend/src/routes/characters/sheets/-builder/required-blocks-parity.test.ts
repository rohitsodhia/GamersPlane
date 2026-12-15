import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { expect, it } from "vitest";
import { requiredBlock } from "./descriptors";
import { REQUIRED_NAMES } from "./required";

type Node = { id?: string; content?: Node[]; name?: string };

const withoutIds = (node: Node): Node => {
	const { id: _id, content, ...rest } = node;
	return content ? { ...rest, content: content.map(withoutIds) } : rest;
};

const holdsName = (node: Node, name: string): boolean =>
	node.name === name || (node.content ?? []).some((child) => holdsName(child, name));

it("inserts the same required blocks a new sheet starts with", () => {
	const layout = JSON.parse(
		readFileSync(
			resolve(
				process.cwd(),
				"..",
				"api",
				"src",
				"app",
				"character_sheets",
				"default_layout.json",
			),
			"utf8",
		),
	) as { elements: Node[] };
	for (const key of REQUIRED_NAMES) {
		const match = layout.elements.find((element) => holdsName(element, key));
		expect(match, `no top-level element holds "${key}"`).toBeDefined();
		expect(withoutIds(requiredBlock(key) as Node)).toEqual(withoutIds(match as Node));
	}
});
