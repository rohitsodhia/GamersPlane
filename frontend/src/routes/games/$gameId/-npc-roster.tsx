import { useQuery } from "@tanstack/react-query";
import { useRef, useState } from "react";
import {
	Button,
	Header,
	Input,
	Label,
	ListBox,
	ListBoxItem,
	ListBoxSection,
	SearchField,
	type Selection,
	ToggleButton,
	ToggleButtonGroup,
} from "react-aria-components";
import { nextSelection } from "#/lib/npc-bulk";
import {
	allTags,
	filterNpcs,
	groupNpcs,
	hasAnyTag,
	isRestricted,
	type NpcGroup,
	type TagFilter,
	UNTAGGED,
} from "#/lib/npc-groups";
import { npcsQueryOptions, type QuickNpc } from "#/queries/quick-npcs";
import { NpcBulkForm } from "./-npc-bulk-form";
import { NpcForm, type NpcMember } from "./-npc-form";
import styles from "./-npc-roster.module.css";

// A row's key carries its group: an NPC under several tags is listed in each.
const rowKey = (group: NpcGroup<QuickNpc>, npc: QuickNpc) => `${group.key}|${npc.id}`;
const idOfKey = (key: string | number) => Number(String(key).split("|").pop());

const SMALL_SCREEN = "(max-width: 600px)";

// Chip ids match the group keys from `groupNpcs`.
const filterKey = (filter: TagFilter) =>
	filter === null
		? null
		: filter.kind === "untagged"
			? "untagged"
			: `tag:${filter.name}`;
const keyToFilter = (key: string | undefined): TagFilter =>
	key === undefined
		? null
		: key === "untagged"
			? { kind: "untagged" }
			: { kind: "tag", name: key.slice("tag:".length) };

// The game's NPCs as an address book: the list beside a panel that edits the
// selected NPC, or makes a new one when none is selected. The selection is a set
// of ids: one selects an NPC to edit, several edit them together.
export function NpcRoster({
	gameId,
	initialFilter = null,
	initialNpcId,
	isPrimaryGM,
	gms,
	players,
	isReadOnly,
}: {
	gameId: number;
	initialFilter?: TagFilter;
	initialNpcId?: number;
	isPrimaryGM: boolean;
	gms: NpcMember[];
	players: NpcMember[];
	isReadOnly: boolean;
}) {
	const {
		data: npcs = [],
		isPending,
		isError,
	} = useQuery(npcsQueryOptions({ kind: "game", gameId }));
	const [pickedIds, setPickedIds] = useState<ReadonlySet<number>>(
		new Set(initialNpcId === undefined ? [] : [initialNpcId]),
	);
	const [selectMode, setSelectMode] = useState(false);
	const [query, setQuery] = useState("");
	const [filter, setFilter] = useState<TagFilter>(initialFilter);
	// Bumped after a create so the new-NPC form remounts empty.
	const [newFormVersion, setNewFormVersion] = useState(0);
	const panelRef = useRef<HTMLDivElement>(null);

	const sorted = [...npcs].sort((a, b) => a.name.localeCompare(b.name));
	const grouped = hasAnyTag(sorted);
	const hasUntagged = sorted.some((npc) => npc.tags.length === 0);
	// A filter whose last NPC was retagged or deleted would otherwise hide everything.
	const activeFilter: TagFilter =
		filter === null
			? null
			: filter.kind === "untagged"
				? hasUntagged
					? filter
					: null
				: allTags(sorted).includes(filter.name)
					? filter
					: null;
	const shown = filterNpcs(sorted, query, activeFilter);
	const groups = groupNpcs(shown, { grouped, only: activeFilter });
	const memberIds = [...gms, ...players].map((member) => member.id);

	const shownIds = new Set(shown.map((npc) => npc.id));
	// Only NPCs on screen count, so a delete, a refetch, or a filter never leaves
	// an unseen NPC selected.
	const selectedIds = new Set([...pickedIds].filter((id) => shownIds.has(id)));

	const scrollToPanel = () =>
		panelRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });

	const select = (ids: ReadonlySet<number>) => {
		setPickedIds(ids);
		const begins = ids.size === 1 || (ids.size > 1 && selectedIds.size < 2);
		if (begins && !selectMode && window.matchMedia(SMALL_SCREEN).matches) {
			scrollToPanel();
		}
	};

	const changeFilter = (nextQuery: string, nextFilter: TagFilter) => {
		setQuery(nextQuery);
		setFilter(nextFilter);
		const visible = new Set(
			filterNpcs(sorted, nextQuery, nextFilter).map((npc) => npc.id),
		);
		setPickedIds((current) => new Set([...current].filter((id) => visible.has(id))));
	};

	const selectedNpcs = npcs.filter((npc) => selectedIds.has(npc.id));
	const selectedNpc = selectedNpcs.length === 1 ? (selectedNpcs[0] ?? null) : null;

	// An NPC listed under several tags holds one key, its first row; the other rows
	// are highlighted from `selectedIds`.
	const heldKeys: string[] = [];
	const held = new Set<number>();
	for (const group of groups) {
		for (const npc of group.npcs) {
			if (selectedIds.has(npc.id) && !held.has(npc.id)) {
				held.add(npc.id);
				heldKeys.push(rowKey(group, npc));
			}
		}
	}

	const onSelectionChange = (keys: Selection) => {
		if (keys === "all") {
			select(new Set(shown.map((npc) => npc.id)));
			return;
		}
		select(
			nextSelection(selectedIds, heldKeys, [...keys].map(String), (key) =>
				idOfKey(key),
			),
		);
	};

	return (
		<div className={styles["roster"]}>
			<div className={styles["list-area"]}>
				<div className={styles["toolbar"]}>
					<SearchField
						className={styles["search"]}
						name="npc_roster_search"
						value={query}
						onChange={(value) => changeFilter(value, activeFilter)}
					>
						<Label className="visually-hidden">Search NPCs</Label>
						<Input placeholder="Search NPCs" />
					</SearchField>
					{!isReadOnly && (
						<Button
							className="skew-btn"
							onPress={() => {
								setSelectMode(false);
								select(new Set());
								scrollToPanel();
							}}
						>
							New NPC
						</Button>
					)}
				</div>
				{shown.length > 0 && (
					<div className={styles["selection-bar"]}>
						<ToggleButton
							className={styles["select-toggle"]}
							isSelected={selectMode}
							onChange={setSelectMode}
						>
							Select Multiple
						</ToggleButton>
						<button
							type="button"
							className={styles["link"]}
							onClick={() => select(new Set(shown.map((npc) => npc.id)))}
						>
							Select all
						</button>
						<button
							type="button"
							className={styles["link"]}
							disabled={selectedIds.size === 0}
							onClick={() => {
								setSelectMode(false);
								select(new Set());
							}}
						>
							Clear
						</button>
						{selectedIds.size > 0 && (
							<button
								type="button"
								className={`${styles["link"]} ${styles["jump"]}`}
								onClick={scrollToPanel}
							>
								{selectedIds.size === 1
									? "Edit selected"
									: `Edit ${selectedIds.size} selected`}
							</button>
						)}
					</div>
				)}
				{grouped && (
					<ToggleButtonGroup
						aria-label="Filter by tag"
						className={styles["chips"]}
						selectionMode="single"
						selectedKeys={activeFilter === null ? [] : [filterKey(activeFilter) ?? ""]}
						onSelectionChange={(keys) =>
							changeFilter(query, keyToFilter([...keys][0]?.toString()))
						}
					>
						{allTags(sorted).map((name) => (
							<ToggleButton key={name} id={`tag:${name}`} className={styles["chip"]}>
								{name}
							</ToggleButton>
						))}
						{hasUntagged && (
							<ToggleButton id="untagged" className={styles["chip"]}>
								{UNTAGGED}
							</ToggleButton>
						)}
					</ToggleButtonGroup>
				)}
				{isPending && <p className={styles["notice"]}>Loading...</p>}
				{isError && (
					<div className="error" role="alert">
						Failed to load the NPCs.
					</div>
				)}
				{!isPending && !isError && sorted.length === 0 && (
					<p className={styles["notice"]}>
						No NPCs yet.
						{!isReadOnly &&
							" Add one here, or make one while posting in the game's forums."}
					</p>
				)}
				{sorted.length > 0 && shown.length === 0 && (
					<p className={styles["notice"]}>No NPCs match.</p>
				)}
				{shown.length > 0 && (
					<ListBox
						aria-label="NPCs"
						className={styles["list"]}
						selectionMode="multiple"
						selectionBehavior={selectMode ? "toggle" : "replace"}
						selectedKeys={heldKeys}
						onSelectionChange={onSelectionChange}
					>
						{groups.map((group) => {
							const rows = group.npcs.map((npc) => (
								<ListBoxItem
									key={rowKey(group, npc)}
									id={rowKey(group, npc)}
									textValue={npc.name}
									className={`${styles["row"]} ${selectedIds.has(npc.id) ? styles["picked"] : ""}`}
								>
									{npc.image ? (
										<img className={styles["thumb"]} src={npc.image.url} alt="" />
									) : (
										<span className={styles["thumb"]} aria-hidden="true" />
									)}
									<span className={styles["name"]}>{npc.name}</span>
									{npc.tags.length > 0 && (
										<span className={styles["tags"]}>
											{npc.tags.map((name) => (
												<span key={name} className={styles["tag"]}>
													{name}
												</span>
											))}
										</span>
									)}
									{isPrimaryGM && isRestricted(npc.access_user_ids, memberIds) && (
										<span className={styles["restricted"]}>Restricted</span>
									)}
								</ListBoxItem>
							));
							return group.label === null ? (
								rows
							) : (
								<ListBoxSection key={group.key}>
									<Header className={styles["group-heading"]}>{group.label}</Header>
									{rows}
								</ListBoxSection>
							);
						})}
					</ListBox>
				)}
			</div>
			<div className={styles["panel"]} ref={panelRef}>
				{isReadOnly || (selectedNpc && !selectedNpc.can_edit) ? (
					<NpcDetails npc={selectedNpc} isReadOnly={isReadOnly} />
				) : selectedNpcs.length > 1 ? (
					<NpcBulkForm
						gameId={gameId}
						npcs={selectedNpcs}
						isPrimaryGM={isPrimaryGM}
						gms={gms}
						players={players}
						onDeleted={() => setPickedIds(new Set())}
					/>
				) : (
					<NpcForm
						key={selectedNpc?.id ?? `new-${newFormVersion}`}
						gameId={gameId}
						npc={selectedNpc}
						isPrimaryGM={isPrimaryGM}
						gms={gms}
						players={players}
						onSaved={() => {
							if (selectedNpc === null) setNewFormVersion((version) => version + 1);
						}}
						onDeleted={() => setPickedIds(new Set())}
					/>
				)}
			</div>
		</div>
	);
}

function NpcDetails({
	npc,
	isReadOnly,
}: {
	npc: QuickNpc | null;
	isReadOnly: boolean;
}) {
	return (
		<div className={styles["details"]}>
			{isReadOnly && (
				<p className={styles["notice"]}>
					This game is retired, so its NPC Roster can't be changed.
				</p>
			)}
			{npc && (
				<>
					<h2>{npc.name}</h2>
					{npc.image && (
						<img className={styles["portrait"]} src={npc.image.url} alt="" />
					)}
					{npc.tags.length > 0 && (
						<span className={styles["tags"]}>
							{npc.tags.map((name) => (
								<span key={name} className={styles["tag"]}>
									{name}
								</span>
							))}
						</span>
					)}
					{!isReadOnly && (
						<p className={styles["notice"]}>
							Only a GM or whoever made this NPC can edit it.
						</p>
					)}
				</>
			)}
		</div>
	);
}
