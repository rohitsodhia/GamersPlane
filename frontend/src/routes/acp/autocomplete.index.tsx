import {
	keepPreviousData,
	useMutation,
	useQuery,
	useQueryClient,
	useSuspenseQuery,
} from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import clsx from "clsx";
import { type CSSProperties, type FormEvent, useEffect, useState } from "react";
import { z } from "zod";
import Paginate from "#/components/Paginate";
import { Select } from "#/components/Select";
import { requireAcpPermission } from "#/lib/auth-route";
import { DEBOUNCE_MS, NO_PASSWORD_MANAGER_ATTRS } from "#/lib/constants";
import { pageTitle } from "#/lib/page-title";
import { useHbMargined } from "#/lib/use-hb-margined";
import {
	AUTOCOMPLETE_ACP_KEY,
	addResultMessage,
	addTerms,
	autocompleteErrorMessage,
	MAX_ADDED_TERMS,
	TERM_MAX,
	TERM_STATUSES,
	TERMS_PER_PAGE,
	type Term,
	type TermList,
	type TermSort,
	type TermStatus,
	termLines,
	termListsQueryOptions,
	termsQueryOptions,
	updateTerm,
	usedLabel,
} from "#/queries/autocomplete-acp";
import styles from "./autocomplete.module.css";
import tabStyles from "./reports.module.css";

export const Route = createFileRoute("/acp/autocomplete/")({
	head: () => pageTitle("ACP: Autocomplete"),
	loader: async ({ context }) => {
		await requireAcpPermission("manage_autocomplete")({ context });
		await context.queryClient.ensureQueryData(termListsQueryOptions);
	},
	component: RouteComponent,
	validateSearch: z.object({
		status: z
			.enum(TERM_STATUSES as [TermStatus, ...TermStatus[]])
			.optional()
			.catch(undefined),
		system: z.coerce.string().optional(),
		list: z.number().optional().catch(undefined),
		search: z.coerce.string().optional(),
		sort: z.enum(["uses", "name"]).optional().catch(undefined),
		page: z.number().int().positive().optional().catch(undefined),
	}),
});

const STATUS_LABELS: Record<TermStatus, string> = {
	pending: "Pending",
	approved: "Approved",
	rejected: "Rejected",
};

const SORTS: { id: TermSort; label: string }[] = [
	{ id: "uses", label: "Most used" },
	{ id: "name", label: "A to Z" },
];

const ALL = "all";

function TermRow({ term }: { term: Term }) {
	const queryClient = useQueryClient();
	const [editing, setEditing] = useState(false);
	const [draft, setDraft] = useState(term.name);
	const [error, setError] = useState<string | null>(null);

	const update = useMutation({
		mutationFn: updateTerm,
		onSuccess: async () => {
			await queryClient.invalidateQueries({ queryKey: AUTOCOMPLETE_ACP_KEY });
			setEditing(false);
			setError(null);
		},
		onError: (e) => setError(autocompleteErrorMessage(e)),
	});

	const setStatus = (status: TermStatus) => {
		setError(null);
		update.mutate({ id: term.id, status });
	};

	const save = (status?: TermStatus) => {
		const name = draft.trim();
		if (!name) {
			setError("Name is required.");
			return;
		}
		setError(null);
		update.mutate({ id: term.id, name, status });
	};

	const submit = (event: FormEvent) => {
		event.preventDefault();
		save();
	};

	const errorId = `term-${term.id}-error`;

	return (
		<li className={styles["row"]}>
			{editing ? (
				<form className={styles["edit-form"]} onSubmit={submit}>
					<input
						type="text"
						name="autocomplete_term_name"
						aria-label={`New name for ${term.name}`}
						aria-describedby={error ? errorId : undefined}
						autoComplete="off"
						maxLength={TERM_MAX}
						value={draft}
						// biome-ignore lint/a11y/noAutofocus: the Edit button it replaces had focus
						autoFocus
						onChange={(e) => setDraft(e.target.value)}
						onBlur={() => {
							if (!draft.trim()) setError("Name is required.");
						}}
					/>
					<div className={styles["actions"]}>
						<button type="submit" className="skew-btn" disabled={update.isPending}>
							Save
						</button>
						{term.status === "pending" && (
							<button
								type="button"
								className="skew-btn"
								disabled={update.isPending}
								onClick={() => save("approved")}
							>
								Save and approve
							</button>
						)}
						<button
							type="button"
							className="skew-btn"
							disabled={update.isPending}
							onClick={() => {
								setEditing(false);
								setError(null);
							}}
						>
							Cancel
						</button>
					</div>
				</form>
			) : (
				<>
					<div className={styles["summary"]}>
						<span className={styles["name"]}>{term.name}</span>
						<span className={styles["meta"]}>
							{term.system_name}, {term.list_label}
						</span>
						<span className={styles["meta"]}>{usedLabel(term.use_count)}</span>
					</div>
					<div className={styles["actions"]}>
						{term.status !== "approved" && (
							<button
								type="button"
								className="skew-btn"
								disabled={update.isPending}
								onClick={() => setStatus("approved")}
							>
								Approve
							</button>
						)}
						{term.status !== "rejected" && (
							<button
								type="button"
								className="skew-btn"
								disabled={update.isPending}
								onClick={() => setStatus("rejected")}
							>
								Reject
							</button>
						)}
						<button
							type="button"
							className="skew-btn"
							disabled={update.isPending}
							onClick={() => {
								setDraft(term.name);
								setError(null);
								setEditing(true);
							}}
						>
							Edit
						</button>
					</div>
				</>
			)}
			{error && (
				<div id={errorId} className={styles["error"]} role="alert">
					{error}
				</div>
			)}
		</li>
	);
}

function AddTerms({
	lists,
	filteredList,
}: {
	lists: TermList[];
	filteredList?: number;
}) {
	const queryClient = useQueryClient();
	const [chosen, setChosen] = useState("");
	const [text, setText] = useState("");
	const [error, setError] = useState<string | null>(null);
	const [result, setResult] = useState<string | null>(null);
	const listId = chosen || (filteredList ? String(filteredList) : "");

	const add = useMutation({
		mutationFn: addTerms,
		onSuccess: async (counts) => {
			setText("");
			setResult(addResultMessage(counts));
			await queryClient.invalidateQueries({ queryKey: AUTOCOMPLETE_ACP_KEY });
		},
		onError: (e) => setError(autocompleteErrorMessage(e)),
	});

	const validate = () => {
		const count = termLines(text).length;
		if (!count) return "Enter at least one term.";
		if (count > MAX_ADDED_TERMS) {
			return `Add at most ${MAX_ADDED_TERMS} terms at a time (you have ${count}).`;
		}
		return null;
	};

	const submit = (event: FormEvent) => {
		event.preventDefault();
		setResult(null);
		const problem = lists.some((list) => String(list.id) === listId)
			? validate()
			: "Choose a list.";
		setError(problem);
		if (!problem) add.mutate({ listId: Number(listId), names: termLines(text) });
	};

	return (
		<section className={styles["section"]}>
			<h3>Add terms</h3>
			<form className={styles["form"]} onSubmit={submit}>
				<div className={styles["field"]}>
					<label htmlFor="autocomplete-add-list">List</label>
					<Select
						id="autocomplete-add-list"
						name="autocomplete_add_list"
						placeholder="Choose a list"
						items={lists}
						getId={(list) => String(list.id)}
						getLabel={(list) => `${list.system_name}, ${list.label}`}
						selectedId={listId}
						onChange={(id) => {
							setChosen(id);
							setError(null);
						}}
					/>
				</div>
				<div className={styles["field"]}>
					<label htmlFor="autocomplete-add-names">Terms, one per line</label>
					<textarea
						id="autocomplete-add-names"
						name="autocomplete_add_names"
						value={text}
						onChange={(e) => {
							setText(e.target.value);
							setError(null);
						}}
						onBlur={() => {
							if (text) setError(validate());
						}}
					/>
				</div>
				<p className={styles["hint"]}>Terms added here are approved right away.</p>
				{error && (
					<div className={styles["error"]} role="alert">
						{error}
					</div>
				)}
				<button type="submit" className="skew-btn" disabled={add.isPending}>
					Add terms
				</button>
				{result && <p role="status">{result}</p>}
			</form>
		</section>
	);
}

function RouteComponent() {
	const hbMargined = useHbMargined<HTMLHeadingElement>();
	const navigate = Route.useNavigate();
	const params = Route.useSearch();
	const {
		status = "pending",
		system,
		list,
		search: urlSearch = "",
		sort = "uses",
		page = 1,
	} = params;
	const { data: lists } = useSuspenseQuery(termListsQueryOptions);
	const { data, isPending, isError, isPlaceholderData } = useQuery({
		...termsQueryOptions({
			status,
			system,
			list,
			search: urlSearch,
			sort,
			page,
		}),
		placeholderData: keepPreviousData,
	});

	const [search, setSearch] = useState(urlSearch);
	const [seenSearch, setSeenSearch] = useState(urlSearch);
	// Back and forward change the URL under the input.
	if (urlSearch !== seenSearch) {
		setSeenSearch(urlSearch);
		setSearch(urlSearch);
	}

	useEffect(() => {
		if (search === urlSearch) return;
		const timer = setTimeout(() => {
			navigate({
				search: (prev) => ({
					...prev,
					search: search || undefined,
					page: undefined,
				}),
				replace: true,
			});
		}, DEBOUNCE_MS);
		return () => clearTimeout(timer);
	}, [search, urlSearch, navigate]);

	// Acting on a page's last row leaves it past the end.
	const pastEnd = !!data && !isPlaceholderData && page > 1 && data.terms.length === 0;
	const lastPage = data ? Math.max(1, Math.ceil(data.total / TERMS_PER_PAGE)) : 1;
	useEffect(() => {
		if (!pastEnd) return;
		navigate({
			search: (prev) => ({ ...prev, page: lastPage > 1 ? lastPage : undefined }),
			replace: true,
		});
	}, [pastEnd, lastPage, navigate]);

	const systems = [
		{ id: ALL, name: "All systems" },
		...new Map(
			lists.map((l) => [l.system_id, { id: l.system_id, name: l.system_name }]),
		).values(),
	];
	const listOptions = [
		{ id: ALL, label: "All lists" },
		...lists
			.filter((l) => !system || l.system_id === system)
			.map((l) => ({
				id: String(l.id),
				label: system ? l.label : `${l.system_name}, ${l.label}`,
			})),
	];

	const setFilter = (change: { system?: string; list?: number; sort?: TermSort }) =>
		navigate({ search: (prev) => ({ ...prev, ...change, page: undefined }) });

	const pagination = data ? (
		<Paginate
			numItems={data.total}
			itemsPerPage={TERMS_PER_PAGE}
			current={page}
			onPageChange={() => {}}
		/>
	) : null;

	return (
		<div className={styles["page"]}>
			<h2 className="headerbar" ref={hbMargined.ref}>
				Autocomplete
			</h2>
			<div
				className="hb-margined"
				style={{ "--hb-margin": `${hbMargined.margin}px` } as CSSProperties}
			>
				{lists.length === 0 ? (
					<p className={styles["empty"]}>
						There are no lists yet, so there are no terms to review.{" "}
						<Link to="/acp/autocomplete/lists">Create a list</Link> to get started.
					</p>
				) : (
					<>
						<Link to="/acp/autocomplete/lists" className={styles["page-link"]}>
							Manage lists
						</Link>
						<nav className={tabStyles["tabs"]} aria-label="Term status">
							{TERM_STATUSES.map((tab) => (
								<Link
									key={tab}
									to="/acp/autocomplete"
									search={{
										...params,
										status: tab === "pending" ? undefined : tab,
										page: undefined,
									}}
									className={clsx(
										tabStyles["tab"],
										tab === status && tabStyles["current-tab"],
									)}
									aria-current={tab === status ? "page" : undefined}
								>
									{STATUS_LABELS[tab]}
								</Link>
							))}
						</nav>

						<div className={styles["filters"]}>
							<div className={styles["field"]}>
								<label htmlFor="autocomplete-system">System</label>
								<Select
									id="autocomplete-system"
									name="autocomplete_system"
									items={systems}
									getId={(s) => s.id}
									getLabel={(s) => s.name}
									selectedId={system ?? ALL}
									onChange={(id) =>
										setFilter({
											system: id === ALL ? undefined : id,
											list: undefined,
										})
									}
								/>
							</div>
							<div className={styles["field"]}>
								<label htmlFor="autocomplete-list">List</label>
								<Select
									id="autocomplete-list"
									name="autocomplete_list"
									items={listOptions}
									getId={(l) => l.id}
									getLabel={(l) => l.label}
									selectedId={list ? String(list) : ALL}
									onChange={(id) =>
										setFilter({ list: id === ALL ? undefined : Number(id) })
									}
								/>
							</div>
							<div className={styles["field"]}>
								<label htmlFor="autocomplete-sort">Sort</label>
								<Select
									id="autocomplete-sort"
									name="autocomplete_sort"
									items={SORTS}
									getId={(s) => s.id}
									getLabel={(s) => s.label}
									selectedId={sort}
									onChange={(id) =>
										setFilter({ sort: id === "name" ? "name" : undefined })
									}
								/>
							</div>
							<div className={styles["field"]}>
								<label htmlFor="autocomplete-search">Search names</label>
								<input
									id="autocomplete-search"
									type="text"
									name="autocomplete_term_search"
									autoComplete="off"
									maxLength={TERM_MAX}
									value={search}
									onChange={(e) => setSearch(e.target.value)}
									{...NO_PASSWORD_MANAGER_ATTRS}
								/>
							</div>
						</div>

						{isPending && <div className="loading">Loading...</div>}
						{isError && <p className="banner error-banner">Failed to load terms.</p>}
						{data && (
							<>
								{pagination}
								{data.terms.length === 0 ? (
									<p className={styles["empty"]}>
										No {STATUS_LABELS[status].toLowerCase()} terms
										{system || list || urlSearch ? " match these filters" : ""}.
									</p>
								) : (
									<ul className={styles["list"]}>
										{data.terms.map((term) => (
											<TermRow key={term.id} term={term} />
										))}
									</ul>
								)}
								{pagination}
							</>
						)}
						<AddTerms lists={lists} filteredList={list} />
					</>
				)}
			</div>
		</div>
	);
}
