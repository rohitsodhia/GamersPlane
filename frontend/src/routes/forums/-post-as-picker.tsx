import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import clsx from "clsx";
import { useRef, useState } from "react";
import {
	Dialog,
	GridList,
	GridListHeader,
	GridListItem,
	GridListSection,
	Input,
	Label,
	Popover,
	SearchField,
	ToggleButton,
	ToggleButtonGroup,
} from "react-aria-components";
import { QuickNpcModal } from "#/components/QuickNpcModal";
import { usePopoverToggle } from "#/lib/use-popover-toggle";
import type { PostableCharacter } from "#/queries/forums";
import type { MeResponse } from "#/queries/me";
import type { PostedNpc } from "#/queries/posts";
import {
	type NpcLibrary,
	npcImagesQueryOptions,
	type QuickNpc,
} from "#/queries/quick-npcs";
import {
	effectiveAvatarId,
	entriesOfType,
	isEntrySelected,
	type ListedEntry,
	modeOf,
	type NpcEntry,
	type NpcSection,
	npcImageUrl,
	npcSections,
	npcValue,
	orderEntries,
	PLAYER,
	type PostAsValue,
	pickAvatar,
	pickEntry,
	resolveNpc,
	selectOnOpen,
	showsFilter,
	visibleTypes,
} from "./-post-as";
import styles from "./-post-as-picker.module.css";

// Which character (and avatar) or quick NPC to post as. A bar shows the current
// choice; PC opens an inline list to pick from and NPC a searchable popover.
// Renders nothing when there is nobody to pick from (and no current one to show).
export function PostAsPicker({
	labelId,
	characters,
	npcs = [],
	npcLibrary = null,
	viewer,
	value,
	onChange,
	current = null,
	currentNpc = null,
}: {
	labelId: string;
	characters: PostableCharacter[];
	// The quick NPCs to post as (the game's, or the viewer's own outside games).
	npcs?: QuickNpc[];
	// Set when the viewer can make quick NPCs: the library a new one goes to.
	npcLibrary?: NpcLibrary | null;
	viewer: Pick<MeResponse, "id" | "username" | "avatar"> | undefined;
	value: PostAsValue;
	onChange: (value: PostAsValue) => void;
	// The post's existing character, shown in the bar even if it's no longer listed.
	current?: { id: number; name: string; avatar: string | null } | null;
	// The same for the post's existing quick NPC.
	currentNpc?: PostedNpc | null;
}) {
	const [pcOpen, setPcOpen] = useState(false);
	const [npcOpen, setNpcOpen] = useState(false);
	const npcButtonRef = useRef<HTMLButtonElement>(null);
	const npcToggle = usePopoverToggle(npcOpen, setNpcOpen);
	const [query, setQuery] = useState("");
	const queryClient = useQueryClient();
	// The name typed into a "New quick NPC" row while its modal is open.
	const [newNpcName, setNewNpcName] = useState<string | null>(null);
	const canCreateNpc = npcLibrary !== null;
	// A just-made NPC's image is found here until the characters data refetches.
	const { data: images = [] } = useQuery({
		...npcImagesQueryOptions(npcLibrary ?? { kind: "me" }),
		enabled: canCreateNpc && value.npc !== undefined,
	});

	if (
		characters.length === 0 &&
		npcs.length === 0 &&
		!canCreateNpc &&
		!current &&
		!currentNpc
	) {
		return null;
	}

	const types = visibleTypes(characters, npcs, canCreateNpc);
	const mode = modeOf(value, characters);
	const lit =
		mode === "player" || types.some(({ type }) => type === mode) ? mode : null;
	const selected = value.npc
		? undefined
		: characters.find((character) => character.id === value.characterId);
	const npc = value.npc ? resolveNpc(value.npc, npcs) : null;
	const shown: PostAsValue = npc ? { characterId: null, avatarId: null, npc } : value;

	let barName = viewer?.username ?? "Player";
	let barAvatar: string | null = viewer?.avatar ?? null;
	if (npc) {
		barName = npc.name;
		barAvatar = npcImageUrl(npc, images, npcs, currentNpc);
	} else if (selected) {
		barName = selected.name;
		const avatarId = effectiveAvatarId(selected, value.avatarId);
		barAvatar = selected.avatars.find((a) => a.id === avatarId)?.url ?? null;
	} else if (value.characterId !== null && current?.id === value.characterId) {
		barName = current.name;
		barAvatar = current.avatar;
	}

	const entries = pcOpen ? entriesOfType(characters, [], "pc") : [];
	const { items, recentCount } = orderEntries(entries, query);
	const firstAfterDivider =
		recentCount > 0 && recentCount < items.length ? items[recentCount].key : null;

	const pickEntryByKey = (key: string | number | undefined) => {
		const picked = items.find((entry) => entry.key === String(key));
		if (picked && !isEntrySelected(picked, shown)) onChange(pickEntry(picked));
	};

	return (
		<div className={styles["post-as"]}>
			<div className={styles["bar"]}>
				{barAvatar && <img className={styles["bar-avatar"]} src={barAvatar} alt="" />}
				{value.characterId === null ? (
					<span>{barName}</span>
				) : (
					<Link
						to="/characters/$characterId"
						params={{ characterId: value.characterId }}
						target="_blank"
						rel="noreferrer"
					>
						{barName}
					</Link>
				)}
				<ToggleButtonGroup
					aria-labelledby={labelId}
					className={styles["modes"]}
					selectionMode="single"
					selectedKeys={lit === null ? [] : [lit]}
					onSelectionChange={(keys) => {
						const [key] = [...keys];
						// NPC opens its popover from its own press and never changes the value.
						if (key === "npc") return;
						if (key === undefined) {
							if (mode === "pc") {
								setPcOpen(!pcOpen);
								setQuery("");
							}
							return;
						}
						if (key === "player") {
							onChange(PLAYER);
							setPcOpen(false);
							return;
						}
						const picked = selectOnOpen(characters, "pc", value);
						if (picked) onChange(picked);
						setPcOpen(true);
						setQuery("");
					}}
				>
					<ToggleButton id="player" className={styles["mode"]}>
						Player
					</ToggleButton>
					{types.map(({ type, label }) =>
						type === "npc" ? (
							<ToggleButton
								key={type}
								id={type}
								ref={npcButtonRef}
								className={styles["mode"]}
								onPressStart={npcToggle.onPressStart}
								onPress={() => {
									setPcOpen(false);
									npcToggle.onOpenChange(true);
								}}
							>
								{label}
							</ToggleButton>
						) : (
							<ToggleButton key={type} id={type} className={styles["mode"]}>
								{label}
							</ToggleButton>
						),
					)}
				</ToggleButtonGroup>
			</div>

			<Popover
				triggerRef={npcButtonRef}
				isOpen={npcOpen}
				onOpenChange={setNpcOpen}
				placement="bottom start"
				className={`react-aria-Popover ${styles["npc-popover"]}`}
			>
				<Dialog aria-label="Choose an NPC to post as" className={styles["npc-dialog"]}>
					<NpcPicker
						characters={characters}
						npcs={npcs}
						canCreateNpc={canCreateNpc}
						viewer={viewer}
						value={shown}
						onChange={(next) => {
							onChange(next);
							setNpcOpen(false);
						}}
						onNew={(name) => {
							setNewNpcName(name);
							setNpcOpen(false);
						}}
					/>
				</Dialog>
			</Popover>

			{pcOpen && entries.length > 0 && (
				<div className={styles["list-area"]}>
					{showsFilter(entries) && (
						<SearchField className={styles["filter"]} value={query} onChange={setQuery}>
							<Label className={styles["filter-help"]}>Filter by name or owner</Label>
							<Input
								name="post_as_filter"
								onKeyDown={(e) => {
									// Inside the post form, where Enter would submit the post.
									if (e.key === "Enter") {
										e.preventDefault();
										if (items[0]) pickEntryByKey(items[0].key);
									}
								}}
							/>
						</SearchField>
					)}
					<GridList
						aria-label="PCs to post as"
						className={styles["list"]}
						layout="grid"
						items={items}
						dependencies={[value, firstAfterDivider]}
						selectionMode="single"
						disallowEmptySelection
						selectedKeys={items
							.filter((entry) => isEntrySelected(entry, shown))
							.map((entry) => entry.key)}
						renderEmptyState={() => (
							<div className={styles["empty"]}>No matching characters</div>
						)}
						onSelectionChange={(keys) => pickEntryByKey([...keys][0])}
					>
						{(entry) => (
							<GridListItem
								id={entry.key}
								textValue={entryText(entry)}
								className={clsx(
									styles["row"],
									entry.key === firstAfterDivider && styles["after-divider"],
								)}
							>
								<EntryRow
									entry={entry}
									viewer={viewer}
									value={value}
									onChange={onChange}
								/>
							</GridListItem>
						)}
					</GridList>
				</div>
			)}

			{/* Making an NPC (name, image, and tags) happens in the modal; an existing
			    one is changed from the game's NPC Roster. */}
			{npcLibrary !== null && (
				<QuickNpcModal
					library={npcLibrary}
					isOpen={newNpcName !== null}
					onOpenChange={(open) => {
						if (!open) setNewNpcName(null);
					}}
					initialName={newNpcName ?? ""}
					onCreated={(created) => {
						onChange(npcValue(created));
						// The new NPC joins the list the next time the characters load.
						queryClient.invalidateQueries({ queryKey: ["forums"] });
					}}
				/>
			)}
		</div>
	);
}

function entryText(entry: ListedEntry): string {
	return entry.kind === "character" ? entry.character.name : entry.npc.name;
}

const newRowText = (name: string) => (name === "" ? "New NPC..." : `New NPC: ${name}`);

// Mounted only while the popover is open, so each opening starts with a clear search.
function NpcPicker({
	characters,
	npcs,
	canCreateNpc,
	viewer,
	value,
	onChange,
	onNew,
}: {
	characters: PostableCharacter[];
	npcs: QuickNpc[];
	canCreateNpc: boolean;
	viewer: Pick<MeResponse, "id" | "username" | "avatar"> | undefined;
	value: PostAsValue;
	onChange: (value: PostAsValue) => void;
	onNew: (name: string) => void;
}) {
	const [query, setQuery] = useState("");
	const sections = npcSections(characters, npcs, query, { canCreate: canCreateNpc });
	const typed = query.trim();
	const pickable = sections.flatMap((section) =>
		section.entries.filter((entry) => entry.kind !== "new"),
	);
	const isLibraryEmpty = characters.every((c) => c.type !== "npc") && npcs.length === 0;
	const rowId = (section: NpcSection, entry: NpcEntry) => `${section.key}|${entry.key}`;

	const act = (key: string | number) => {
		for (const section of sections) {
			const entry = section.entries.find((e) => rowId(section, e) === String(key));
			if (!entry) continue;
			if (entry.kind === "new") onNew(entry.name);
			else onChange(pickEntry(entry));
			return;
		}
	};

	const renderRow = (section: NpcSection, entry: NpcEntry) => (
		<GridListItem
			key={rowId(section, entry)}
			id={rowId(section, entry)}
			textValue={entry.kind === "new" ? newRowText(entry.name) : entryText(entry)}
			className={clsx(
				styles["npc-row"],
				entry.kind !== "new" && isEntrySelected(entry, value) && styles["picked"],
			)}
		>
			{entry.kind === "new" ? (
				<span className={styles["name"]}>{newRowText(entry.name)}</span>
			) : (
				<EntryRow entry={entry} viewer={viewer} value={value} onChange={onChange} />
			)}
		</GridListItem>
	);

	return (
		<div className={styles["npc-body"]}>
			<SearchField
				className={styles["npc-search"]}
				name="post_as_npc_search"
				value={query}
				onChange={setQuery}
				autoFocus
			>
				<Label className="visually-hidden">Search NPCs</Label>
				<Input
					placeholder={canCreateNpc ? "Search, or type a new name" : "Search NPCs"}
					onKeyDown={(e) => {
						// Inside the post form, where Enter would submit the post.
						if (e.key === "Enter") {
							e.preventDefault();
							const [first] = pickable;
							if (first) onChange(pickEntry(first));
							else if (canCreateNpc && typed !== "") onNew(typed);
						}
					}}
				/>
			</SearchField>
			{pickable.length === 0 && (
				<div className={styles["empty"]}>
					{canCreateNpc && isLibraryEmpty
						? "Type a name to make an NPC"
						: "No matching NPCs"}
				</div>
			)}
			<GridList
				aria-label="NPCs to post as"
				className={styles["npc-list"]}
				onAction={act}
			>
				{sections.map((section) =>
					section.label === null ? (
						section.entries.map((entry) => renderRow(section, entry))
					) : (
						<GridListSection key={section.key}>
							<GridListHeader className={styles["npc-heading"]}>
								{section.label}
							</GridListHeader>
							{section.entries.map((entry) => renderRow(section, entry))}
						</GridListSection>
					),
				)}
			</GridList>
		</div>
	);
}

function EntryRow({
	entry,
	viewer,
	value,
	onChange,
}: {
	entry: ListedEntry;
	viewer: Pick<MeResponse, "id" | "username" | "avatar"> | undefined;
	value: PostAsValue;
	onChange: (value: PostAsValue) => void;
}) {
	if (entry.kind === "npc") {
		return (
			<>
				{entry.npc.image ? (
					<img className={styles["npc-image"]} src={entry.npc.image.url} alt="" />
				) : (
					<span className={styles["npc-image"]} aria-hidden="true" />
				)}
				<span className={styles["name"]}>{entry.npc.name}</span>
			</>
		);
	}
	const { character } = entry;
	return (
		<>
			<span className={styles["name"]}>
				{character.name}
				{character.owner.id !== viewer?.id && (
					<span className={styles["owner"]}> ({character.owner.username})</span>
				)}
			</span>
			{character.avatars.length > 0 && (
				<span className={styles["thumbs"]}>
					{character.avatars.map((avatar, index) => (
						<ToggleButton
							key={avatar.id}
							className={styles["thumb"]}
							aria-label={`${character.name} avatar ${index + 1}`}
							isSelected={
								effectiveAvatarId(
									character,
									character.id === value.characterId ? value.avatarId : null,
								) === avatar.id
							}
							onPress={() => onChange(pickAvatar(character, avatar.id))}
						>
							<img src={avatar.url} alt="" />
						</ToggleButton>
					))}
				</span>
			)}
		</>
	);
}
