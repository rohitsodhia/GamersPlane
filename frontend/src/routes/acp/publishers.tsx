import { useMutation, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { type CSSProperties, type FormEvent, useEffect, useState } from "react";
import { ConfirmDialog } from "#/components/ConfirmDialog";
import Paginate from "#/components/Paginate";
import { requireAcpPermission } from "#/lib/auth-route";
import { DEBOUNCE_MS } from "#/lib/constants";
import { pageTitle } from "#/lib/page-title";
import { useHbMargined } from "#/lib/use-hb-margined";
import {
	createPublisher,
	deletePublisher,
	type Publisher,
	publisherErrorMessage,
	publishersQueryOptions,
	updatePublisher,
} from "#/queries/publishers";
import styles from "./publishers.module.css";

export const Route = createFileRoute("/acp/publishers")({
	head: () => pageTitle("ACP: Publishers"),
	loader: async ({ context }) => {
		await requireAcpPermission("manage_systems")({ context });
		await context.queryClient.ensureQueryData(publishersQueryOptions);
	},
	component: RouteComponent,
});

const ITEMS_PER_PAGE = 10;

// Mirror the API's limits (api/src/app/publishers/schemas.py)
const NAME_MAX = 40;
const WEBSITE_MAX = 200;

const plural = (count: number, noun: string) =>
	`${count} ${noun}${count === 1 ? "" : "s"}`;

function RouteComponent() {
	const hbMargined = useHbMargined<HTMLHeadingElement>();
	const queryClient = useQueryClient();
	const { data: publishers } = useSuspenseQuery(publishersQueryOptions);

	const [search, setSearch] = useState("");
	const [debouncedSearch, setDebouncedSearch] = useState("");
	const [page, setPage] = useState(1);

	const [editing, setEditing] = useState<Publisher | null>(null);
	const [name, setName] = useState("");
	const [website, setWebsite] = useState("");
	const [error, setError] = useState<string | null>(null);
	const [confirmingDelete, setConfirmingDelete] = useState(false);

	useEffect(() => {
		const timer = setTimeout(() => {
			setDebouncedSearch(search);
			setPage(1);
		}, DEBOUNCE_MS);
		return () => clearTimeout(timer);
	}, [search]);

	const needle = debouncedSearch.trim().toLowerCase();
	const filtered = needle
		? publishers.filter((p) => p.name.toLowerCase().includes(needle))
		: publishers;
	const visible = filtered.slice((page - 1) * ITEMS_PER_PAGE, page * ITEMS_PER_PAGE);

	const resetForm = () => {
		setEditing(null);
		setName("");
		setWebsite("");
		setError(null);
	};

	const startEditing = (publisher: Publisher) => {
		setEditing(publisher);
		setName(publisher.name);
		setWebsite(publisher.website ?? "");
		setError(null);
	};

	const refetch = () => queryClient.invalidateQueries({ queryKey: ["publishers"] });

	const save = useMutation({
		mutationFn: (input: { name: string; website: string | null }) =>
			editing ? updatePublisher({ id: editing.id, ...input }) : createPublisher(input),
		onSuccess: async () => {
			await refetch();
			resetForm();
		},
		onError: (e) => setError(publisherErrorMessage(e)),
	});

	const remove = useMutation({
		mutationFn: deletePublisher,
		onSuccess: async () => {
			await refetch();
			resetForm();
		},
		onError: (e) => setError(publisherErrorMessage(e)),
	});

	const submit = (event: FormEvent) => {
		event.preventDefault();
		const trimmedName = name.trim();
		if (!trimmedName) {
			setError("Name is required.");
			return;
		}
		if (trimmedName.length > NAME_MAX) {
			setError(`Name must be ${NAME_MAX} characters or fewer.`);
			return;
		}
		setError(null);
		save.mutate({ name: trimmedName, website: website.trim() || null });
	};

	const current = editing && publishers.find((p) => p.id === editing.id);
	const inUse = (current?.system_count ?? 0) > 0;

	return (
		<div>
			<h2 className="headerbar" ref={hbMargined.ref}>
				Manage Publishers
			</h2>
			<div
				className="hb-margined"
				style={{ "--hb-margin": `${hbMargined.margin}px` } as CSSProperties}
			>
				<div className={styles["filter"]}>
					<label htmlFor="publishers-search">Search:</label>
					<input
						id="publishers-search"
						type="text"
						name="publishers_search"
						autoComplete="off"
						value={search}
						onChange={(e) => setSearch(e.target.value)}
					/>
					<p>
						<strong>{plural(filtered.length, "Publisher")} found</strong>
					</p>
				</div>

				<Paginate
					numItems={filtered.length}
					itemsPerPage={ITEMS_PER_PAGE}
					current={page}
					onPageChange={setPage}
					disableUpdateUrl
				/>
				{visible.length === 0 ? (
					<div className={styles["no-results"]}>No publishers found</div>
				) : (
					<ul className={styles["list"]}>
						{visible.map((publisher) => (
							<li
								key={publisher.id}
								className={styles["row"]}
								data-selected={editing?.id === publisher.id}
							>
								<button
									type="button"
									className={styles["name"]}
									onClick={() => startEditing(publisher)}
								>
									{publisher.name}
								</button>
								{publisher.website ? (
									<a
										href={publisher.website}
										target="_blank"
										rel="noopener noreferrer"
										className={styles["website"]}
									>
										{publisher.website}
									</a>
								) : (
									<span className={styles["website"]} />
								)}
								<span className={styles["count"]}>
									used by {plural(publisher.system_count, "system")}
								</span>
							</li>
						))}
					</ul>
				)}

				<section className={styles["form-section"]}>
					<h3>{editing ? "Edit publisher" : "Create publisher"}</h3>
					<form className={styles["form"]} onSubmit={submit}>
						{error && <p className="banner error-banner">{error}</p>}
						<div className={styles["field"]}>
							<label htmlFor="publisher-name">Name</label>
							<input
								id="publisher-name"
								type="text"
								autoComplete="off"
								maxLength={NAME_MAX}
								value={name}
								onChange={(e) => setName(e.target.value)}
							/>
						</div>
						<div className={styles["field"]}>
							<label htmlFor="publisher-website">Website</label>
							<input
								id="publisher-website"
								type="text"
								autoComplete="off"
								placeholder="https://"
								maxLength={WEBSITE_MAX}
								value={website}
								onChange={(e) => setWebsite(e.target.value)}
							/>
						</div>
						<div className={styles["actions"]}>
							<button type="submit" className="skew-btn" disabled={save.isPending}>
								Save
							</button>
							{editing && (
								<>
									<button
										type="button"
										className="skew-btn"
										onClick={resetForm}
										disabled={save.isPending}
									>
										Cancel
									</button>
									{!inUse && (
										<button
											type="button"
											className="skew-btn"
											onClick={() => setConfirmingDelete(true)}
											disabled={remove.isPending}
										>
											Delete
										</button>
									)}
								</>
							)}
						</div>
					</form>
				</section>
				<ConfirmDialog
					isOpen={confirmingDelete}
					onOpenChange={setConfirmingDelete}
					message="Delete this publisher? This can't be undone."
					onConfirm={() => editing && remove.mutate(editing.id)}
				/>
			</div>
		</div>
	);
}
