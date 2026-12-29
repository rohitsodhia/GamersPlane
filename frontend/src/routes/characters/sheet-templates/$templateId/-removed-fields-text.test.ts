import { describe, expect, it } from "vitest";
import { draftWarning, publishWarning } from "./-removed-fields-text";

const removed = (label: string) => ({ id: label, label, moved: false });
const moved = (label: string) => ({ id: label, label, moved: true });

describe("removed and moved field warnings", () => {
	it.each([
		[
			"one removed",
			[removed("a")],
			"This draft removes a field from the published version: a",
			"Publishing will remove this field: a. Characters moved to the new version will lose their values in it.",
		],
		[
			"several removed",
			[removed("a"), removed("b")],
			"This draft removes fields from the published version: a, b",
			"Publishing will remove these fields: a, b. Characters moved to the new version will lose their values in them.",
		],
		[
			"one moved",
			[moved("hp")],
			"This draft moves a published field: hp. Characters' saved values for it won't carry over.",
			"Publishing will move this field: hp. Characters' saved values for it won't carry over to the new version.",
		],
		[
			"several moved",
			[moved("hp"), moved("ac")],
			"This draft moves published fields: hp, ac. Characters' saved values for them won't carry over.",
			"Publishing will move these fields: hp, ac. Characters' saved values for them won't carry over to the new version.",
		],
		[
			"both",
			[removed("a"), moved("hp"), removed("b")],
			"This draft removes fields from the published version: a, b. It also moves a field: hp. Characters' saved values for it won't carry over.",
			"Publishing will remove these fields: a, b. Characters moved to the new version will lose their values in them. It will also move this field: hp. Characters' saved values for it won't carry over to the new version.",
		],
	])("words %s", (_what, fields, draft, publish) => {
		expect(draftWarning(fields)).toBe(draft);
		expect(publishWarning(fields)).toBe(publish);
	});
});
