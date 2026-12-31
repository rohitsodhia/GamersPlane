import { queryOptions } from "@tanstack/react-query";
import { ApiError, apiFetch } from "#/lib/api";

export type TermStatus = "pending" | "approved" | "rejected";

export const TERM_STATUSES: TermStatus[] = ["pending", "approved", "rejected"];

export type TermSort = "uses" | "name";

/** Matches the API's `TERMS_PER_PAGE`. */
export const TERMS_PER_PAGE = 25;
// Mirror the API's limits (api/src/app/autocomplete)
export const TERM_MAX = 100;
export const MAX_ADDED_TERMS = 500;
export const LIST_LABEL_MAX = 50;
export const LIST_KEY_MAX = 30;
export const LIST_KEY_PATTERN = /^[a-z][a-z0-9_]{0,29}$/;

export type TermList = {
	id: number;
	system_id: string;
	system_name: string;
	key: string;
	label: string;
	pending_count: number;
	approved_count: number;
	rejected_count: number;
};

export type Term = {
	id: number;
	name: string;
	status: TermStatus;
	use_count: number;
	list_id: number;
	list_label: string;
	system_id: string;
	system_name: string;
};

export type TermFilters = {
	status: TermStatus;
	system?: string;
	list?: number;
	search?: string;
	sort: TermSort;
	page: number;
};

export type AddTermsResult = { added: number; approved: number; unchanged: number };

const throwApiError = async (res: Response): Promise<never> => {
	const errors = await res
		.json()
		.then((body) => body.errors ?? [])
		.catch(() => []);
	throw new ApiError(res.status, errors);
};

const request = async (path: string, method = "GET", data?: unknown) => {
	const res = await apiFetch(`/autocomplete/acp${path}`, {
		method,
		body: data === undefined ? undefined : JSON.stringify(data),
	});
	if (!res.ok) return throwApiError(res);
	return res;
};

/** Every query here sits under this key, so one invalidation refreshes counts too. */
export const AUTOCOMPLETE_ACP_KEY = ["autocomplete-acp"];

export const termListsQueryOptions = queryOptions({
	queryKey: [...AUTOCOMPLETE_ACP_KEY, "lists"],
	queryFn: async (): Promise<TermList[]> => (await request("/lists")).json(),
});

export const termsQueryOptions = ({
	status,
	system,
	list,
	search,
	sort,
	page,
}: TermFilters) => {
	const params = new URLSearchParams({ status, sort, page: String(page) });
	if (system) params.set("system_id", system);
	if (list) params.set("list_id", String(list));
	if (search) params.set("search", search);
	const query = params.toString();
	return queryOptions({
		queryKey: [...AUTOCOMPLETE_ACP_KEY, "terms", query],
		queryFn: async (): Promise<{ terms: Term[]; total: number }> =>
			(await request(`/terms?${query}`)).json(),
	});
};

export const createTermList = async (data: {
	system_id: string;
	key: string;
	label: string;
}): Promise<TermList> => (await request("/lists", "POST", data)).json();

export const updateTermList = async ({
	id,
	label,
}: {
	id: number;
	label: string;
}): Promise<TermList> => (await request(`/lists/${id}`, "PUT", { label })).json();

export const deleteTermList = async (id: number): Promise<void> => {
	await request(`/lists/${id}`, "DELETE");
};

export const updateTerm = async ({
	id,
	...data
}: {
	id: number;
	name?: string;
	status?: TermStatus;
}): Promise<Term> => (await request(`/terms/${id}`, "PATCH", data)).json();

export const addTerms = async ({
	listId,
	names,
}: {
	listId: number;
	names: string[];
}): Promise<AddTermsResult> =>
	(await request(`/lists/${listId}/terms`, "POST", { names })).json();

/** The non-blank lines of a textarea holding one term per line. */
export const termLines = (text: string): string[] =>
	text
		.split("\n")
		.map((line) => line.trim())
		.filter(Boolean);

const terms = (count: number) => `${count} ${count === 1 ? "term" : "terms"}`;

export const addResultMessage = ({
	added,
	approved,
	unchanged,
}: AddTermsResult): string => {
	const parts = [`Added ${terms(added)}`];
	if (approved) parts.push(`approved ${approved} that had been waiting or rejected`);
	if (unchanged) {
		parts.push(`${unchanged} ${unchanged === 1 ? "was" : "were"} already there`);
	}
	if (parts.length === 3) parts[2] = `and ${parts[2]}`;
	return `${parts.join(", ")}.`;
};

export const usedLabel = (count: number): string => {
	if (count === 0) return "not used";
	return count === 1 ? "used once" : `used ${count} times`;
};

export const deleteListMessage = (list: TermList): string => {
	const count = list.pending_count + list.approved_count + list.rejected_count;
	const cost =
		count === 0 ? "It has no terms." : `Its ${terms(count)} will be deleted too.`;
	return `Delete the "${list.label}" list? ${cost} Sheet fields using it will become plain text inputs, and their templates can't be published again until those fields stop using it.`;
};

/** Turns a failed autocomplete mutation into a message that's safe to show. */
export const autocompleteErrorMessage = (error: unknown): string => {
	if (error instanceof ApiError) {
		if (error.status === 403) {
			return "You don't have permission to manage autocomplete.";
		}
		if (error.status === 404) return "That no longer exists. Reload the page.";
		if ([400, 409, 422].includes(error.status)) {
			const details = error.errors.map((e) => e.detail).filter(Boolean);
			if (details.length > 0) return details.join(" ");
		}
	}
	return "Something went wrong. Please try again.";
};
