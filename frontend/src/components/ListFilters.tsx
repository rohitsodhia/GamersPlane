import { useSuspenseQuery } from "@tanstack/react-query";
import { useNavigate, useSearch } from "@tanstack/react-router";
import { type ReactNode, useEffect, useState } from "react";
import { z } from "zod";
import { ComboBox } from "#/components/ComboBox";
import { Select } from "#/components/Select";
import { DEBOUNCE_MS } from "#/lib/constants";
import { type BasicSystem, systemsQueryOptions } from "#/queries/systems";
import styles from "./ListFilters.module.css";

/** Search params owned by ListFilters. Routes `.extend()` this with their own. */
export const listFiltersSearchSchema = z.object({
	search: z.string().optional(),
	systems: z.array(z.string()).optional(),
});

/**
 * Search params for routes using the single-select "system" filter (one
 * `system_id`, as the API's `/my` lists take) instead of the multi-select
 * "systems" one. Routes `.extend()` this with their own.
 */
export const singleSystemFilterSearchSchema = z.object({
	search: z.string().optional(),
	system_id: z.string().optional(),
});

/** Search param for the "type" (PC / NPC) filter. Routes `.extend()` this with their own. */
export const typeFilterSearchSchema = z.object({
	type: z.enum(["pc", "npc"]).optional(),
});

/** Search params for the games browse page's status and post-frequency filters. */
export const gameFiltersSearchSchema = z.object({
	status: z.enum(["open", "closed"]).optional(),
	freq_op: z.enum(["gte", "lte", "eq"]).optional(),
	freq: z
		.string()
		.regex(/^[1-9]\d?\/[dw]$/)
		.optional(),
});

type FilterSearch = z.infer<typeof listFiltersSearchSchema> &
	z.infer<typeof singleSystemFilterSearchSchema> &
	z.infer<typeof typeFilterSearchSchema> &
	z.infer<typeof gameFiltersSearchSchema>;

export type ListFilter =
	| "search"
	| "systems"
	| "system"
	| "type"
	| "status"
	| "postFrequency";

type FreqOp = NonNullable<FilterSearch["freq_op"]>;
type FreqPeriod = "d" | "w";

const ANY = "any";
const STATUS_OPTIONS = [
	{ id: ANY, name: "Any status" },
	{ id: "open", name: "Open" },
	{ id: "closed", name: "Closed" },
];
const FREQ_OP_OPTIONS = [
	{ id: ANY, name: "Any frequency" },
	{ id: "gte", name: "At least" },
	{ id: "lte", name: "At most" },
	{ id: "eq", name: "Exactly" },
];
const FREQ_PERIOD_OPTIONS = [
	{ id: "d", name: "day" },
	{ id: "w", name: "week" },
];
const MAX_FREQ_TIMES = 99;

function parseFreq(freq: string | undefined): { times: string; period: FreqPeriod } {
	const [times, period] = freq?.split("/") ?? [];
	return { times: times ?? "1", period: period === "w" ? "w" : "d" };
}

const ALL_TYPES = "all";
const TYPE_OPTIONS: { id: string; name: string }[] = [
	{ id: ALL_TYPES, name: "All" },
	{ id: "pc", name: "PC" },
	{ id: "npc", name: "NPC" },
];

type Props = {
	filters: ListFilter[];
	idPrefix?: string;
	/** Route-specific filters (e.g. a type picker), rendered after the built-in ones. */
	children?: ReactNode;
	/**
	 * Filters kept in a toggle panel with one shared Apply, for filters used less
	 * often than the always-visible `filters`.
	 */
	moreFilters?: ListFilter[];
};

/**
 * Must be rendered inside a route whose `validateSearch` includes
 * `listFiltersSearchSchema` (or `singleSystemFilterSearchSchema` for the
 * single-select "system" filter). Routes using a systems filter should
 * `ensureQueryData(systemsQueryOptions({ basic: true }))` in their loader.
 */
export function ListFilters({
	filters,
	idPrefix = "list",
	children,
	moreFilters,
}: Props) {
	const { urlSearch, setFilters } = useFilterSearch();
	// Held here, not in SystemsFilter, so Apply can be the bar's last item.
	const [selectedSystemIds, setSelectedSystemIds] = useState(urlSearch.systems ?? []);

	if (moreFilters) {
		return (
			<div className={styles["list-filters"]}>
				{filters.includes("search") && <SearchFilter />}
				{children}
				<MoreFilters idPrefix={idPrefix} filters={moreFilters} />
			</div>
		);
	}

	return (
		<div className={styles["list-filters"]}>
			{filters.includes("search") && <SearchFilter />}
			{filters.includes("systems") && (
				<SystemsFilter
					idPrefix={idPrefix}
					selectedSystemIds={selectedSystemIds}
					onChange={setSelectedSystemIds}
				/>
			)}
			{filters.includes("system") && <SystemFilter idPrefix={idPrefix} />}
			{filters.includes("type") && <TypeFilter idPrefix={idPrefix} />}
			{children}
			{filters.includes("systems") && (
				<button
					type="button"
					className="skew-btn"
					onClick={() =>
						setFilters({
							systems: selectedSystemIds.length > 0 ? selectedSystemIds : undefined,
						})
					}
				>
					Apply
				</button>
			)}
		</div>
	);
}

function MoreFilters({
	idPrefix,
	filters,
}: {
	idPrefix: string;
	filters: ListFilter[];
}) {
	const { urlSearch, setFilters } = useFilterSearch();
	const hasSystems = filters.includes("systems");
	const hasStatus = filters.includes("status");
	const hasFreq = filters.includes("postFrequency");

	const activeCount =
		(hasSystems && urlSearch.systems?.length ? 1 : 0) +
		(hasStatus && urlSearch.status ? 1 : 0) +
		(hasFreq && urlSearch.freq_op && urlSearch.freq ? 1 : 0);

	const [open, setOpen] = useState(activeCount > 0);
	const [selectedSystemIds, setSelectedSystemIds] = useState(urlSearch.systems ?? []);
	const [status, setStatus] = useState<string>(urlSearch.status ?? ANY);
	const [freqOp, setFreqOp] = useState<string>(urlSearch.freq_op ?? ANY);
	const [freqTimes, setFreqTimes] = useState(parseFreq(urlSearch.freq).times);
	const [freqPeriod, setFreqPeriod] = useState<FreqPeriod>(
		parseFreq(urlSearch.freq).period,
	);
	const [freqError, setFreqError] = useState<string | null>(null);

	// Back/forward changes the URL without remounting, so staged values must follow it.
	const urlKey = [
		urlSearch.systems?.join(","),
		urlSearch.status,
		urlSearch.freq_op,
		urlSearch.freq,
	].join("|");
	const [syncedKey, setSyncedKey] = useState(urlKey);
	if (syncedKey !== urlKey) {
		setSyncedKey(urlKey);
		setSelectedSystemIds(urlSearch.systems ?? []);
		setStatus(urlSearch.status ?? ANY);
		setFreqOp(urlSearch.freq_op ?? ANY);
		setFreqTimes(parseFreq(urlSearch.freq).times);
		setFreqPeriod(parseFreq(urlSearch.freq).period);
		setFreqError(null);
	}

	const panelId = `${idPrefix}-more-filters`;

	const apply = () => {
		const patch: Partial<FilterSearch> = {};
		if (hasSystems) {
			patch.systems = selectedSystemIds.length > 0 ? selectedSystemIds : undefined;
		}
		if (hasStatus) {
			patch.status = status === ANY ? undefined : (status as "open" | "closed");
		}
		if (hasFreq) {
			if (freqOp === ANY) {
				patch.freq_op = undefined;
				patch.freq = undefined;
			} else {
				const times = Number(freqTimes);
				if (
					freqTimes.trim() === "" ||
					!Number.isInteger(times) ||
					times < 1 ||
					times > MAX_FREQ_TIMES
				) {
					setFreqError(`Enter a number from 1 to ${MAX_FREQ_TIMES}.`);
					return;
				}
				patch.freq_op = freqOp as FreqOp;
				patch.freq = `${times}/${freqPeriod}`;
			}
		}
		setFreqError(null);
		setFilters(patch);
	};

	return (
		<>
			<button
				type="button"
				className="skew-btn"
				aria-expanded={open}
				aria-controls={open ? panelId : undefined}
				onClick={() => setOpen((prev) => !prev)}
			>
				{activeCount > 0 ? `Filters (${activeCount})` : "More Filters"}
			</button>
			{open && (
				<div id={panelId} className={styles["more-filters"]}>
					{hasSystems && (
						<SystemsFilter
							idPrefix={idPrefix}
							selectedSystemIds={selectedSystemIds}
							onChange={setSelectedSystemIds}
						/>
					)}
					{hasStatus && (
						<Select
							id={`${idPrefix}-status-filter`}
							name="status_filter"
							ariaLabel="Status"
							items={STATUS_OPTIONS}
							getId={(option) => option.id}
							getLabel={(option) => option.name}
							selectedId={status}
							onChange={setStatus}
						/>
					)}
					{hasFreq && (
						<div className={styles["frequency-filter"]}>
							<Select
								id={`${idPrefix}-post-frequency-op`}
								name="post_frequency_op"
								ariaLabel="Post frequency"
								items={FREQ_OP_OPTIONS}
								getId={(option) => option.id}
								getLabel={(option) => option.name}
								selectedId={freqOp}
								onChange={setFreqOp}
							/>
							{freqOp !== ANY && (
								<>
									<input
										type="number"
										name="post_frequency_times"
										aria-label="Posts per period"
										className={styles["frequency-times"]}
										min={1}
										max={MAX_FREQ_TIMES}
										value={freqTimes}
										onChange={(e) => setFreqTimes(e.target.value)}
									/>
									<span>post{parseInt(freqTimes) > 1 ? "s" : ""} per</span>
									<Select
										id={`${idPrefix}-post-frequency-period`}
										name="post_frequency_period"
										ariaLabel="Post frequency period"
										items={FREQ_PERIOD_OPTIONS}
										getId={(option) => option.id}
										getLabel={(option) => option.name}
										selectedId={freqPeriod}
										onChange={(id) => setFreqPeriod(id as FreqPeriod)}
									/>
								</>
							)}
							{freqError && (
								<div className="error" role="alert">
									{freqError}
								</div>
							)}
						</div>
					)}
					<button type="button" className="skew-btn" onClick={apply}>
						Apply
					</button>
				</div>
			)}
		</>
	);
}

function useFilterSearch() {
	const navigate = useNavigate();
	const urlSearch = useSearch({ strict: false }) as FilterSearch;
	const setFilters = (patch: Partial<FilterSearch>) =>
		navigate({
			to: ".",
			search: (prev) => ({ ...prev, ...patch, page: undefined }),
		});
	return { urlSearch, setFilters };
}

function SearchFilter() {
	const { urlSearch, setFilters } = useFilterSearch();
	const [searchInput, setSearchInput] = useState(urlSearch.search ?? "");

	// biome-ignore lint/correctness/useExhaustiveDependencies: setFilters is recreated each render and re-running on it would loop
	useEffect(() => {
		const timer = setTimeout(() => {
			setFilters({ search: searchInput || undefined });
		}, DEBOUNCE_MS);
		return () => clearTimeout(timer);
	}, [searchInput]);

	return (
		<input
			type="text"
			name="list_search"
			className={styles["title-search"]}
			placeholder="Search..."
			value={searchInput}
			onChange={(e) => setSearchInput(e.target.value)}
		/>
	);
}

function TypeFilter({ idPrefix }: { idPrefix: string }) {
	const { urlSearch, setFilters } = useFilterSearch();

	return (
		<Select
			id={`${idPrefix}-type-filter`}
			name="type_filter"
			ariaLabel="Type"
			items={TYPE_OPTIONS}
			getId={(option) => option.id}
			getLabel={(option) => option.name}
			selectedId={urlSearch.type ?? ALL_TYPES}
			onChange={(id) =>
				setFilters({ type: id === ALL_TYPES ? undefined : (id as "pc" | "npc") })
			}
		/>
	);
}

function SystemFilter({ idPrefix }: { idPrefix: string }) {
	const { urlSearch, setFilters } = useFilterSearch();
	const { data: systems } = useSuspenseQuery(systemsQueryOptions({ basic: true }));

	return (
		<ComboBox
			id={`${idPrefix}-system-filter`}
			name="system_filter"
			items={systems}
			getId={(system: BasicSystem) => system.id}
			getLabel={(system: BasicSystem) => system.name}
			placeholder="System"
			selectedId={urlSearch.system_id ?? null}
			onChange={(id) => setFilters({ system_id: id ?? undefined })}
		/>
	);
}

function SystemsFilter({
	idPrefix,
	selectedSystemIds,
	onChange: setSelectedSystemIds,
}: {
	idPrefix: string;
	selectedSystemIds: string[];
	onChange: (update: (prev: string[]) => string[]) => void;
}) {
	const { data: systems } = useSuspenseQuery(systemsQueryOptions({ basic: true }));

	const availableSystems = systems.filter(
		(system) => !selectedSystemIds.includes(system.id),
	);

	return (
		<div className={styles["system-filter"]}>
			<ComboBox
				id={`${idPrefix}-system-filter-combo`}
				name="systems_filter"
				placeholder="Systems..."
				items={availableSystems}
				getId={(system: BasicSystem) => system.id}
				getLabel={(system: BasicSystem) => system.name}
				selectedId={null}
				clearOnBlur
				onChange={(id, { clear }) => {
					if (id === null) return;
					setSelectedSystemIds((prev) => [...prev, id]);
					clear();
				}}
			/>
			{selectedSystemIds.length > 0 && (
				<ul className={styles["systems-list"]}>
					{selectedSystemIds.map((id) => {
						const system = systems.find((s) => s.id === id);
						return (
							<li key={id}>
								<button
									type="button"
									onClick={() =>
										setSelectedSystemIds((prev) =>
											prev.filter((existing) => existing !== id),
										)
									}
								>
									{system?.name ?? id} <span>x</span>
								</button>
							</li>
						);
					})}
				</ul>
			)}
		</div>
	);
}
