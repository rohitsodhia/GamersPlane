import { describe, expect, it } from "vitest";
import {
	allTags,
	filterNpcs,
	groupNpcs,
	hasAnyTag,
	isRestricted,
	recentNpcs,
	tagCounts,
} from "./npc-groups";

const npc = (name: string, tags: string[] = []) => ({ name, tags });

const guard = npc("Guard", ["Town", "Law"]);
const baker = npc("Baker", ["Town"]);
const hermit = npc("Hermit");
const all = [guard, baker, hermit];

describe("hasAnyTag / allTags", () => {
	it("detects whether any NPC is tagged", () => {
		expect(hasAnyTag([hermit])).toBe(false);
		expect(hasAnyTag(all)).toBe(true);
	});

	it("lists each tag once, alphabetically", () => {
		expect(allTags(all)).toEqual(["Law", "Town"]);
	});

	it("keeps tags that differ only in case apart", () => {
		expect(allTags([npc("A", ["town"]), npc("B", ["Town"])])).toEqual(["town", "Town"]);
	});
});

describe("filterNpcs", () => {
	it("matches names case-insensitively", () => {
		expect(filterNpcs(all, "  gUA", null)).toEqual([guard]);
	});

	it("narrows by tag and combines it with the query", () => {
		expect(filterNpcs(all, "", "Town")).toEqual([guard, baker]);
		expect(filterNpcs(all, "bak", "Town")).toEqual([baker]);
		expect(filterNpcs(all, "bak", "Law")).toEqual([]);
	});

	it("returns everything for an empty query and no tag", () => {
		expect(filterNpcs(all, "", null)).toEqual(all);
	});
});

describe("groupNpcs", () => {
	it("is a single unlabelled group when not grouped", () => {
		expect(groupNpcs([hermit], { grouped: false })).toEqual([
			{ key: "all", label: null, npcs: [hermit] },
		]);
	});

	it("is empty when there are no NPCs", () => {
		expect(groupNpcs([], { grouped: true })).toEqual([]);
		expect(groupNpcs([], { grouped: false })).toEqual([]);
	});

	it("groups by tag with a multi-tag NPC in each and Untagged last", () => {
		const groups = groupNpcs(all, { grouped: true });
		expect(groups.map((group) => [group.label, group.npcs])).toEqual([
			["Law", [guard]],
			["Town", [guard, baker]],
			["Untagged", [hermit]],
		]);
	});

	it("leaves out an Untagged group when every NPC has a tag", () => {
		const groups = groupNpcs([guard, baker], { grouped: true });
		expect(groups.map((group) => group.label)).toEqual(["Law", "Town"]);
	});

	it("keeps a filtered, all-untagged result under an Untagged heading when grouped", () => {
		const groups = groupNpcs([hermit], { grouped: true });
		expect(groups.map((group) => group.label)).toEqual(["Untagged"]);
	});

	it("shows only the chosen tag's group", () => {
		const groups = groupNpcs([guard, baker], { grouped: true, onlyTag: "Town" });
		expect(groups).toEqual([{ key: "tag:Town", label: "Town", npcs: [guard, baker] }]);
	});
});

describe("recentNpcs", () => {
	const used = (name: string, lastUsed: string | null) => ({
		...npc(name),
		last_used_at: lastUsed,
	});

	it("skips never-used NPCs and keeps the given order", () => {
		const list = [used("A", "2026-01-03"), used("B", null), used("C", "2026-01-01")];
		expect(recentNpcs(list, 6).map((entry) => entry.name)).toEqual(["A", "C"]);
	});

	it("caps the result at the limit", () => {
		const list = [used("A", "x"), used("B", "x"), used("C", "x")];
		expect(recentNpcs(list, 2).map((entry) => entry.name)).toEqual(["A", "B"]);
	});
});

describe("tagCounts", () => {
	it("counts each tag, with a multi-tag NPC in each, and the untagged", () => {
		expect(tagCounts(all)).toEqual({
			tags: [
				{ name: "Law", count: 1 },
				{ name: "Town", count: 2 },
			],
			untagged: 1,
		});
	});

	it("reports no untagged when every NPC is tagged", () => {
		expect(tagCounts([guard, baker]).untagged).toBe(0);
	});

	it("reports nothing when no NPC has a tag", () => {
		expect(tagCounts([hermit, npc("Smith")])).toEqual({ tags: [], untagged: 0 });
	});
});

describe("isRestricted", () => {
	it("is never restricted for viewers who don't see access", () => {
		expect(isRestricted(null, [2, 3])).toBe(false);
	});

	it("is restricted when any other member lacks access", () => {
		expect(isRestricted([2], [2, 3])).toBe(true);
	});

	it("is open when every other member has access, or there are none", () => {
		expect(isRestricted([2, 3, 9], [2, 3])).toBe(false);
		expect(isRestricted([], [])).toBe(false);
	});
});
