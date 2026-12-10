type Tagged = { name: string; tags: readonly string[] };

export type NpcGroup<T> = {
	key: string;
	// Null when the list isn't grouped, so there is no heading to show.
	label: string | null;
	npcs: T[];
};

export const UNTAGGED = "Untagged";

export const hasAnyTag = (npcs: readonly Tagged[]): boolean =>
	npcs.some((npc) => npc.tags.length > 0);

export function allTags(npcs: readonly Tagged[]): string[] {
	return [...new Set(npcs.flatMap((npc) => npc.tags))].sort((a, b) =>
		a.localeCompare(b),
	);
}

// The first `limit` NPCs that have been used, in the order given (callers pass
// them most recently used first).
export function recentNpcs<T extends { last_used_at: string | null }>(
	npcs: readonly T[],
	limit: number,
): T[] {
	return npcs.filter((npc) => npc.last_used_at !== null).slice(0, limit);
}

// How many NPCs carry each tag, alphabetical, and how many carry none. Untagged
// is 0 when no NPC has a tag, matching the roster, which only groups then.
export function tagCounts(npcs: readonly Tagged[]): {
	tags: { name: string; count: number }[];
	untagged: number;
} {
	if (!hasAnyTag(npcs)) return { tags: [], untagged: 0 };
	return {
		tags: allTags(npcs).map((name) => ({
			name,
			count: npcs.filter((npc) => npc.tags.includes(name)).length,
		})),
		untagged: npcs.filter((npc) => npc.tags.length === 0).length,
	};
}

// Narrows to the NPCs whose name contains `query` (case-insensitive) and, when
// `tag` is set, that carry it.
export function filterNpcs<T extends Tagged>(
	npcs: readonly T[],
	query: string,
	tag: string | null,
): T[] {
	const needle = query.trim().toLocaleLowerCase();
	return npcs.filter(
		(npc) =>
			(needle === "" || npc.name.toLocaleLowerCase().includes(needle)) &&
			(tag === null || npc.tags.includes(tag)),
	);
}

// One group per tag (an NPC with several tags is in each), alphabetical, then
// "Untagged". Flat (a single unlabelled group) when `grouped` is false: callers
// pass whether any NPC in the whole library has a tag, so a search that narrows
// the list doesn't change its shape. `onlyTag` shows just that tag's group. Order
// within a group is the order given.
export function groupNpcs<T extends Tagged>(
	npcs: readonly T[],
	{ grouped, onlyTag = null }: { grouped: boolean; onlyTag?: string | null },
): NpcGroup<T>[] {
	if (npcs.length === 0) return [];
	if (!grouped) return [{ key: "all", label: null, npcs: [...npcs] }];
	if (onlyTag !== null)
		return [{ key: `tag:${onlyTag}`, label: onlyTag, npcs: [...npcs] }];
	const groups: NpcGroup<T>[] = allTags(npcs).map((tag) => ({
		key: `tag:${tag}`,
		label: tag,
		npcs: npcs.filter((npc) => npc.tags.includes(tag)),
	}));
	const untagged = npcs.filter((npc) => npc.tags.length === 0);
	if (untagged.length > 0) {
		groups.push({ key: "untagged", label: UNTAGGED, npcs: untagged });
	}
	return groups;
}

// Whether a primary GM's NPC is shared with fewer than every accepted GM and
// player besides themselves. `memberIds` are those other members.
export function isRestricted(
	accessUserIds: readonly number[] | null,
	memberIds: readonly number[],
): boolean {
	if (accessUserIds === null) return false;
	return memberIds.some((id) => !accessUserIds.includes(id));
}
