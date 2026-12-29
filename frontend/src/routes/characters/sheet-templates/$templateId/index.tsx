import {
	useMutation,
	useQuery,
	useQueryClient,
	useSuspenseQuery,
} from "@tanstack/react-query";
import {
	createFileRoute,
	deepEqual,
	Link,
	useNavigate,
	useRouter,
} from "@tanstack/react-router";
import type { JSONContent } from "@tiptap/core";
import clsx from "clsx";
import { lazy, type ReactNode, Suspense, useState } from "react";
import { z } from "zod";
import { Checkbox } from "#/components/Checkbox";
import Editor, { emptyContent, isContentEmpty } from "#/components/Editor";
import { FadeOut } from "#/components/FadeOut";
import LoadingSpinner from "#/components/LoadingSpinner";
import { TemplateStatusBadge } from "#/components/TemplateStatusBadge";
import { TiptapContent } from "#/components/TiptapContent";
import { ApiError } from "#/lib/api";
import { redirectToLoginOnAuthFailure } from "#/lib/auth-route";
import { systemLogoUrl } from "#/lib/logos";
import { notFoundOnMissing, requirePositiveId } from "#/lib/not-found-route";
import { pageTitle } from "#/lib/page-title";
import { useFlash } from "#/lib/use-flash";
import { useHbMargined } from "#/lib/use-hb-margined";
import { useUnsavedChangesWarning } from "#/lib/use-unsaved-changes-warning";
import { createCharacter } from "#/queries/character";
import { meQueryOptions } from "#/queries/me";
import {
	copySheetTemplate,
	discardSheetTemplateDraft,
	publishSheetTemplate,
	type SheetTemplate,
	type SheetTemplateStatus,
	sheetTemplateQueryOptions,
	sheetTemplateVersionsQueryOptions,
	toggleSheetTemplateFavorite,
	updateSheetTemplate,
	updateSheetTemplateStatus,
} from "#/queries/sheetTemplate";
import { ModeToggle } from "../-builder/ModeToggle";
import { findMalformed } from "../-builder/malformed";
import type { TemplateMode } from "../-builder/modes";
import { TemplateBuilder } from "../-builder/TemplateBuilder";
import { serializeLayout, useBuilderHistory } from "../-builder/use-builder-history";
import { SheetRenderer } from "../-components/SheetRenderer";
import { SheetValuesProvider, useSheetStore } from "../-components/sheet-values";
import type { SheetSchema } from "../-components/types";
import styles from "./index.module.css";

// CodeMirror is heavy and only needed on the Code tab.
const JsonEditor = lazy(() => import("#/components/JsonEditor"));

export const Route = createFileRoute("/characters/sheet-templates/$templateId/")({
	params: {
		parse: (params) => ({ templateId: Number(params.templateId) }),
	},
	// `from` records which list opened this template, for the back link: the router
	// has no reliable "previous page" (deep links, refreshes, and history
	// navigation bypass it).
	validateSearch: z.object({
		from: z.enum(["library"]).optional(),
	}),
	beforeLoad: ({ params }) => requirePositiveId(params.templateId),
	loader: async ({ context, params, location }) => {
		const template = await notFoundOnMissing(
			redirectToLoginOnAuthFailure(
				context.queryClient.ensureQueryData(
					sheetTemplateQueryOptions(params.templateId),
				),
				location,
			),
		);
		return { title: template.name };
	},
	head: ({ loaderData }) => pageTitle(loaderData?.title),
	component: RouteComponent,
});

function RouteComponent() {
	const { templateId } = Route.useParams();
	const { from } = Route.useSearch();
	const { data: template } = useSuspenseQuery(sheetTemplateQueryOptions(templateId));
	const { data: me } = useQuery(meQueryOptions);
	const isOwner = me !== undefined && me.id === template.creator.id;
	// Held back until `me` loads, so the owner doesn't see them flash.
	const isViewer = me !== undefined && !isOwner;

	// Remount the editor when switching templates so the code draft re-seeds from
	// the newly loaded layout.
	return (
		<TemplateEditor
			key={templateId}
			templateId={templateId}
			name={template.name}
			favorited={template.favorited ?? false}
			isViewer={isViewer}
			description={template.description}
			system={template.system}
			layout={template.layout}
			versionNumber={template.version_number}
			latestVersionNumber={template.latest_version_number}
			changelog={template.changelog}
			isDraft={template.is_draft}
			removedFields={template.removed_fields}
			status={template.status}
			isOwner={isOwner}
			from={from}
		/>
	);
}

type TemplateView = "visual" | "code";

// JSON.parse only reports where it failed inside its message, in the engine's
// own format: V8 gives "at position N", Firefox "at line L column C", and
// Safari neither (null here).
function jsonErrorLocation(message: string, text: string) {
	const byPosition = message.match(/at position (\d+)/);
	if (byPosition) {
		const offset = Math.min(Number(byPosition[1]), text.length);
		const before = text.slice(0, offset);
		return {
			offset,
			line: before.split("\n").length,
			column: offset - before.lastIndexOf("\n"),
		};
	}
	const byLine = message.match(/at line (\d+) column (\d+)/);
	if (byLine) {
		const line = Number(byLine[1]);
		const column = Number(byLine[2]);
		const lineStart = text
			.split("\n")
			.slice(0, line - 1)
			.reduce((sum, l) => sum + l.length + 1, 0);
		return { offset: Math.min(lineStart + column - 1, text.length), line, column };
	}
	return null;
}

const isSameRichText = (a: JSONContent, b: JSONContent) =>
	isContentEmpty(a) ? isContentEmpty(b) : deepEqual(a, b);

function TemplateEditor({
	templateId,
	name,
	favorited,
	isViewer,
	description,
	system,
	layout,
	versionNumber,
	latestVersionNumber,
	changelog,
	isDraft,
	removedFields,
	status,
	isOwner,
	from,
}: {
	templateId: number;
	name: string;
	favorited: boolean;
	isViewer: boolean;
	description: JSONContent | null;
	system: SheetTemplate["system"];
	layout: SheetSchema | null | undefined;
	versionNumber: number | null;
	latestVersionNumber: number | null;
	changelog: JSONContent | null;
	isDraft: boolean;
	removedFields: SheetTemplate["removed_fields"];
	status: SheetTemplateStatus;
	isOwner: boolean;
	from: "library" | undefined;
}) {
	const queryClient = useQueryClient();
	const router = useRouter();
	const [view, setView] = useState<TemplateView>("visual");
	const [visualMode, setVisualMode] = useState<TemplateMode>("build");
	// Where to put the cursor when the Code tab opens from a JSON error link.
	const [codeCursor, setCodeCursor] = useState<number | undefined>(undefined);
	const [draft, setDraft] = useState(() => JSON.stringify(layout ?? {}, null, 4));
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
		layout: draft,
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
		schema = JSON.parse(draft) as SheetSchema;
	} catch (err) {
		parseError = err instanceof Error ? err.message : String(err);
	}
	const errorLocation = parseError ? jsonErrorLocation(parseError, draft) : null;
	// Held here, not in TemplateBuilder, so Preview doesn't drop the undo stack.
	const builderHistory = useBuilderHistory((schema ?? {}) as SheetSchema, (next) =>
		setDraft(serializeLayout(next)),
	);

	const hasLayout = Array.isArray(schema?.elements) && schema.elements.length > 0;
	// Valid JSON that isn't an object (`null`, `5`, `[]`) has nothing to edit.
	const isLayoutObject =
		typeof schema === "object" && schema !== null && !Array.isArray(schema);
	const malformed = findMalformed(schema);

	const openCode = () => {
		setCodeCursor(undefined);
		setView("code");
	};

	// Only a draft has a changelog to edit, and v1 has nothing to log changes
	// against.
	const showChangelog = isDraft && latestVersionNumber !== null;
	// A never-published template's draft is its only version, so there's nothing
	// to fall back to.
	const canDiscard = isOwner && isDraft && latestVersionNumber !== null;

	const blankName = !nameInput.trim();
	const isDirty =
		isOwner &&
		(nameInput !== saved.name ||
			!isSameRichText(descriptionInput, saved.description) ||
			(showChangelog && !isSameRichText(changelogInput, saved.changelog)) ||
			(parseError
				? draft !== saved.layout
				: !deepEqual(schema, JSON.parse(saved.layout))));
	const { modal: unsavedChangesModal } = useUnsavedChangesWarning(isDirty);

	const withSaving = async (action: () => Promise<void>) => {
		if (!isOwner || !schema || blankName || saving) return;
		setSaving(true);
		setSaveError(null);
		try {
			await action();
		} catch (err) {
			setSaveError(
				err instanceof ApiError
					? err.errors.map((e) => e.detail).join(" ")
					: "Something went wrong.",
			);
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
		const layoutText = JSON.stringify(updated.layout, null, 4);
		setDraft(layoutText);
		// The server trims the name.
		setNameInput(updated.name);
		setSaved({
			name: updated.name,
			description: descriptionInput,
			changelog: changelogInput,
			layout: layoutText,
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
			const layoutText = JSON.stringify(published.layout, null, 4);
			setDraft(layoutText);
			setChangelogInput(emptyContent);
			// Discarding leaves the name and description alone, so unsaved edits to
			// them stay unsaved.
			setSaved((previous) => ({
				...previous,
				changelog: emptyContent,
				layout: layoutText,
			}));
			setConfirmingDiscard(false);
			setConfirmingPublish(false);
			showFlash("Draft discarded");
		} catch (err) {
			setDiscardError(
				err instanceof ApiError
					? err.errors.map((e) => e.detail).join(" ")
					: "Something went wrong.",
			);
		} finally {
			setSaving(false);
		}
	};

	const hbMargined = useHbMargined<HTMLHeadingElement>();

	const draftLabel = `Draft of v${(latestVersionNumber ?? 0) + 1}`;
	const versionLabel = isDraft ? draftLabel : `v${versionNumber}`;

	// TODO: seed `initialValues` from the character's stored `values` once the
	// character fill route exists — this route currently just exercises the
	// renderer + value store against the template's own layout.
	return (
		<div className={styles["template-editor"]}>
			{unsavedChangesModal}
			<div style={{ marginLeft: hbMargined.margin }}>
				{from === "library" ? (
					<Link to="/characters/sheet-templates/library">Back to template library</Link>
				) : (
					<Link to="/characters/sheet-templates">Back to templates</Link>
				)}
			</div>
			<h1 className="headerbar" ref={hbMargined.ref}>
				{name}
			</h1>
			{isViewer ? (
				<ViewerControls
					templateId={templateId}
					name={name}
					favorited={favorited}
					margin={hbMargined.margin}
				/>
			) : null}

			{isDraft ? (
				<p className="banner">
					{latestVersionNumber === null
						? "You're viewing an unpublished draft. No one else can see this template until you publish it."
						: "You're viewing an unpublished draft. Other users see the latest published version."}
				</p>
			) : null}

			{isDraft && removedFields.length > 0 ? (
				<p className="banner warning-banner">
					This draft removes {removedFields.length === 1 ? "a field" : "fields"} from
					the published version: {removedFields.map((field) => field.label).join(", ")}
				</p>
			) : null}

			{system.has_logo && (
				<div className={styles["template-logo"]}>
					<img src={systemLogoUrl(system.id)} alt={system.name} title={system.name} />
				</div>
			)}

			{isOwner ? (
				<div className={`grid-layout ${styles["template-details"]}`} inert={saving}>
					<div>
						<label htmlFor="template-name" className="center-vertically">
							Name
						</label>
						<div>
							<input
								id="template-name"
								name="template_name"
								type="text"
								value={nameInput}
								onChange={(e) => setNameInput(e.target.value)}
								aria-invalid={blankName}
								aria-describedby={blankName ? "template-name-error" : undefined}
							/>
							{blankName ? (
								<div id="template-name-error" className="error" role="alert">
									Name is required.
								</div>
							) : null}
						</div>
					</div>
					<div>
						<label
							id="template-description-label"
							htmlFor="template-description"
							className="push-down"
						>
							Description
						</label>
						<Editor
							id="template-description"
							ariaLabelledBy="template-description-label"
							value={descriptionInput}
							onChange={setDescriptionInput}
						/>
					</div>
					{latestVersionNumber !== null &&
					(status === "private" || status === "public") ? (
						<LibraryListing templateId={templateId} isPublic={status === "public"} />
					) : null}
					{showChangelog ? (
						<div>
							<label
								id="template-changelog-label"
								htmlFor="template-changelog"
								className="push-down"
							>
								Change Log
							</label>
							<Editor
								id="template-changelog"
								ariaLabelledBy="template-changelog-label"
								value={changelogInput}
								onChange={setChangelogInput}
							/>
						</div>
					) : null}
				</div>
			) : description && !isContentEmpty(description) ? (
				<TiptapContent
					content={description}
					className={styles["template-description"]}
				/>
			) : null}

			<div className={styles["template-version"]}>
				Current Version: {versionLabel}
				<TemplateStatusBadge status={status} />
				{/* Nothing is logged until the first publish. */}
				{latestVersionNumber !== null ? (
					<>
						{" "}
						(
						<Link
							to="/characters/sheet-templates/$templateId/changelog"
							params={{ templateId }}
						>
							Change log
						</Link>
						)
					</>
				) : null}
				{isOwner ? (
					<div className={styles["authoring-help"]}>
						New to building templates?{" "}
						<Link to="/characters/sheet-templates/docs" target="_blank" rel="noopener">
							Read the Template Authoring Guide
						</Link>{" "}
						(opens in a new tab, so your edits stay put).
					</div>
				) : null}
				{canDiscard ? (
					<>
						<div>
							<button
								type="button"
								className={styles["link-button"]}
								aria-expanded={confirmingDiscard}
								aria-controls="discard-draft-confirm"
								onClick={() => {
									setDiscardError(null);
									setConfirmingDiscard(true);
								}}
							>
								Discard Draft
							</button>
						</div>
						<SlideConfirm
							id="discard-draft-confirm"
							open={confirmingDiscard}
							disabled={saving}
							error={discardError}
							onConfirm={handleDiscard}
							onCancel={() => setConfirmingDiscard(false)}
						>
							<p>
								Discarding this draft will delete all changes and cannot be restored.
							</p>
						</SlideConfirm>
					</>
				) : null}
			</div>

			<div className={clsx("controls-container", styles["controls"])}>
				{isOwner && (
					<>
						<button
							type="button"
							className="skew-btn"
							onClick={handleSave}
							disabled={saving || !schema || blankName}
						>
							Save
						</button>
						{isDraft ? (
							<button
								type="button"
								className="skew-btn"
								onClick={() => handlePublish()}
								disabled={saving || !schema || blankName}
								aria-expanded={confirmingPublish}
								aria-controls="publish-confirm"
							>
								Publish
							</button>
						) : (
							// Saving never edits a published version: layout
							// changes start a new draft on top of it.
							<span className={styles["save-hint"]}>
								Layout changes save as a {draftLabel}.
							</span>
						)}
						<FadeOut active={flashing} className={styles["save-indicator"]}>
							{flashMessage}
						</FadeOut>
						{saveError ? (
							<span className="error" role="alert">
								{saveError}
							</span>
						) : null}
					</>
				)}
				<div className="trapezoid">
					<button
						type="button"
						className={view === "visual" ? "current" : undefined}
						onClick={() => setView("visual")}
					>
						Visual
					</button>
					<button
						type="button"
						className={view === "code" ? "current" : undefined}
						onClick={openCode}
					>
						Code
					</button>
				</div>
			</div>

			{isOwner && isDraft ? (
				<SlideConfirm
					id="publish-confirm"
					open={confirmingPublish}
					className={styles["publish-confirm"]}
					disabled={saving}
					// Errors land in the save bar just above.
					error={null}
					onConfirm={() =>
						handlePublish(new Set(fieldsToConfirm.map((field) => field.id)))
					}
					onCancel={() => setConfirmingPublish(false)}
				>
					<p>
						Publishing will remove{" "}
						{fieldsToConfirm.length === 1 ? "this field" : "these fields"}:{" "}
						{fieldsToConfirm.map((field) => field.label).join(", ")}. Characters moved
						to the new version will lose their values in{" "}
						{fieldsToConfirm.length === 1 ? "it" : "them"}.
					</p>
				</SlideConfirm>
			) : null}

			{view === "visual" ? (
				<div className={styles["visual-display"]} inert={saving}>
					{parseError ? (
						<p className="error">
							JSON Error:{" "}
							{errorLocation ? (
								<button
									type="button"
									className={styles["error-link"]}
									onClick={() => {
										setCodeCursor(errorLocation.offset);
										setView("code");
									}}
								>
									Line {errorLocation.line}, Position {errorLocation.column}
								</button>
							) : (
								parseError
							)}
						</p>
					) : isOwner && !isLayoutObject ? (
						<p className="error">
							The layout isn't a JSON object. Fix it in the Code tab.
						</p>
					) : isOwner && malformed ? (
						<p className="error">
							The layout has a problem at {malformed.path}: it should be{" "}
							{malformed.expected === "list" ? "a list" : "an object"}. Fix it in the
							Code tab.
						</p>
					) : isOwner ? (
						<>
							<ModeToggle mode={visualMode} onChange={setVisualMode} />
							{visualMode === "build" ? (
								<TemplateBuilder
									schema={schema ?? {}}
									onOpenCode={openCode}
									history={builderHistory}
									isLocked={saving}
								/>
							) : hasLayout ? (
								<SheetValuesProvider mode="edit">
									<SheetFillForm schema={schema as SheetSchema} />
								</SheetValuesProvider>
							) : (
								<p>This template doesn't have a layout yet.</p>
							)}
						</>
					) : hasLayout ? (
						<SheetValuesProvider mode="edit">
							<SheetFillForm schema={schema as SheetSchema} />
						</SheetValuesProvider>
					) : (
						<p>This template doesn't have a layout yet.</p>
					)}
				</div>
			) : (
				<div className={styles["code-display"]} inert={saving}>
					<Suspense fallback={<LoadingSpinner />}>
						<JsonEditor
							value={draft}
							onChange={setDraft}
							readOnly={!isOwner}
							initialCursor={codeCursor}
							className={styles["json-editor"]}
						/>
					</Suspense>
				</div>
			)}
		</div>
	);
}

function LibraryListing({
	templateId,
	isPublic,
}: {
	templateId: number;
	isPublic: boolean;
}) {
	const queryClient = useQueryClient();
	const mutation = useMutation({
		mutationFn: (listed: boolean) =>
			updateSheetTemplateStatus(templateId, listed ? "public" : "private"),
		onSuccess: (updated) => {
			queryClient.setQueryData(sheetTemplateQueryOptions(templateId).queryKey, updated);
			queryClient.invalidateQueries({ queryKey: ["sheetTemplates"] });
		},
	});

	return (
		<div>
			<span aria-hidden="true" />
			<div className={styles["library-listing"]}>
				<Checkbox
					id="sheet-public"
					name="sheet_public"
					checked={isPublic}
					onChange={(listed) => mutation.mutate(listed)}
					disabled={mutation.isPending}
				/>
				<label htmlFor="sheet-public">List in the public library</label>
				{mutation.error ? (
					<div className="error" role="alert">
						{mutation.error instanceof ApiError
							? mutation.error.errors.map((err) => err.detail).join(" ")
							: "Something went wrong. Please try again."}
					</div>
				) : null}
			</div>
		</div>
	);
}

function ViewerControls({
	templateId,
	name,
	favorited,
	margin,
}: {
	templateId: number;
	name: string;
	favorited: boolean;
	margin: number | undefined;
}) {
	const queryClient = useQueryClient();
	const navigate = useNavigate();

	const createMutation = useMutation({
		mutationFn: () =>
			createCharacter({
				label: `${name} Character`,
				sheet_template_id: templateId,
				type: "pc",
			}),
		onSuccess: ({ id }) => {
			queryClient.invalidateQueries({ queryKey: ["characters"] });
			navigate({ to: "/characters/$characterId/edit", params: { characterId: id } });
		},
	});
	const favoriteMutation = useMutation({
		mutationFn: () => toggleSheetTemplateFavorite(templateId),
		onSuccess: ({ favorited }) => {
			queryClient.setQueryData(
				sheetTemplateQueryOptions(templateId).queryKey,
				(old) => old && { ...old, favorited },
			);
			// "My templates" lists favorited templates alongside your own.
			queryClient.invalidateQueries({ queryKey: ["sheetTemplates"] });
		},
	});
	const copyMutation = useMutation({
		mutationFn: () => copySheetTemplate(templateId),
		onSuccess: ({ id }) => {
			queryClient.invalidateQueries({ queryKey: ["sheetTemplates"] });
			navigate({
				to: "/characters/sheet-templates/$templateId",
				params: { templateId: id },
			});
		},
	});
	const error = createMutation.error ?? favoriteMutation.error ?? copyMutation.error;

	return (
		<>
			<div className={clsx("controls-container", styles["top-links"])}>
				<div
					className="trapezoid red-trapezoid upside-down"
					style={{ marginRight: margin }}
				>
					<button
						type="button"
						onClick={() => createMutation.mutate()}
						disabled={createMutation.isPending}
					>
						Create Character
					</button>
					<button
						type="button"
						onClick={() => copyMutation.mutate()}
						disabled={copyMutation.isPending}
					>
						Copy Template
					</button>
					<button
						type="button"
						onClick={() => favoriteMutation.mutate()}
						disabled={favoriteMutation.isPending}
						aria-pressed={favorited}
					>
						<img
							src={`/images/icons/bookmark_${favorited ? "on" : "off"}.png`}
							title={favorited ? "Unfavorite Template" : "Favorite Template"}
							alt={favorited ? "Unfavorite Template" : "Favorite Template"}
						/>
					</button>
				</div>
			</div>
			{error ? (
				<p className="banner error-banner">
					{error instanceof ApiError
						? error.errors.map((err) => err.detail).join(" ")
						: "Something went wrong. Please try again."}
				</p>
			) : null}
		</>
	);
}

function SheetFillForm({ schema }: { schema: SheetSchema }) {
	const store = useSheetStore();

	return (
		<form
			onSubmit={(e) => {
				e.preventDefault();
				// TODO: POST the snapshot to the character save endpoint once it exists.
				console.log("sheet values", store.snapshot());
			}}
		>
			<SheetRenderer schema={schema} />
		</form>
	);
}

// A confirmation that slides open beneath whatever triggers it. Closed, it's
// `inert`, so its buttons drop out of the tab order while hidden.
function SlideConfirm({
	id,
	open,
	className,
	disabled,
	error,
	onConfirm,
	onCancel,
	children,
}: {
	id: string;
	open: boolean;
	className?: string;
	disabled: boolean;
	error: string | null;
	onConfirm: () => void;
	onCancel: () => void;
	children: ReactNode;
}) {
	return (
		<div
			id={id}
			className={`${styles["confirm"]}${className ? ` ${className}` : ""}`}
			data-open={open}
			inert={!open}
		>
			<div className={styles["confirm-inner"]}>
				<div className={styles["confirm-box"]}>
					{children}
					<div className={styles["confirm-actions"]}>
						<button
							type="button"
							className="skew-btn"
							onClick={onConfirm}
							disabled={disabled}
						>
							Confirm
						</button>
						<button
							type="button"
							className="skew-btn"
							onClick={onCancel}
							disabled={disabled}
						>
							Cancel
						</button>
						{error ? (
							<span className="error" role="alert">
								{error}
							</span>
						) : null}
					</div>
				</div>
			</div>
		</div>
	);
}
