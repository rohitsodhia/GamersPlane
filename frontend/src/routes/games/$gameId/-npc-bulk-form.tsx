import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Button, ToggleButton } from "react-aria-components";
import { Checkbox } from "#/components/Checkbox";
import { ConfirmDeleteButton } from "#/components/ConfirmDeleteButton";
import { TagInput, useTagInput } from "#/components/TagInput";
import { ApiError } from "#/lib/api";
import { type AccessState, accessState, bulkPayload, tagCounts } from "#/lib/npc-bulk";
import {
	bulkDeleteNpcs,
	bulkUpdateNpcs,
	invalidateNpcQueries,
	type NpcLibrary,
	npcsQueryKey,
	npcTagsQueryOptions,
	type QuickNpc,
} from "#/queries/quick-npcs";
import styles from "./-npc-bulk-form.module.css";
import type { NpcMember } from "./-npc-form";
import formStyles from "./-npc-form.module.css";

const errorMessage = (exception: unknown, fallback: string) =>
	exception instanceof ApiError && exception.errors[0]?.detail
		? exception.errors[0].detail
		: fallback;

// Edits the NPCs selected together: tags and access are staged and applied in one
// request, and add or remove only, never replace.
export function NpcBulkForm({
	gameId,
	npcs,
	isPrimaryGM,
	gms,
	players,
	onDeleted,
}: {
	gameId: number;
	npcs: QuickNpc[];
	isPrimaryGM: boolean;
	gms: NpcMember[];
	players: NpcMember[];
	onDeleted: () => void;
}) {
	const queryClient = useQueryClient();
	const library: NpcLibrary = { kind: "game", gameId };
	const { data: tagSuggestions = [] } = useQuery(npcTagsQueryOptions(gameId));

	const [removedTags, setRemovedTags] = useState<ReadonlySet<string>>(new Set());
	const [addedTags, setAddedTags] = useState<string[]>([]);
	const [access, setAccess] = useState<ReadonlyMap<number, boolean>>(new Map());
	const [error, setError] = useState<string | null>(null);
	const [saved, setSaved] = useState(false);

	const canEdit = npcs.every((npc) => npc.can_edit);
	const counts = tagCounts(npcs);
	const npcIds = npcs.map((npc) => npc.id);
	const payload = bulkPayload(npcIds, npcs, { removedTags, addedTags, access });

	const touch = () => {
		setSaved(false);
		setError(null);
	};

	const changeAddedTags = (next: string[]) => {
		touch();
		setAddedTags(next);
		setRemovedTags((current) => {
			const kept = new Set([...current].filter((tag) => !next.includes(tag)));
			return kept.size === current.size ? current : kept;
		});
	};
	const tagField = useTagInput(addedTags, changeAddedTags);

	const apply = useMutation({
		mutationFn: (body: NonNullable<typeof payload>) => bulkUpdateNpcs(gameId, body),
		onSuccess: (updated) => {
			queryClient.setQueryData<QuickNpc[]>(npcsQueryKey(library), (current) =>
				current?.map((npc) => updated.find((fresh) => fresh.id === npc.id) ?? npc),
			);
			invalidateNpcQueries(queryClient, library);
			setRemovedTags(new Set());
			setAddedTags([]);
			setAccess(new Map());
			setSaved(true);
		},
		onError: (exception) =>
			setError(errorMessage(exception, "Couldn't update the NPCs.")),
	});
	const remove = useMutation({
		mutationFn: () => bulkDeleteNpcs(gameId, npcIds),
		onSuccess: () => {
			invalidateNpcQueries(queryClient, library);
			onDeleted();
		},
		onError: (exception) =>
			setError(errorMessage(exception, "Couldn't delete the NPCs.")),
	});

	const busy = apply.isPending || remove.isPending;

	const stateOf = (member: NpcMember): AccessState => {
		const wanted = access.get(member.id);
		if (wanted === undefined) return accessState(npcs, member.id);
		return wanted ? "all" : "none";
	};
	const setMembers = (members: NpcMember[], checked: boolean) => {
		touch();
		setAccess((current) => {
			const next = new Map(current);
			for (const member of members) next.set(member.id, checked);
			return next;
		});
	};

	return (
		<form
			className={formStyles["form"]}
			noValidate
			onSubmit={(e) => {
				e.preventDefault();
				if (busy) return;
				const committed = tagField.commitPending();
				if (committed === null) return;
				const body = bulkPayload(npcIds, npcs, {
					removedTags: new Set(
						[...removedTags].filter((tag) => !committed.includes(tag)),
					),
					addedTags: committed,
					access,
				});
				if (body === null) return;
				touch();
				apply.mutate(body);
			}}
		>
			<h2 className={formStyles["title"]}>{npcs.length} NPCs selected</h2>
			<div className={styles["section"]}>
				<span className={styles["section-title"]}>Tags</span>
				{!canEdit && (
					<p className={formStyles["note"]}>
						You can't change the tags of NPCs that only a GM or their creator can edit.
					</p>
				)}
				{counts.length > 0 ? (
					<ul className={styles["tag-list"]}>
						{counts.map(({ tag, count }) => (
							<li key={tag}>
								<ToggleButton
									className={styles["tag"]}
									isSelected={removedTags.has(tag)}
									isDisabled={!canEdit || busy}
									onChange={(removing) => {
										touch();
										setRemovedTags((current) => {
											const next = new Set(current);
											if (removing) next.add(tag);
											else next.delete(tag);
											return next;
										});
									}}
								>
									<span className="visually-hidden">Remove tag </span>
									<span className={styles["tag-name"]}>{tag}</span>
									{count < npcs.length && (
										<span className={styles["tag-count"]}>
											{count} of {npcs.length}
										</span>
									)}
									<span aria-hidden="true">×</span>
								</ToggleButton>
							</li>
						))}
					</ul>
				) : (
					<p className={formStyles["note"]}>None of these NPCs has a tag.</p>
				)}
				{counts.length > 0 && canEdit && (
					<p className={formStyles["note"]}>
						Pick a tag to remove it from all of them.
					</p>
				)}
				<TagInput
					id="npc-bulk-tags"
					name="npc_bulk_tags"
					label="Add tags to all"
					value={addedTags}
					onChange={changeAddedTags}
					field={tagField}
					suggestions={tagSuggestions}
					isDisabled={!canEdit || busy}
				/>
			</div>
			{isPrimaryGM && (gms.length > 0 || players.length > 0) && (
				<fieldset className={formStyles["access"]}>
					<legend>Who can use these NPCs</legend>
					<p className={formStyles["note"]}>You always can.</p>
					<BulkAccessGroup
						label="GMs"
						members={gms}
						stateOf={stateOf}
						isDisabled={busy}
						onToggle={(member, checked) => setMembers([member], checked)}
						onAll={(checked) => setMembers(gms, checked)}
					/>
					<BulkAccessGroup
						label="Players"
						members={players}
						stateOf={stateOf}
						isDisabled={busy}
						onToggle={(member, checked) => setMembers([member], checked)}
						onAll={(checked) => setMembers(players, checked)}
					/>
				</fieldset>
			)}
			{error && (
				<div className="error" role="alert">
					{error}
				</div>
			)}
			{saved && <output>Saved.</output>}
			<div className={formStyles["actions"]}>
				<Button
					type="submit"
					className="skew-btn"
					isDisabled={busy || (payload === null && tagField.text.trim() === "")}
				>
					{apply.isPending ? "Applying..." : "Apply"}
				</Button>
				<ConfirmDeleteButton
					label={`Delete ${npcs.length} NPCs`}
					message={`Delete these ${npcs.length} NPCs? Posts made as them keep their names and images.`}
					onConfirm={() => {
						touch();
						remove.mutate();
					}}
					isDisabled={!canEdit || busy}
					asTextButton
				/>
			</div>
			{!canEdit && (
				<p className={formStyles["note"]}>
					Some of these NPCs can only be deleted by a GM or their creator.
				</p>
			)}
		</form>
	);
}

function BulkAccessGroup({
	label,
	members,
	stateOf,
	isDisabled,
	onToggle,
	onAll,
}: {
	label: string;
	members: NpcMember[];
	stateOf: (member: NpcMember) => AccessState;
	isDisabled: boolean;
	onToggle: (member: NpcMember, checked: boolean) => void;
	onAll: (checked: boolean) => void;
}) {
	if (members.length === 0) return null;
	return (
		<div className={formStyles["access-group"]}>
			<div className={formStyles["access-heading"]}>
				<span>{label}</span>
				<span className={formStyles["access-links"]}>
					<button
						type="button"
						className={formStyles["link"]}
						disabled={isDisabled}
						onClick={() => onAll(true)}
					>
						Select all
					</button>
					<button
						type="button"
						className={formStyles["link"]}
						disabled={isDisabled}
						onClick={() => onAll(false)}
					>
						Clear
					</button>
				</span>
			</div>
			<ul className={formStyles["access-list"]}>
				{members.map((member) => {
					const state = stateOf(member);
					return (
						<li key={member.id}>
							<Checkbox
								id={`npc-bulk-access-${member.id}`}
								name={`npc_bulk_access_${member.id}`}
								checked={state === "all"}
								indeterminate={state === "some"}
								onChange={(checked) => onToggle(member, checked)}
								disabled={isDisabled}
							/>
							<label htmlFor={`npc-bulk-access-${member.id}`}>{member.username}</label>
						</li>
					);
				})}
			</ul>
		</div>
	);
}
