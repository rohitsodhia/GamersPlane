import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import type { JSONContent } from "@tiptap/core";
import clsx from "clsx";
import { lazy, Suspense, useState } from "react";
import Editor, { isContentEmpty } from "#/components/Editor";
import { FadeOut } from "#/components/FadeOut";
import LoadingSpinner from "#/components/LoadingSpinner";
import { TemplateStatusBadge } from "#/components/TemplateStatusBadge";
import { TiptapContent } from "#/components/TiptapContent";
import { systemLogoUrl } from "#/lib/logos";
import { useHbMargined } from "#/lib/use-hb-margined";
import { useUnsavedChangesWarning } from "#/lib/use-unsaved-changes-warning";
import { systemListsQueryOptions } from "#/queries/autocomplete";
import type { SheetTemplate, SheetTemplateStatus } from "#/queries/sheetTemplate";
import { ModeToggle } from "../-builder/ModeToggle";
import { findMalformed } from "../-builder/malformed";
import type { TemplateMode } from "../-builder/modes";
import { TemplateBuilder } from "../-builder/TemplateBuilder";
import { serializeLayout, useBuilderHistory } from "../-builder/use-builder-history";
import { SheetRenderer } from "../-components/SheetRenderer";
import { SheetValuesProvider } from "../-components/sheet-values";
import type { SheetSchema } from "../-components/types";
import { jsonErrorLocation } from "./-json-error-location";
import { LibraryListing } from "./-library-listing";
import { draftWarning, publishWarning } from "./-removed-fields-text";
import { SlideConfirm } from "./-slide-confirm";
import styles from "./-template-editor.module.css";
import { useTemplateDraft } from "./-use-template-draft";
import { ViewerControls } from "./-viewer-controls";

// CodeMirror is heavy and only needed on the Code tab.
const JsonEditor = lazy(() => import("#/components/JsonEditor"));

type TemplateView = "visual" | "code";

export function TemplateEditor({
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
	const [view, setView] = useState<TemplateView>("visual");
	const [visualMode, setVisualMode] = useState<TemplateMode>("build");
	// Where to put the cursor when the Code tab opens from a JSON error link.
	const [codeCursor, setCodeCursor] = useState<number | undefined>(undefined);
	const {
		inputs,
		schema,
		parseError,
		blankName,
		showChangelog,
		isDirty,
		saving,
		saveError,
		flashing,
		flashMessage,
		save,
		publish,
		discard,
	} = useTemplateDraft({
		templateId,
		name,
		description,
		layout,
		changelog,
		isDraft,
		latestVersionNumber,
		isOwner,
	});
	const { modal: unsavedChangesModal } = useUnsavedChangesWarning(isDirty);
	const errorLocation = parseError
		? jsonErrorLocation(parseError, inputs.layoutText)
		: null;
	// Held here, not in TemplateBuilder, so Preview doesn't drop the undo stack.
	const builderHistory = useBuilderHistory((schema ?? {}) as SheetSchema, (next) =>
		inputs.setLayoutText(serializeLayout(next)),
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

	// A never-published template's draft is its only version, so there's nothing
	// to fall back to.
	const canDiscard = isOwner && isDraft && latestVersionNumber !== null;

	const hbMargined = useHbMargined<HTMLHeadingElement>();

	// Left undefined while loading or on failure, when no list can be called missing.
	const { data: systemLists } = useQuery({
		...systemListsQueryOptions(system.id),
		enabled: isOwner,
	});

	const draftLabel = `Draft of v${(latestVersionNumber ?? 0) + 1}`;
	const versionLabel = isDraft ? draftLabel : `v${versionNumber}`;

	const preview = hasLayout ? (
		<SheetValuesProvider mode="edit" systemId={system.id}>
			<SheetRenderer schema={schema as SheetSchema} />
		</SheetValuesProvider>
	) : (
		<p>This template doesn't have a layout yet.</p>
	);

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
				<p className="banner warning-banner">{draftWarning(removedFields)}</p>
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
								value={inputs.name}
								onChange={(e) => inputs.setName(e.target.value)}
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
							value={inputs.description}
							onChange={inputs.setDescription}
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
								value={inputs.changelog}
								onChange={inputs.setChangelog}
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
								aria-expanded={discard.confirming}
								aria-controls="discard-draft-confirm"
								onClick={discard.request}
							>
								Discard Draft
							</button>
						</div>
						<SlideConfirm
							id="discard-draft-confirm"
							open={discard.confirming}
							disabled={saving}
							error={discard.error}
							onConfirm={discard.confirm}
							onCancel={discard.cancel}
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
							onClick={save}
							disabled={saving || !schema || blankName}
						>
							Save
						</button>
						{isDraft ? (
							<button
								type="button"
								className="skew-btn"
								onClick={publish.request}
								disabled={saving || !schema || blankName}
								aria-expanded={publish.confirming}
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
					open={publish.confirming}
					boxClassName={styles["publish-confirm"]}
					disabled={saving}
					// Errors land in the save bar just above.
					error={null}
					onConfirm={publish.confirm}
					onCancel={publish.cancel}
				>
					<p>{publishWarning(publish.fieldsToConfirm)}</p>
				</SlideConfirm>
			) : null}

			{view === "visual" ? (
				<div inert={saving}>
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
									systemLists={systemLists}
								/>
							) : (
								preview
							)}
						</>
					) : (
						preview
					)}
				</div>
			) : (
				<div className={styles["code-display"]} inert={saving}>
					<Suspense fallback={<LoadingSpinner />}>
						<JsonEditor
							value={inputs.layoutText}
							onChange={inputs.setLayoutText}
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
