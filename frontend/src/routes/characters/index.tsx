import { useForm } from "@tanstack/react-form";
import {
	useMutation,
	useQuery,
	useQueryClient,
	useSuspenseQuery,
} from "@tanstack/react-query";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { type CSSProperties, useState } from "react";
import { z } from "zod";
import { ComboBox } from "#/components/ComboBox";
import { ConfirmDeleteButton } from "#/components/ConfirmDeleteButton";
import { FavoriteStar } from "#/components/FavoriteStar";
import { FilterableListBox } from "#/components/FilterableListBox";
import {
	ListFilters,
	singleSystemFilterSearchSchema,
	typeFilterSearchSchema,
} from "#/components/ListFilters";
import { ListResults } from "#/components/ListResults";
import { RowList, RowListItem, rowLinksClassName } from "#/components/RowList";
import { Select } from "#/components/Select";
import { ApiError } from "#/lib/api";
import { redirectToLoginOnAuthFailure, requireAuth } from "#/lib/auth-route";
import { removeFromCachedLists } from "#/lib/cached-lists";
import { errorText } from "#/lib/error-text";
import { pageTitle } from "#/lib/page-title";
import { useHbMargined } from "#/lib/use-hb-margined";
import {
	type CharacterType,
	createCharacter,
	deleteCharacter,
	type GetCharactersResponse,
	myCharactersQueryOptions,
	toggleCharacterFavorite,
	toggleCharacterLibrary,
} from "#/queries/character";
import { meQueryOptions } from "#/queries/me";
import {
	mySheetTemplateSystemsQueryOptions,
	mySheetTemplatesQueryOptions,
} from "#/queries/sheetTemplate";
import { systemsQueryOptions } from "#/queries/systems";
import styles from "./list-page.module.css";

export const Route = createFileRoute("/characters/")({
	head: () => pageTitle("My Characters"),
	beforeLoad: requireAuth,
	validateSearch: singleSystemFilterSearchSchema
		.extend(typeFilterSearchSchema.shape)
		.extend({
			page: z.number().optional(),
		}),
	// The list is not fetched here: with defaultPendingMs: 0, any loader run (even
	// from cache) paints the full-page pendingComponent, and loaderDeps on
	// page/search would re-run it on every debounced keystroke. CharacterList's own
	// useQuery handles later fetches.
	loader: ({ context, location }) => {
		// The systems list feeds ListFilters' system filter.
		return redirectToLoginOnAuthFailure(
			Promise.all([
				context.queryClient.ensureQueryData(mySheetTemplateSystemsQueryOptions),
				context.queryClient.ensureQueryData(systemsQueryOptions({ basic: true })),
			]),
			location,
		);
	},
	component: RouteComponent,
});

const TYPE_OPTIONS: { id: CharacterType; name: string }[] = [
	{ id: "pc", name: "PC" },
	{ id: "npc", name: "NPC" },
];

function RouteComponent() {
	const hbMarginedH1 = useHbMargined<HTMLHeadingElement>();
	const hbMarginedH2 = useHbMargined<HTMLHeadingElement>();
	const { data: systems } = useSuspenseQuery(mySheetTemplateSystemsQueryOptions);
	const { data: me } = useQuery(meQueryOptions);

	const [selectedSystem, setSelectedSystem] = useState<string | null>(null);
	const templatesQuery = useQuery({
		...mySheetTemplatesQueryOptions(selectedSystem ?? ""),
		enabled: selectedSystem !== null,
	});
	const templates = selectedSystem === null ? [] : (templatesQuery.data ?? []);
	const templatesEmptyState =
		selectedSystem === null
			? "Pick a system first"
			: templatesQuery.isError
				? "Couldn't load templates"
				: templatesQuery.isPending
					? "Loading…"
					: "No templates";
	const [submitErrors, setSubmitErrors] = useState<string[]>([]);
	const [createdId, setCreatedId] = useState<number | null>(null);

	const queryClient = useQueryClient();
	const mutation = useMutation({
		mutationFn: createCharacter,
		onSuccess: () => {
			queryClient.invalidateQueries({ queryKey: ["characters", "mine"] });
		},
	});

	const navigate = useNavigate();

	const form = useForm({
		defaultValues: {
			label: "",
			sheetTemplateId: "",
			type: "pc" as CharacterType,
		},
		onSubmit: async ({ value }) => {
			setSubmitErrors([]);
			setCreatedId(null);
			try {
				const result = await mutation.mutateAsync({
					label: value.label,
					sheet_template_id: Number(value.sheetTemplateId),
					type: value.type,
				});
				navigate({
					to: "/characters/$characterId",
					params: { characterId: result.id },
				});
			} catch (exception) {
				setSubmitErrors(
					exception instanceof ApiError
						? exception.errors.map((e) => e.detail)
						: ["Something went wrong. Please try again."],
				);
			}
		},
	});

	const handleSystemChange = (systemId: string | null) => {
		setSelectedSystem(systemId);
		// A template is in exactly one system, so any system change drops the picked
		// template. Skip touched/validate so the "pick a template" error doesn't fire before
		// the user acts; it still surfaces on submit.
		form.setFieldValue("sheetTemplateId", "", {
			dontUpdateMeta: true,
			dontValidate: true,
		});
	};

	return (
		<div className={styles["list-page"]}>
			<h1 className="headerbar" ref={hbMarginedH1.ref}>
				My Characters
			</h1>

			<div
				className="hb-margined"
				style={{ "--hb-margin": `${hbMarginedH1.margin}px` } as CSSProperties}
			>
				<CharacterList />
			</div>

			<div className={styles["bottom-links"]}>
				<Link to="/characters/library" className="skew-btn">
					Character Library
				</Link>
			</div>

			<h2 className="headerbar" ref={hbMarginedH2.ref}>
				New Character
			</h2>
			<div
				className="hb-margined"
				style={{ "--hb-margin": `${hbMarginedH2.margin}px` } as CSSProperties}
			>
				{submitErrors.length > 0 && (
					<div className="banner error-banner" role="alert">
						<ul>
							{submitErrors.map((error) => (
								<li key={error}>{error}</li>
							))}
						</ul>
					</div>
				)}
				{createdId !== null && <div className="banner">Character created.</div>}
				<form
					onSubmit={(e) => {
						e.preventDefault();
						form.handleSubmit();
					}}
					className="grid-layout"
				>
					<form.Field
						name="label"
						validators={{
							onBlur: ({ value }) => (value.trim() ? undefined : "Label is required."),
						}}
					>
						{(field) => (
							<div>
								<label htmlFor={field.name} className="center-vertically">
									Label
								</label>
								<div>
									<input
										id={field.name}
										name={field.name}
										type="text"
										value={field.state.value}
										onBlur={field.handleBlur}
										onChange={(e) => field.handleChange(e.target.value)}
									/>
									{field.state.meta.errors[0] && (
										<div className="error" role="alert">
											{field.state.meta.errors[0]}
										</div>
									)}
								</div>
							</div>
						)}
					</form.Field>

					<form.Field name="type">
						{(field) => (
							<div>
								<label
									htmlFor="character-type"
									id="character-type-label"
									className="center-vertically"
								>
									Type
								</label>
								<Select
									id="character-type"
									name={field.name}
									ariaLabelledBy="character-type-label"
									items={TYPE_OPTIONS}
									getId={(option) => option.id}
									getLabel={(option) => option.name}
									selectedId={field.state.value}
									onChange={(id) => field.handleChange(id as CharacterType)}
								/>
							</div>
						)}
					</form.Field>

					<div>
						<label htmlFor="character-system" className="center-vertically">
							System
						</label>
						<div>
							<ComboBox
								id="character-system"
								name="character_system"
								items={systems}
								getId={(system) => system.id}
								getLabel={(system) => system.name}
								placeholder="Search systems"
								selectedId={selectedSystem}
								onChange={(id) => {
									if (id !== selectedSystem) handleSystemChange(id);
								}}
							/>
						</div>
					</div>

					<form.Field
						name="sheetTemplateId"
						validators={{
							onChange: ({ value }) =>
								value ? undefined : "You must pick a template.",
							onSubmit: ({ value }) =>
								value ? undefined : "You must pick a template.",
						}}
					>
						{(field) => (
							<div>
								<label htmlFor="template-filter" className="center-vertically">
									Templates
								</label>
								<div>
									<FilterableListBox
										id="template-filter"
										label="Templates"
										hideLabel
										placeholder="Filter templates"
										items={templates}
										getId={(template) => String(template.id)}
										getLabel={(template) => template.name}
										// Favorited templates from other creators sit among your own.
										getClassName={(template) =>
											me !== undefined && template.creator.id !== me.id
												? styles["others-template"]
												: undefined
										}
										getSuffix={(template) =>
											template.favorited ? <FavoriteStar /> : null
										}
										selectedId={field.state.value || null}
										onChange={(id) => field.handleChange(id ?? "")}
										emptyState={templatesEmptyState}
										isDisabled={selectedSystem === null}
										maxVisibleItems={5}
									/>
									{field.state.meta.errors[0] && (
										<div className="error" role="alert">
											{field.state.meta.errors[0]}
										</div>
									)}
									<Link
										to="/characters/sheet-templates"
										className={styles["more-templates-link"]}
									>
										Search for more templates
									</Link>
								</div>
							</div>
						)}
					</form.Field>

					<div className="is-container"></div>
					<form.Subscribe selector={(state) => state.canSubmit}>
						{(canSubmit) => (
							<div className="is-container">
								<button
									type="submit"
									className="skew-btn"
									disabled={!canSubmit || mutation.isPending}
								>
									Create
								</button>
							</div>
						)}
					</form.Subscribe>
				</form>
			</div>
		</div>
	);
}

function CharacterList() {
	const {
		page: urlPage,
		search: urlSearch,
		type: urlType,
		system_id: urlSystemId,
	} = Route.useSearch();
	const page = urlPage ?? 1;
	const { data: me } = useQuery(meQueryOptions);

	// useQuery, not useSuspenseQuery: suspending on each key change would hand
	// rendering to the full-page pendingComponent.
	const { data, isFetching, isError } = useQuery(
		myCharactersQueryOptions({
			search: urlSearch,
			type: urlType,
			systems: urlSystemId ? [urlSystemId] : undefined,
			page,
		}),
	);
	// A failed (re)fetch leaves react-query holding the last successful data;
	// don't render it as if it were current.
	const shown = isError ? undefined : data;
	const characters = shown?.characters ?? [];

	// Flip in_library in the cached lists in place rather than invalidating: a
	// refetch sets isFetching, which would swap the whole list for the spinner.
	const queryClient = useQueryClient();
	const [actionError, setActionError] = useState<string | null>(null);
	const reportsError = {
		onMutate: () => setActionError(null),
		onError: (error: unknown) => setActionError(errorText(error)),
	};
	const toggleLibraryMutation = useMutation({
		...reportsError,
		mutationFn: toggleCharacterLibrary,
		onSuccess: (_data, characterId) => {
			queryClient.setQueriesData<GetCharactersResponse>(
				{ queryKey: ["characters", "mine"] },
				(old) =>
					old && {
						...old,
						characters: old.characters.map((character) =>
							character.id === characterId
								? { ...character, in_library: !character.in_library }
								: character,
						),
					},
			);
			queryClient.invalidateQueries({ queryKey: ["character", characterId] });
		},
	});

	// Unfavoriting removes the row (and shifts pagination), so refetch the list;
	// the library's cached favorited flags are stale too.
	const unfavoriteMutation = useMutation({
		...reportsError,
		mutationFn: toggleCharacterFavorite,
		onSuccess: () => {
			queryClient.invalidateQueries({ queryKey: ["characters", "mine"] });
			queryClient.invalidateQueries({ queryKey: ["characters", "library"] });
		},
	});

	// Also discard the single-character query so a stale copy isn't served.
	const deleteMutation = useMutation({
		...reportsError,
		mutationFn: deleteCharacter,
		onSuccess: (_data, characterId) => {
			removeFromCachedLists(
				queryClient,
				["characters", "mine"],
				"characters",
				characterId,
			);
			queryClient.removeQueries({ queryKey: ["character", characterId] });
		},
	});

	return (
		<div className={styles["results"]}>
			<ListFilters filters={["search", "system", "type"]} idPrefix="characters" />

			{actionError !== null && (
				<div className="banner error-banner sticky-banner" role="alert">
					{actionError}
				</div>
			)}

			<ListResults
				isFetching={isFetching}
				isError={isError}
				hasResults={characters.length > 0}
				total={shown?.total ?? 0}
				page={page}
				errorMessage="Could not load your characters. Please try again."
				emptyMessage={
					urlSearch || urlType || urlSystemId
						? "No characters match your filters."
						: "You have no characters yet."
				}
			>
				<RowList columns="1fr auto auto auto">
					{characters.map((character) => {
						const favoritedOnly = me !== undefined && character.user.id !== me.id;
						return (
							<RowListItem key={character.id} favorited={favoritedOnly}>
								<div>
									<Link
										to="/characters/$characterId"
										params={{ characterId: character.id }}
									>
										{character.label}
									</Link>
									{character.favorited && <FavoriteStar />}
								</div>
								<div className={styles["char-type"]}>
									{character.type.toLocaleUpperCase()}
								</div>
								<div>{character.sheet_template.system.name}</div>
								{favoritedOnly ? (
									<div className={rowLinksClassName}>
										<button
											type="button"
											disabled={
												unfavoriteMutation.isPending &&
												unfavoriteMutation.variables === character.id
											}
											onClick={() => unfavoriteMutation.mutate(character.id)}
										>
											<img src="/images/icons/bookmark_on.png" alt="Favorited" />
										</button>
									</div>
								) : (
									<div className={rowLinksClassName}>
										<button
											type="button"
											disabled={toggleLibraryMutation.isPending}
											onClick={() => toggleLibraryMutation.mutate(character.id)}
										>
											{character.in_library ? (
												<img
													src="/images/icons/library_on.png"
													alt="Remove from library"
												/>
											) : (
												<img src="/images/icons/library_off.png" alt="Add to Library" />
											)}
										</button>
										<ConfirmDeleteButton
											label="Delete Character"
											message="Deleting this character will remove it from the character library, if added. It will also be removed from any game it's currently in."
											isDisabled={deleteMutation.isPending}
											onConfirm={() => deleteMutation.mutate(character.id)}
										/>
									</div>
								)}
							</RowListItem>
						);
					})}
				</RowList>
			</ListResults>
		</div>
	);
}
