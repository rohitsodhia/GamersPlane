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
import { ListFilters, singleSystemFilterSearchSchema } from "#/components/ListFilters";
import { ListResults } from "#/components/ListResults";
import { RowList, RowListItem, rowLinksClassName } from "#/components/RowList";
import { TemplateStatusBadge } from "#/components/TemplateStatusBadge";
import { ApiError } from "#/lib/api";
import { requireAuth } from "#/lib/auth-route";
import { removeFromCachedLists } from "#/lib/cached-lists";
import { errorText } from "#/lib/error-text";
import { pageTitle } from "#/lib/page-title";
import { useHbMargined } from "#/lib/use-hb-margined";
import { meQueryOptions } from "#/queries/me";
import {
	createSheetTemplate,
	deleteSheetTemplate,
	mySheetTemplatesListQueryOptions,
	toggleSheetTemplateFavorite,
} from "#/queries/sheetTemplate";
import { type BasicSystem, systemsQueryOptions } from "#/queries/systems";
import styles from "../list-page.module.css";

export const Route = createFileRoute("/characters/sheet-templates/")({
	head: () => pageTitle("My Character Sheet Templates"),
	beforeLoad: requireAuth,
	validateSearch: singleSystemFilterSearchSchema.extend({
		page: z.number().optional(),
	}),
	// As in /characters: no loaderDeps and the list isn't fetched here, so
	// search/page changes never re-run the loader (which would flash the
	// router's pending component). TemplateList's own useQuery handles them.
	loader: async ({ context }) => {
		await context.queryClient.ensureQueryData(systemsQueryOptions({ basic: true }));
	},
	component: RouteComponent,
});

function RouteComponent() {
	const hbMarginedH1 = useHbMargined<HTMLHeadingElement>();
	const hbMarginedH2 = useHbMargined<HTMLHeadingElement>();
	const navigate = useNavigate();
	const { data: systems } = useSuspenseQuery(systemsQueryOptions({ basic: true }));
	const mutation = useMutation({ mutationFn: createSheetTemplate });
	const [submitErrors, setSubmitErrors] = useState<string[]>([]);

	const form = useForm({
		defaultValues: {
			name: "",
			systemId: "",
		},
		onSubmit: async ({ value }) => {
			setSubmitErrors([]);
			try {
				const result = await mutation.mutateAsync({
					name: value.name,
					system_id: value.systemId,
				});
				navigate({
					to: "/characters/sheet-templates/$templateId",
					params: { templateId: result.id },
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

	return (
		<div className={styles["list-page"]}>
			<h1 className="headerbar" ref={hbMarginedH1.ref}>
				My Character Sheet Templates
			</h1>

			<div
				className="hb-margined"
				style={{ "--hb-margin": `${hbMarginedH1.margin}px` } as CSSProperties}
			>
				<TemplateList />
			</div>

			<div className={styles["bottom-links"]}>
				<Link to="/characters/sheet-templates/library" className="skew-btn">
					Template Library
				</Link>
			</div>

			<h2 className="headerbar" ref={hbMarginedH2.ref}>
				New Template
			</h2>
			<div className={styles["btn-wrapper"]}>
				<Link to="/characters/sheet-templates/docs" className="skew-btn">
					Authoring Guide
				</Link>
			</div>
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
				<form
					onSubmit={(e) => {
						e.preventDefault();
						form.handleSubmit();
					}}
					className="grid-layout"
				>
					<form.Field
						name="name"
						validators={{
							onBlur: ({ value }) => (value.trim() ? undefined : "Name is required."),
						}}
					>
						{(field) => (
							<div>
								<label htmlFor={field.name} className="center-vertically">
									Name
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

					<form.Field
						name="systemId"
						validators={{
							onChange: ({ value }) => (value ? undefined : "You must pick a system."),
						}}
					>
						{(field) => (
							<div>
								<label htmlFor="system-combo" className="center-vertically">
									System
								</label>
								<div>
									<ComboBox
										id="system-combo"
										name="system_search"
										items={systems}
										getId={(system: BasicSystem) => system.id}
										getLabel={(system: BasicSystem) => system.name}
										placeholder="Search systems"
										selectedId={field.state.value || null}
										onChange={(id) => field.handleChange(id ?? "")}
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

function TemplateList() {
	const {
		page: urlPage,
		search: urlSearch,
		system_id: urlSystemId,
	} = Route.useSearch();
	const page = urlPage ?? 1;
	const { data: me } = useQuery(meQueryOptions);

	const { data, isFetching, isError } = useQuery(
		mySheetTemplatesListQueryOptions({
			search: urlSearch,
			system_id: urlSystemId,
			page,
		}),
	);
	// A failed (re)fetch leaves react-query holding the last successful data;
	// don't render it as if it were current.
	const shown = isError ? undefined : data;
	const templates = shown?.sheet_templates ?? [];

	// Also discard the single-template query so a stale copy isn't served, and
	// invalidate the unfiltered list behind the New Character picker so it stops
	// offering the deleted template.
	const queryClient = useQueryClient();
	const [actionError, setActionError] = useState<string | null>(null);
	const reportsError = {
		onMutate: () => setActionError(null),
		onError: (error: unknown) => setActionError(errorText(error)),
	};
	const deleteMutation = useMutation({
		...reportsError,
		mutationFn: deleteSheetTemplate,
		onSuccess: (_data, templateId) => {
			removeFromCachedLists(
				queryClient,
				["sheetTemplates", "mine"],
				"sheet_templates",
				templateId,
			);
			queryClient.removeQueries({ queryKey: ["sheetTemplate", templateId] });
			queryClient.invalidateQueries({ queryKey: ["sheetTemplates", "my"] });
		},
	});

	// Unfavoriting removes the row (and shifts pagination), so refetch the
	// list; the unfiltered "my" list and the library's favorited flags are
	// stale too.
	const unfavoriteMutation = useMutation({
		...reportsError,
		mutationFn: toggleSheetTemplateFavorite,
		onSuccess: () => {
			queryClient.invalidateQueries({ queryKey: ["sheetTemplates", "mine"] });
			queryClient.invalidateQueries({ queryKey: ["sheetTemplates", "my"] });
			queryClient.invalidateQueries({ queryKey: ["sheetTemplates", "library"] });
		},
	});

	return (
		<div className={styles["results"]}>
			<ListFilters filters={["search", "system"]} idPrefix="templates" />

			{actionError !== null && (
				<div className="banner error-banner sticky-banner" role="alert">
					{actionError}
				</div>
			)}

			<ListResults
				isFetching={isFetching}
				isError={isError}
				hasResults={templates.length > 0}
				total={shown?.total ?? 0}
				page={page}
				errorMessage="Could not load your templates. Please try again."
				emptyMessage={
					urlSearch || urlSystemId
						? "No templates match your filters."
						: "You have no templates yet."
				}
			>
				<RowList columns="1fr auto auto">
					{templates.map((template) => {
						const favoritedOnly = me !== undefined && template.creator.id !== me.id;
						return (
							<RowListItem key={template.id} favorited={favoritedOnly}>
								<div>
									<Link
										to="/characters/sheet-templates/$templateId"
										params={{ templateId: template.id }}
									>
										{template.name}
									</Link>
									{template.favorited && <FavoriteStar />}
									{!favoritedOnly && <TemplateStatusBadge status={template.status} />}
								</div>
								<div>{template.system.name}</div>
								<div className={rowLinksClassName}>
									{favoritedOnly ? (
										<button
											type="button"
											disabled={
												unfavoriteMutation.isPending &&
												unfavoriteMutation.variables === template.id
											}
											onClick={() => unfavoriteMutation.mutate(template.id)}
										>
											<img src="/images/icons/bookmark_on.png" alt="Favorited" />
										</button>
									) : (
										<ConfirmDeleteButton
											label="Delete Template"
											message="Deleting this template removes it from the template library and from anyone's favorites. Characters already built on it will keep working."
											isDisabled={deleteMutation.isPending}
											onConfirm={() => deleteMutation.mutate(template.id)}
										/>
									)}
								</div>
							</RowListItem>
						);
					})}
				</RowList>
			</ListResults>
		</div>
	);
}
