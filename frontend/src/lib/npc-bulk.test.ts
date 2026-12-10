import { describe, expect, it } from "vitest";
import { accessState, bulkPayload, nextSelection, tagCounts } from "./npc-bulk";

const npc = (tags: string[], access: number[] | null = []) => ({
	tags,
	access_user_ids: access,
});

const idOf = (key: string) => Number(key.split("|").pop());
const noEdits = { removedTags: new Set<string>(), addedTags: [], access: new Map() };

describe("tagCounts", () => {
	it("counts NPCs per tag, sorted", () => {
		expect(tagCounts([npc(["b", "a"]), npc(["b"]), npc([])])).toEqual([
			{ tag: "a", count: 1 },
			{ tag: "b", count: 2 },
		]);
	});
});

describe("accessState", () => {
	it("reports all, some, or none", () => {
		const npcs = [npc([], [1, 2]), npc([], [1])];
		expect(accessState(npcs, 1)).toBe("all");
		expect(accessState(npcs, 2)).toBe("some");
		expect(accessState(npcs, 3)).toBe("none");
	});

	it("treats hidden access lists as none", () => {
		expect(accessState([npc([], null)], 1)).toBe("none");
	});
});

describe("nextSelection", () => {
	it("adds the NPC of an added key", () => {
		const result = nextSelection(new Set([1]), ["a|1"], ["a|1", "a|2"], idOf);
		expect([...result].sort()).toEqual([1, 2]);
	});

	it("toggles off an NPC clicked on another of its rows", () => {
		const result = nextSelection(new Set([1]), ["a|1"], ["a|1", "b|1"], idOf);
		expect([...result]).toEqual([]);
	});

	it("keeps an NPC when a replacing click lands on its other row", () => {
		const result = nextSelection(new Set([1]), ["a|1"], ["b|1"], idOf);
		expect([...result]).toEqual([1]);
	});

	it("replaces the selection on a plain click", () => {
		const result = nextSelection(new Set([1, 2]), ["a|1", "a|2"], ["a|3"], idOf);
		expect([...result]).toEqual([3]);
	});

	it("removes the NPC of a removed key", () => {
		const result = nextSelection(new Set([1, 2]), ["a|1", "a|2"], ["a|2"], idOf);
		expect([...result]).toEqual([2]);
	});
});

describe("bulkPayload", () => {
	const npcs = [npc(["x"], [1]), npc(["x", "y"], [])];

	it("is null when nothing changes", () => {
		expect(bulkPayload([1, 2], npcs, noEdits)).toBeNull();
	});

	it("sends removed tags that are present and added tags missing on some", () => {
		const payload = bulkPayload([1, 2], npcs, {
			...noEdits,
			removedTags: new Set(["y", "gone"]),
			addedTags: ["x", "z"],
		});
		expect(payload).toEqual({ npc_ids: [1, 2], add_tags: ["z"], remove_tags: ["y"] });
	});

	it("lets an added tag win over its staged removal", () => {
		const payload = bulkPayload([1, 2], npcs, {
			...noEdits,
			removedTags: new Set(["y"]),
			addedTags: ["y"],
		});
		expect(payload).toEqual({ npc_ids: [1, 2], add_tags: ["y"] });
	});

	it("sends only access changes that differ from the initial state", () => {
		const payload = bulkPayload([1, 2], npcs, {
			...noEdits,
			access: new Map([
				[1, true],
				[2, false],
				[3, true],
				[4, false],
			]),
		});
		expect(payload).toEqual({ npc_ids: [1, 2], grant_user_ids: [1, 3] });
	});

	it("omits a grant for a member who already has access to every NPC", () => {
		const payload = bulkPayload([1, 2], [npc([], [1]), npc([], [1, 2])], {
			...noEdits,
			access: new Map([
				[1, true],
				[2, true],
			]),
		});
		expect(payload).toEqual({ npc_ids: [1, 2], grant_user_ids: [2] });
		expect(
			bulkPayload([1, 2], [npc([], [1]), npc([], [1])], {
				...noEdits,
				access: new Map([[1, true]]),
			}),
		).toBeNull();
	});

	it("revokes from a partly granted member", () => {
		const payload = bulkPayload([1, 2], npcs, {
			...noEdits,
			access: new Map([[1, false]]),
		});
		expect(payload).toEqual({ npc_ids: [1, 2], revoke_user_ids: [1] });
	});
});
