import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useState } from "react";
import {
	Button,
	Dialog,
	Heading,
	Input,
	Label,
	Modal,
	ModalOverlay,
	TextField,
} from "react-aria-components";
import { ApiError } from "#/lib/api";
import { gameDetailsQueryOptions } from "#/queries/game";
import { meQueryOptions } from "#/queries/me";
import {
	createNpc,
	type NpcLibrary,
	npcsQueryKey,
	npcTagsQueryKey,
	npcTagsQueryOptions,
	type QuickNpc,
} from "#/queries/quick-npcs";
import { useAuthStore } from "#/stores/auth";
import { NpcImageChooser } from "./NpcImageChooser";
import styles from "./QuickNpcModal.module.css";
import { TagInput, useTagInput } from "./TagInput";

const MAX_NAME_LENGTH = 100;

// The server gets or creates the pair, so naming an existing NPC returns it.
// Knows nothing of where it was opened from: `onCreated` gets the NPC and the
// modal closes.
export function QuickNpcModal({
	library,
	isOpen,
	onOpenChange,
	initialName = "",
	onCreated,
}: {
	library: NpcLibrary;
	isOpen: boolean;
	onOpenChange: (isOpen: boolean) => void;
	initialName?: string;
	onCreated: (npc: QuickNpc) => void;
}) {
	return (
		<ModalOverlay
			className={styles["overlay"]}
			isOpen={isOpen}
			onOpenChange={onOpenChange}
			isDismissable
		>
			<Modal className={styles["modal"]}>
				<Dialog aria-label="New NPC" className={styles["dialog"]}>
					{({ close }) => (
						<NewNpcForm
							library={library}
							initialName={initialName}
							onCreated={(npc) => {
								onCreated(npc);
								close();
							}}
							onCancel={close}
						/>
					)}
				</Dialog>
			</Modal>
		</ModalOverlay>
	);
}

// Mounted only while the modal is open, so each opening starts from `initialName`.
function NewNpcForm({
	library,
	initialName,
	onCreated,
	onCancel,
}: {
	library: NpcLibrary;
	initialName: string;
	onCreated: (npc: QuickNpc) => void;
	onCancel: () => void;
}) {
	const queryClient = useQueryClient();
	const [name, setName] = useState(initialName);
	const [imageId, setImageId] = useState<number | null>(null);
	const [tags, setTags] = useState<string[]>([]);
	const [error, setError] = useState<string | null>(null);

	const gameId = library.kind === "game" ? library.gameId : null;
	const token = useAuthStore((state) => state.token);
	const { data: me } = useQuery({ ...meQueryOptions, enabled: !!token });
	const { data: game, isPending: gamePending } = useQuery({
		...gameDetailsQueryOptions(gameId ?? 0),
		enabled: gameId !== null,
	});
	const { data: tagSuggestions = [] } = useQuery({
		...npcTagsQueryOptions(gameId ?? 0),
		enabled: gameId !== null,
	});
	// Only the primary GM may set access; their co-GMs are the people who should
	// be able to use what they make.
	const accessUserIds =
		game && me && game.gm.id === me.id
			? game.players
					.filter(
						(player) =>
							player.is_gm && player.state === "accepted" && player.id !== me.id,
					)
					.map((player) => player.id)
			: undefined;

	const tagField = useTagInput(tags, setTags);
	const trimmed = name.trim();
	const create = useMutation({
		mutationFn: (createdTags: string[]) =>
			createNpc(library, {
				name: trimmed,
				image_id: imageId,
				...(gameId === null
					? {}
					: {
							tags: createdTags,
							...(accessUserIds ? { access_user_ids: accessUserIds } : {}),
						}),
			}),
		onSuccess: (npc) => {
			queryClient.invalidateQueries({ queryKey: npcsQueryKey(library) });
			if (gameId !== null) {
				queryClient.invalidateQueries({ queryKey: npcTagsQueryKey(gameId) });
			}
			onCreated(npc);
		},
		onError: (exception) =>
			setError(
				exception instanceof ApiError && exception.errors[0]?.detail
					? exception.errors[0].detail
					: "Couldn't create the NPC.",
			),
	});

	return (
		<form
			className={styles["form"]}
			onSubmit={(e) => {
				e.preventDefault();
				// React bubbles this through the portal to a surrounding form (the post
				// form), which would otherwise submit the post.
				e.stopPropagation();
				if (trimmed !== "" && !create.isPending) {
					const committed = gameId === null ? [] : tagField.commitPending();
					if (committed === null) return;
					setError(null);
					create.mutate(committed);
				}
			}}
		>
			<Heading slot="title" className={styles["title"]}>
				New NPC
			</Heading>
			<TextField
				className={styles["name"]}
				name="npc_name"
				value={name}
				onChange={setName}
				isDisabled={create.isPending}
				autoFocus
			>
				<Label>Name</Label>
				<Input maxLength={MAX_NAME_LENGTH} />
			</TextField>
			<div className={styles["image"]}>
				<span>Image</span>
				<NpcImageChooser
					library={library}
					value={imageId}
					onChange={setImageId}
					isDisabled={create.isPending}
				/>
			</div>
			{gameId !== null && (
				<>
					<TagInput
						id="quick-npc-tags"
						name="npc_tags"
						label="Tags"
						value={tags}
						onChange={setTags}
						field={tagField}
						suggestions={tagSuggestions}
						isDisabled={create.isPending}
					/>
					<p className={styles["note"]}>
						Who can use this NPC can be changed from the{" "}
						<Link
							to="/games/$gameId/npcs"
							params={{ gameId }}
							target="_blank"
							rel="noreferrer"
						>
							NPC Roster
						</Link>
						.
					</p>
				</>
			)}
			{error && (
				<div className="error" role="alert">
					{error}
				</div>
			)}
			<div className={styles["actions"]}>
				<Button
					type="submit"
					className="skew-btn"
					isDisabled={
						trimmed === "" || create.isPending || (gameId !== null && gamePending)
					}
				>
					{create.isPending ? "Creating..." : "Create"}
				</Button>
				<Button className="skew-btn" onPress={onCancel} isDisabled={create.isPending}>
					Cancel
				</Button>
			</div>
		</form>
	);
}
