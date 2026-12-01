import { queryOptions } from "@tanstack/react-query";
import { ApiError, apiFetch } from "#/lib/api";

export type Genre = { id: number; genre: string };

export const genresQueryOptions = queryOptions({
	queryKey: ["genres"],
	queryFn: async (): Promise<Genre[]> => {
		const res = await apiFetch("/genres");
		if (!res.ok) throw new Error("Failed to fetch genres");
		return res.json();
	},
	staleTime: 1000 * 60 * 5,
});

export const createGenre = async (genre: string): Promise<Genre> => {
	const res = await apiFetch("/genres", {
		method: "POST",
		body: JSON.stringify({ genre }),
	});
	if (!res.ok) {
		const errors = await res
			.json()
			.then((body) => body.errors ?? [])
			.catch(() => []);
		throw new ApiError(res.status, errors);
	}
	return res.json();
};
