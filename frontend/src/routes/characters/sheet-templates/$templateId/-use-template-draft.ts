import { useQueryClient } from "@tanstack/react-query";
import { deepEqual, useRouter } from "@tanstack/react-router";
import type { JSONContent } from "@tiptap/core";
import { useState } from "react";
import { emptyContent, isContentEmpty } from "#/components/Editor";
import { errorText } from "#/lib/error-text";
import { useFlash } from "#/lib/use-flash";
import {
	discardSheetTemplateDraft,
	publishSheetTemplate,
	type SheetTemplate,
	sheetTemplateQueryOptions,
	sheetTemplateVersionsQueryOptions,
	updateSheetTemplate,
} from "#/queries/sheetTemplate";
import { serializeLayout } from "../-builder/use-builder-history";
import type { SheetSchema } from "../-components/types";

const isSameRichText = (a: JSONContent, b: JSONContent) =>
	isContentEmpty(a) ? isContentEmpty(b) : deepEqual(a, b);

/** The owner's unsaved edits to a template, and saving, publishing, and discarding them. */
export function useTemplateDraft({
	templateId,
	name,
	description,
	layout,
	changelog,
	isDraft,
	latestVersionNumber,
	isOwner,
}: {
	templateId: number;
	name: string;
	description: JSONContent | null;
	layout: SheetSchema | null | undefined;
	changelog: JSONContent | null;
	isDraft: boolean;
	latestVersionNumber: number | null;
	isOwner: boolean;
}) {
	const queryClient = useQueryClient();
	const router = useRouter();
	const [layoutText, setLayoutText] = useState(() =>
		serializeLayout((layout ?? {}) as SheetSchema),
	);
	const [nameInput, setNameInput] = useState(name);
	const [descriptionInput, setDescriptionInput] = useState(description ?? emptyContent);
	// A changelog belongs to the draft. Viewing a published version, it's that
	// version's frozen entry, so start the next draft's changelog empty.
	const [changelogInput, setChangelogInput] = useState(
		(isDraft ? changelog : null) ?? emptyContent,
	);
	// Not read from props: a refetch can change those without the inputs
	// following.
	const [saved, setSaved] = useState(() => ({
		name: nameInput,
		description: descriptionInput,
		changelog: changelogInput,
		layout: layoutText,
	}));
	// One indicator for both actions, so an idle one doesn't hold open a gap
	// beside the other. The text outlives `flashing` so it can fade out.
	const [flashing, flash] = useFlash();
	const [flashMessage, setFlashMessage] = useState("");
	const showFlash = (message: string) => {
		setFlashMessage(message);
		flash();
	};
	const [saving, setSaving] = useState(false);
	const [saveError, setSaveError] = useState<string | null>(null);
	const [confirmingDiscard, setConfirmingDiscard] = useState(false);
	const [discardError, setDiscardError] = useState<string | null>(null);
	const [confirmingPublish, setConfirmingPublish] = useState(false);
	// Never emptied, so the list stays put while the confirmation slides shut.
	const [fieldsToConfirm, setFieldsToConfirm] = useState<
		SheetTemplate["removed_fields"]
	>([]);

	// Parsed on every render so edits flow straight into the renderer.
	let schema: SheetSchema | null = null;
	let parseError: string | null = null;
	try {
		schema = JSON.parse(layoutText) as SheetSchema;
	} catch (err) {
		parseError = err instanceof Error ? err.message : String(err);
	}

	// Only a draft has a changelog to edit, and v1 has nothing to log changes
	// against.
	const showChangelog = isDraft && latestVersionNumber !== null;

	const blankName = !nameInput.trim();
	const isDirty =
		isOwner &&
		(nameInput !== saved.name ||
			!isSameRichText(descriptionInput, saved.description) ||
			(showChangelog && !isSameRichText(changelogInput, saved.changelog)) ||
			(parseError
				? layoutText !== saved.layout
				: !deepEqual(schema, JSON.parse(saved.layout))));

	const withSaving = async (action: () => Promise<void>) => {
		if (!isOwner || !schema || blankName || saving) return;
		setSaving(true);
		setSaveError(null);
		try {
			await action();
		} catch (err) {
			setSaveError(errorText(err));
		} finally {
			setSaving(false);
		}
	};

	const save = async (layout: SheetSchema): Promise<SheetTemplate> => {
		const updated = await updateSheetTemplate(templateId, {
			name: nameInput,
			description: isContentEmpty(descriptionInput) ? null : descriptionInput,
			layout,
			changelog:
				!showChangelog || isContentEmpty(changelogInput) ? null : changelogInput,
		});
		queryClient.setQueryData(sheetTemplateQueryOptions(templateId).queryKey, updated);
		router.invalidate();
		// Pick up the ids the server minted (new fields, duplicates), so the
		// next save sends them back instead of minting fresh ones each time.
		const savedLayout = serializeLayout(updated.layout);
		setLayoutText(savedLayout);
		// The server trims the name.
		setNameInput(updated.name);
		setSaved({
			name: updated.name,
			description: descriptionInput,
			changelog: changelogInput,
			layout: savedLayout,
		});
		if (updated.removed_fields.length > 0) {
			setFieldsToConfirm(updated.removed_fields);
		} else {
			setConfirmingPublish(false);
		}
		return updated;
	};

	const handleSave = () =>
		withSaving(async () => {
			await save(schema as SheetSchema);
			showFlash("Saved");
		});

	// Saves first, so what's published is what's on screen, not the last save.
	// A draft that drops fields stops to confirm; confirming saves again, and
	// only publishes if that save drops nothing beyond what was confirmed, so
	// edits made while the confirmation was open can't slip through unseen.
	const handlePublish = (confirmedIds?: Set<string>) =>
		withSaving(async () => {
			const updated = await save(schema as SheetSchema);
			const unconfirmed = updated.removed_fields.filter(
				(field) => !confirmedIds?.has(field.id),
			);
			if (unconfirmed.length > 0) {
				setConfirmingPublish(true);
				return;
			}
			setConfirmingPublish(false);
			const published = await publishSheetTemplate(templateId);
			queryClient.setQueryData(
				sheetTemplateQueryOptions(templateId).queryKey,
				published,
			);
			queryClient.invalidateQueries({
				queryKey: sheetTemplateVersionsQueryOptions(templateId).queryKey,
			});
			// The changelog is now frozen on the published version; the next
			// draft starts its own.
			setChangelogInput(emptyContent);
			setSaved((previous) => ({ ...previous, changelog: emptyContent }));
			showFlash("Published");
		});

	// Not through `withSaving`: discarding should work even when the code
	// doesn't parse, and its errors belong in the confirmation, not the save bar.
	const handleDiscard = async () => {
		if (saving) return;
		setSaving(true);
		setDiscardError(null);
		try {
			const published = await discardSheetTemplateDraft(templateId);
			queryClient.setQueryData(
				sheetTemplateQueryOptions(templateId).queryKey,
				published,
			);
			const publishedLayout = serializeLayout(published.layout);
			setLayoutText(publishedLayout);
			setChangelogInput(emptyContent);
			// Discarding leaves the name and description alone, so unsaved edits to
			// them stay unsaved.
			setSaved((previous) => ({
				...previous,
				changelog: emptyContent,
				layout: publishedLayout,
			}));
			setConfirmingDiscard(false);
			setConfirmingPublish(false);
			showFlash("Draft discarded");
		} catch (err) {
			setDiscardError(errorText(err));
		} finally {
			setSaving(false);
		}
	};

	return {
		inputs: {
			name: nameInput,
			setName: setNameInput,
			description: descriptionInput,
			setDescription: setDescriptionInput,
			changelog: changelogInput,
			setChangelog: setChangelogInput,
			layoutText,
			setLayoutText,
		},
		schema,
		parseError,
		blankName,
		showChangelog,
		isDirty,
		saving,
		saveError,
		flashing,
		flashMessage,
		save: handleSave,
		publish: {
			confirming: confirmingPublish,
			fieldsToConfirm,
			request: () => handlePublish(),
			confirm: () => handlePublish(new Set(fieldsToConfirm.map((field) => field.id))),
			cancel: () => setConfirmingPublish(false),
		},
		discard: {
			confirming: confirmingDiscard,
			error: discardError,
			request: () => {
				setDiscardError(null);
				setConfirmingDiscard(true);
			},
			confirm: handleDiscard,
			cancel: () => setConfirmingDiscard(false),
		},
	};
}
