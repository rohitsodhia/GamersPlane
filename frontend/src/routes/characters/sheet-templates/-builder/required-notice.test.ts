import { describe, expect, it } from "vitest";
import type { SheetSchema } from "../-components/types";
import { requiredNotice } from "./required-notice";

const layout = (...elements: unknown[]) =>
	({ schema_version: 1, elements }) as unknown as SheetSchema;
const NAME = { type: "input", name: "name" };
const NOTES = { type: "textarea", name: "notes" };

describe("requiredNotice with duplicated fields", () => {
	const notice = (...elements: unknown[]) => requiredNotice(layout(...elements));

	it.each([
		[
			"one extra",
			[NAME, NAME],
			"it has 2 Name fields, and only one is allowed. Delete the extra one first.",
		],
		[
			"both kinds",
			[NAME, NAME, NAME, NOTES, NOTES],
			"it has 3 Name fields and 2 Notes fields, and only one of each is allowed. Delete the extras first.",
		],
		[
			"a clash too",
			[NAME, NAME, { type: "select", name: "notes" }],
			'Dropdown "notes" uses the name the Notes field needs, and that field has to be of type Long text. Rename or delete it first. It also has 2 Name fields, and only one is allowed. Delete the extra one first.',
		],
	])("reports %s and offers to add nothing", (_case, elements, problem) => {
		expect(notice(...elements)).toEqual({
			message: `This template can't be published: ${problem}`,
			addable: [],
		});
	});
});
