import { useQuery, useQueryClient } from "@tanstack/react-query";
import { type RefObject, useState } from "react";
import {
	Dialog,
	Header,
	Input,
	Label,
	ListBox,
	ListBoxItem,
	ListBoxSection,
	Popover,
	SearchField,
} from "react-aria-components";
import { filterSpeakers } from "#/components/tiptap/tiptap-node/npc-speaker-node/npc-speaker";
import { groupNpcs, hasAnyTag, type NpcGroup } from "#/lib/npc-groups";
import {
	type NpcLibrary,
	npcsQueryKey,
	npcsQueryOptions,
	type QuickNpc,
} from "#/queries/quick-npcs";
import styles from "./NpcChooser.module.css";
import { QuickNpcModal } from "./QuickNpcModal";

const NEW_ID = "new";
const NO_IDS: readonly number[] = [];

// Picks a quick NPC for a speech block or a roster: the library's NPCs
// (searchable, grouped by tag when any has one) and a "New NPC" entry that opens the creation modal. It floats
// over the element it's opened from, and the modal is kept outside the popover so it
// outlives the popover closing. Both portal out of the form the editor sits in,
// but React still bubbles their events to it, so nothing here lets Enter submit.
// `excludeIds` hides NPCs that can't be picked (those already in a roster).
export function NpcChooser({
	library,
	isOpen,
	onOpenChange,
	triggerRef,
	onChoose,
	excludeIds = NO_IDS,
}: {
	library: NpcLibrary;
	isOpen: boolean;
	onOpenChange: (isOpen: boolean) => void;
	triggerRef: RefObject<Element | null>;
	onChoose: (npc: QuickNpc) => void;
	excludeIds?: readonly number[];
}) {
	const queryClient = useQueryClient();
	// The name typed into the search box when "New NPC" was chosen.
	const [newName, setNewName] = useState<string | null>(null);

	return (
		<>
			<Popover
				triggerRef={triggerRef}
				isOpen={isOpen}
				onOpenChange={onOpenChange}
				placement="bottom start"
				className={`react-aria-Popover ${styles["popover"]}`}
			>
				<Dialog aria-label="Choose an NPC" className={styles["dialog"]}>
					<ChooserBody
						library={library}
						excludeIds={excludeIds}
						onChoose={(npc) => {
							onChoose(npc);
							onOpenChange(false);
						}}
						onNew={(name) => {
							setNewName(name);
							onOpenChange(false);
						}}
					/>
				</Dialog>
			</Popover>
			<QuickNpcModal
				library={library}
				isOpen={newName !== null}
				onOpenChange={(open) => {
					if (!open) setNewName(null);
				}}
				initialName={newName ?? ""}
				onCreated={(created) => {
					// Show it in the block straight away, before the list refetches.
					queryClient.setQueryData<QuickNpc[]>(npcsQueryKey(library), (old) =>
						old?.some((npc) => npc.id === created.id) ? old : [created, ...(old ?? [])],
					);
					onChoose(created);
				}}
			/>
		</>
	);
}

// Mounted only while the popover is open, so each opening starts with a clear search.
function ChooserBody({
	library,
	excludeIds,
	onChoose,
	onNew,
}: {
	library: NpcLibrary;
	excludeIds: readonly number[];
	onChoose: (npc: QuickNpc) => void;
	onNew: (name: string) => void;
}) {
	const [query, setQuery] = useState("");
	const { data: npcs, isPending, isError } = useQuery(npcsQueryOptions(library));

	const available = (npcs ?? []).filter((npc) => !excludeIds.includes(npc.id));
	const matches = filterSpeakers(available, query);
	const typed = query.trim();
	const groups = groupNpcs(matches, { grouped: hasAnyTag(available) });
	// An NPC under several tags appears in each, so a row's key carries its group.
	const rowKey = (group: NpcGroup<QuickNpc>, npc: QuickNpc) => `${group.key}|${npc.id}`;

	const choose = (key: string | number) => {
		if (String(key) === NEW_ID) {
			onNew(typed);
			return;
		}
		const picked = groups
			.flatMap((group) => group.npcs.map((npc) => ({ key: rowKey(group, npc), npc })))
			.find((row) => row.key === String(key));
		if (picked) onChoose(picked.npc);
	};

	return (
		<div className={styles["body"]}>
			<SearchField
				className={styles["search"]}
				name="npc_search"
				value={query}
				onChange={setQuery}
				autoFocus
			>
				<Label className="visually-hidden">Search NPCs</Label>
				<Input
					placeholder="Search, or type a new name"
					onKeyDown={(event) => {
						// The editor sits inside the post form, where Enter would submit it.
						if (event.key === "Enter") {
							event.preventDefault();
							const [first] = groups[0]?.npcs ?? [];
							if (first) onChoose(first);
							else if (typed !== "") onNew(typed);
						}
					}}
				/>
			</SearchField>
			{isPending && <div className={styles["status"]}>Loading...</div>}
			{isError && (
				<div className={styles["status"]} role="alert">
					Couldn't load the NPCs.
				</div>
			)}
			{!isPending && !isError && (
				<ListBox aria-label="NPCs" className={styles["list"]} onAction={choose}>
					<ListBoxItem id={NEW_ID} textValue="New NPC" className={styles["row"]}>
						<span className={styles["name"]}>
							{typed === "" ? "New NPC..." : `New NPC: ${typed}`}
						</span>
					</ListBoxItem>
					{groups.map((group) => {
						const rows = group.npcs.map((npc) => (
							<ListBoxItem
								key={rowKey(group, npc)}
								id={rowKey(group, npc)}
								textValue={npc.name}
								className={styles["row"]}
							>
								<NpcThumb npc={npc} />
								<span className={styles["name"]}>{npc.name}</span>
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
	);
}

function NpcThumb({ npc }: { npc: QuickNpc }) {
	return npc.image ? (
		<img className={styles["thumb"]} src={npc.image.url} alt="" />
	) : (
		<span className={styles["thumb"]} aria-hidden="true" />
	);
}
