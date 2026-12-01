import { queryOptions } from "@tanstack/react-query";
import { ApiError, apiFetch } from "#/lib/api";

export type Publisher = {
	id: number;
	name: string;
	website: string | null;
	system_count: number;
};

export type PublisherInput = {
	name: string;
	website: string | null;
};

export const publishersQueryOptions = queryOptions({
	queryKey: ["publishers"],
	queryFn: async (): Promise<Publisher[]> => {
		const res = await apiFetch("/publishers");
		if (!res.ok) throw new Error("Failed to fetch publishers");
		return res.json();
	},
	staleTime: 1000 * 60 * 5,
});

const throwApiError = async (res: Response): Promise<never> => {
	const errors = await res
		.json()
		.then((body) => body.errors ?? [])
		.catch(() => []);
	throw new ApiError(res.status, errors);
};

export const createPublisher = async (data: PublisherInput): Promise<Publisher> => {
	const res = await apiFetch("/publishers", {
		method: "POST",
		body: JSON.stringify(data),
	});
	if (!res.ok) return throwApiError(res);
	return res.json();
};

export const updatePublisher = async ({
	id,
	...data
}: PublisherInput & { id: number }): Promise<Publisher> => {
	const res = await apiFetch(`/publishers/${id}`, {
		method: "PUT",
		body: JSON.stringify(data),
	});
	if (!res.ok) return throwApiError(res);
	return res.json();
};

export const deletePublisher = async (id: number): Promise<void> => {
	const res = await apiFetch(`/publishers/${id}`, { method: "DELETE" });
	if (!res.ok) return throwApiError(res);
};

/** Turns a failed publisher mutation into a message that's safe to show the user. */
export const publisherErrorMessage = (error: unknown): string => {
	if (error instanceof ApiError) {
		if (error.status === 403) return "You don't have permission to manage publishers.";
		if (error.status === 404) {
			return "That publisher no longer exists. Reload the page.";
		}
		if (error.status === 409 || error.status === 422) {
			const details = error.errors.map((e) => e.detail).filter(Boolean);
			if (details.length > 0) return details.join(" ");
			return "The publisher couldn't be saved. Check the fields and try again.";
		}
	}
	return "Something went wrong. Please try again.";
};
