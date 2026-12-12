import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Button, Input, Label, TextField } from "react-aria-components";
import { Checkbox } from "#/components/Checkbox";
import { ConfirmDeleteButton } from "#/components/ConfirmDeleteButton";
import { NpcImageChooser } from "#/components/NpcImageChooser";
import { TagInput, useTagInput } from "#/components/TagInput";
import { ApiError } from "#/lib/api";
import {
	createNpc,
	deleteNpc,
	invalidateNpcQueries,
	type NpcLibrary,
	npcTagsQueryOptions,
	type QuickNpc,
	updateNpc,
} from "#/queries/quick-npcs";
import styles from "./-npc-form.module.css";

const MAX_NAME_LENGTH = 100;

export type NpcMember = { id: number; username: string };

const errorMessage = (exception: unknown, fallback: string) =>
	exception instanceof ApiError && exception.errors[0]?.detail
		? exception.errors[0].detail
		: fallback;

// Create (`npc` null) or edit one NPC. Parents remount it (by `key`) when the
// NPC changes. `gms` and `players` are the game's accepted members other than the
// primary GM, who always has access; they only show for the primary GM.
export function NpcForm({
	gameId,
	npc,
	isPrimaryGM,
	gms,
	players,
	onSaved,
	onDeleted,
}: {
	gameId: number;
	npc: QuickNpc | null;
	isPrimaryGM: boolean;
	gms: NpcMember[];
	players: NpcMember[];
	onSaved: (npc: QuickNpc) => void;
	onDeleted: () => void;
}) {
	const queryClient = useQueryClient();
	const library: NpcLibrary = { kind: "game", gameId };
	const { data: tagSuggestions = [] } = useQuery(npcTagsQueryOptions(gameId));

	const memberIds = [...gms, ...players].map((member) => member.id);
	const [name, setName] = useState(npc?.name ?? "");
	const [imageId, setImageId] = useState<number | null>(npc?.image?.id ?? null);
	const [tags, setTags] = useState<string[]>(npc?.tags ?? []);
	const [access, setAccess] = useState<Set<number>>(
		() =>
			new Set(
				npc
					? (npc.access_user_ids ?? []).filter((id) => memberIds.includes(id))
					: gms.map((member) => member.id),
			),
	);
	const [error, setError] = useState<string | null>(null);
	const [nameError, setNameError] = useState<string | null>(null);
	const [saved, setSaved] = useState(false);

	const touch = () => {
		setSaved(false);
		setError(null);
	};

	const changeTags = (next: string[]) => {
		touch();
		setTags(next);
	};
	const tagField = useTagInput(tags, changeTags);

	const save = useMutation({
		mutationFn: (savedTags: string[]) => {
			const data = {
				name: name.trim(),
				image_id: imageId,
				tags: savedTags,
				...(isPrimaryGM ? { access_user_ids: [...access] } : {}),
			};
			return npc ? updateNpc(gameId, npc.id, data) : createNpc(library, data);
		},
		onSuccess: (result) => {
			invalidateNpcQueries(queryClient, library);
			setSaved(true);
			onSaved(result);
		},
		onError: (exception) => setError(errorMessage(exception, "Couldn't save the NPC.")),
	});
	const remove = useMutation({
		mutationFn: () => deleteNpc(gameId, npc?.id ?? 0),
		onSuccess: () => {
			invalidateNpcQueries(queryClient, library);
			onDeleted();
		},
		onError: (exception) =>
			setError(errorMessage(exception, "Couldn't delete the NPC.")),
	});

	const busy = save.isPending || remove.isPending;
	const setMembers = (members: NpcMember[], checked: boolean) => {
		touch();
		setAccess((current) => {
			const next = new Set(current);
			for (const member of members) {
				if (checked) next.add(member.id);
				else next.delete(member.id);
			}
			return next;
		});
	};

	return (
		<form
			className={styles["form"]}
			noValidate
			onSubmit={(e) => {
				e.preventDefault();
				if (busy) return;
				if (name.trim() === "") {
					setNameError("Enter a name for the NPC.");
					return;
				}
				const committed = tagField.commitPending();
				if (committed === null) return;
				touch();
				save.mutate(committed);
			}}
		>
			<h2 className={styles["title"]}>{npc ? "Edit NPC" : "New NPC"}</h2>
			<TextField
				className={styles["name"]}
				name="npc_name"
				value={name}
				onChange={(value) => {
					touch();
					setNameError(null);
					setName(value);
				}}
				isDisabled={busy}
				isInvalid={nameError !== null}
			>
				<Label>Name</Label>
				<Input maxLength={MAX_NAME_LENGTH} />
			</TextField>
			{nameError && (
				<div className="error" role="alert">
					{nameError}
				</div>
			)}
			<div className={styles["field"]}>
				<span>Image</span>
				<NpcImageChooser
					library={library}
					value={imageId}
					onChange={(id) => {
						touch();
						setImageId(id);
					}}
					isDisabled={busy}
				/>
			</div>
			<TagInput
				id="npc-form-tags"
				name="npc_tags"
				label="Tags"
				value={tags}
				onChange={changeTags}
				field={tagField}
				suggestions={tagSuggestions}
				isDisabled={busy}
			/>
			{isPrimaryGM && (gms.length > 0 || players.length > 0) && (
				<fieldset className={styles["access"]}>
					<legend>Who can use this NPC</legend>
					<p className={styles["note"]}>You always can.</p>
					<AccessGroup
						label="GMs"
						members={gms}
						access={access}
						isDisabled={busy}
						onToggle={(member, checked) => setMembers([member], checked)}
						onAll={(checked) => setMembers(gms, checked)}
					/>
					<AccessGroup
						label="Players"
						members={players}
						access={access}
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
			<div className={styles["actions"]}>
				<Button type="submit" className="skew-btn" isDisabled={busy}>
					{save.isPending ? "Saving..." : npc ? "Save" : "Create"}
				</Button>
				{npc && (
					<ConfirmDeleteButton
						label={`Delete ${npc.name}`}
						message="Delete this NPC? Posts made as it keep its name and image."
						onConfirm={() => {
							setError(null);
							remove.mutate();
						}}
						isDisabled={busy}
						asTextButton
					/>
				)}
			</div>
		</form>
	);
}

function AccessGroup({
	label,
	members,
	access,
	isDisabled,
	onToggle,
	onAll,
}: {
	label: string;
	members: NpcMember[];
	access: Set<number>;
	isDisabled: boolean;
	onToggle: (member: NpcMember, checked: boolean) => void;
	onAll: (checked: boolean) => void;
}) {
	if (members.length === 0) return null;
	return (
		<div className={styles["access-group"]}>
			<div className={styles["access-heading"]}>
				<span>{label}</span>
				<span className={styles["access-links"]}>
					<button
						type="button"
						className={styles["link"]}
						disabled={isDisabled}
						onClick={() => onAll(true)}
					>
						Select all
					</button>
					<button
						type="button"
						className={styles["link"]}
						disabled={isDisabled}
						onClick={() => onAll(false)}
					>
						Clear
					</button>
				</span>
			</div>
			<ul className={styles["access-list"]}>
				{members.map((member) => (
					<li key={member.id}>
						<Checkbox
							id={`npc-access-${member.id}`}
							name={`npc_access_${member.id}`}
							checked={access.has(member.id)}
							onChange={(checked) => onToggle(member, checked)}
							disabled={isDisabled}
						/>
						<label htmlFor={`npc-access-${member.id}`}>{member.username}</label>
					</li>
				))}
			</ul>
		</div>
	);
}
