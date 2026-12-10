type BulkNpc = {
	tags: readonly string[];
	access_user_ids: readonly number[] | null;
};

export type AccessState = "all" | "some" | "none";

export type TagCount = { tag: string; count: number };

export type BulkEdits = {
	removedTags: ReadonlySet<string>;
	addedTags: readonly string[];
	// The wanted state of each member the user touched: true grants, false revokes.
	access: ReadonlyMap<number, boolean>;
};

export type BulkPayload = {
	npc_ids: number[];
	add_tags?: string[];
	remove_tags?: string[];
	grant_user_ids?: number[];
	revoke_user_ids?: number[];
};

export function tagCounts(npcs: readonly BulkNpc[]): TagCount[] {
	const counts = new Map<string, number>();
	for (const npc of npcs) {
		for (const tag of new Set(npc.tags)) {
			counts.set(tag, (counts.get(tag) ?? 0) + 1);
		}
	}
	return [...counts]
		.map(([tag, count]) => ({ tag, count }))
		.sort((a, b) => a.tag.localeCompare(b.tag));
}

export function accessState(npcs: readonly BulkNpc[], userId: number): AccessState {
	const having = npcs.filter((npc) => npc.access_user_ids?.includes(userId)).length;
	if (having === 0) return "none";
	return having === npcs.length ? "all" : "some";
}

// Maps a list's row keys back to NPC ids when its selection changes. An NPC with
// several rows holds one key (`prevKeys`), so a key that is added while nothing
// is removed and whose NPC is already selected is a toggle off of that NPC.
export function nextSelection(
	selected: ReadonlySet<number>,
	prevKeys: readonly string[],
	nextKeys: readonly string[],
	idOf: (key: string) => number,
): Set<number> {
	const prev = new Set(prevKeys);
	const next = new Set(nextKeys);
	const added = nextKeys.filter((key) => !prev.has(key));
	const removed = prevKeys.filter((key) => !next.has(key));
	const result = new Set(selected);
	if (removed.length === 0 && added.length === 1) {
		const id = idOf(added[0] as string);
		if (result.has(id)) {
			result.delete(id);
			return result;
		}
	}
	for (const key of removed) result.delete(idOf(key));
	for (const key of added) result.add(idOf(key));
	return result;
}

// What to send for the staged edits, or null when they change nothing.
export function bulkPayload(
	npcIds: readonly number[],
	npcs: readonly BulkNpc[],
	edits: BulkEdits,
): BulkPayload | null {
	const counts = new Map(tagCounts(npcs).map(({ tag, count }) => [tag, count]));
	const added = edits.addedTags.filter((tag) => (counts.get(tag) ?? 0) < npcs.length);
	const removed = [...edits.removedTags].filter(
		(tag) => counts.has(tag) && !edits.addedTags.includes(tag),
	);
	const grant: number[] = [];
	const revoke: number[] = [];
	for (const [userId, wanted] of edits.access) {
		const state = accessState(npcs, userId);
		if (wanted && state !== "all") grant.push(userId);
		if (!wanted && state !== "none") revoke.push(userId);
	}
	if (
		added.length === 0 &&
		removed.length === 0 &&
		grant.length === 0 &&
		revoke.length === 0
	) {
		return null;
	}
	return {
		npc_ids: [...npcIds],
		...(added.length > 0 ? { add_tags: added } : {}),
		...(removed.length > 0 ? { remove_tags: removed } : {}),
		...(grant.length > 0 ? { grant_user_ids: grant } : {}),
		...(revoke.length > 0 ? { revoke_user_ids: revoke } : {}),
	};
}
