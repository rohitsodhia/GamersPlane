import { queryOptions } from "@tanstack/react-query";
import { apiFetch } from "#/lib/api";

/** Matches the API's limit on a term, and so on a search. */
export const SEARCH_MAX = 100;

export type SystemList = { key: string; label: string };

const get = async <T>(path: string, signal: AbortSignal): Promise<T> => {
	const res = await apiFetch(`/autocomplete/${path}`, { signal });
	if (!res.ok) throw new Error(`Autocomplete request failed: ${res.status}`);
	return res.json();
};

export const systemListsQueryOptions = (systemId: string) =>
	queryOptions({
		queryKey: ["autocomplete", "lists", systemId],
		queryFn: async ({ signal }) => {
			const body = await get<{ lists: SystemList[] }>(
				encodeURIComponent(systemId),
				signal,
			);
			return body.lists;
		},
		staleTime: 60_000,
	});

export const termSearchQueryOptions = (
	systemId: string,
	listKey: string,
	search: string,
) =>
	queryOptions({
		queryKey: ["autocomplete", "terms", systemId, listKey, search],
		queryFn: async ({ signal }) => {
			const body = await get<{ terms: string[] }>(
				`${encodeURIComponent(systemId)}/${encodeURIComponent(listKey)}?${new URLSearchParams({ search })}`,
				signal,
			);
			return body.terms;
		},
		staleTime: 5 * 60_000,
		// Suggestions are a convenience: a failure just shows none.
		retry: false,
	});
