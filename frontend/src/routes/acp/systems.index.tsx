import { useMutation, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { type CSSProperties, useEffect, useState } from "react";
import Paginate from "#/components/Paginate";
import { requireAcpPermission } from "#/lib/auth-route";
import { DEBOUNCE_MS } from "#/lib/constants";
import { systemLogoUrl } from "#/lib/logos";
import { pageTitle } from "#/lib/page-title";
import { useHbMargined } from "#/lib/use-hb-margined";
import {
	type AcpSystem,
	acpSystemsQueryOptions,
	setSystemEnabled,
	systemErrorMessage,
} from "#/queries/systems";
import styles from "./systems.module.css";

export const Route = createFileRoute("/acp/systems/")({
	head: () => pageTitle("ACP: Systems"),
	loader: async ({ context }) => {
		await requireAcpPermission("manage_systems")({ context });
		await context.queryClient.ensureQueryData(acpSystemsQueryOptions);
	},
	component: RouteComponent,
});

const ITEMS_PER_PAGE = 10;
const REQUIRED_SYSTEM_ID = "custom";

function RouteComponent() {
	const hbMargined = useHbMargined<HTMLHeadingElement>();
	const queryClient = useQueryClient();
	const { data: systems } = useSuspenseQuery(acpSystemsQueryOptions);

	const [search, setSearch] = useState("");
	const [debouncedSearch, setDebouncedSearch] = useState("");
	const [page, setPage] = useState(1);
	const [error, setError] = useState<string | null>(null);

	useEffect(() => {
		const timer = setTimeout(() => {
			setDebouncedSearch(search);
			setPage(1);
		}, DEBOUNCE_MS);
		return () => clearTimeout(timer);
	}, [search]);

	const needle = debouncedSearch.trim().toLowerCase();
	const filtered = needle
		? systems.filter(
				(s) => s.name.toLowerCase().includes(needle) || s.id.includes(needle),
			)
		: systems;
	const visible = filtered.slice((page - 1) * ITEMS_PER_PAGE, page * ITEMS_PER_PAGE);

	const toggle = useMutation({
		mutationFn: setSystemEnabled,
		onSuccess: async () => {
			setError(null);
			await queryClient.invalidateQueries({ queryKey: ["acp", "systems"] });
			await queryClient.invalidateQueries({ queryKey: ["systems"] });
		},
		onError: (e) => setError(systemErrorMessage(e)),
	});

	return (
		<div>
			<h2 className="headerbar" ref={hbMargined.ref}>
				Manage Systems
			</h2>
			<div
				className="hb-margined"
				style={{ "--hb-margin": `${hbMargined.margin}px` } as CSSProperties}
			>
				<div className={styles["filter"]}>
					<label htmlFor="systems-search">Search:</label>
					<input
						id="systems-search"
						type="text"
						name="systems_search"
						autoComplete="off"
						value={search}
						onChange={(e) => setSearch(e.target.value)}
					/>
					<p>
						<strong>
							{filtered.length} System{filtered.length === 1 ? "" : "s"} found
						</strong>
					</p>
					<Link to="/acp/systems/new" className="skew-btn">
						Create New
					</Link>
				</div>

				{error && <p className="banner error-banner">{error}</p>}

				<Paginate
					numItems={filtered.length}
					itemsPerPage={ITEMS_PER_PAGE}
					current={page}
					onPageChange={setPage}
					disableUpdateUrl
				/>
				{visible.length === 0 ? (
					<div className={styles["no-results"]}>No systems found</div>
				) : (
					<ul className={styles["list"]}>
						{visible.map((system) => (
							<SystemRow
								key={system.id}
								system={system}
								pending={toggle.isPending}
								onToggle={() =>
									toggle.mutate({ id: system.id, enabled: !system.enabled })
								}
							/>
						))}
					</ul>
				)}
			</div>
		</div>
	);
}

function SystemRow({
	system,
	pending,
	onToggle,
}: {
	system: AcpSystem;
	pending: boolean;
	onToggle: () => void;
}) {
	return (
		<li className={styles["row"]} data-disabled={!system.enabled}>
			<div className={styles["logo"]}>
				{system.has_logo && (
					<img src={systemLogoUrl(system.id)} alt={`${system.name} logo`} />
				)}
			</div>
			<div className={styles["details"]}>
				<Link
					to="/acp/systems/$systemId"
					params={{ systemId: system.id }}
					className={styles["name"]}
				>
					{system.name}
				</Link>
				{!system.enabled && <span className={styles["off-badge"]}>off</span>}
				<span className={styles["meta"]}>{system.publisher.name}</span>
				{system.genres.length > 0 && (
					<span className={styles["meta"]}>
						{system.genres.map((g) => g.genre).join(", ")}
					</span>
				)}
			</div>
			{system.id !== REQUIRED_SYSTEM_ID && (
				<button
					type="button"
					className="skew-btn"
					disabled={pending}
					onClick={onToggle}
				>
					{system.enabled ? "Disable" : "Enable"}
				</button>
			)}
		</li>
	);
}
