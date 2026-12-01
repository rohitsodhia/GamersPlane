import { queryOptions, type UseSuspenseQueryOptions } from "@tanstack/react-query";
import { ApiError, apiFetch } from "#/lib/api";

type Basic = {
	label: string;
	url: string;
};

type Publisher = {
	name: string;
	website: string | null;
};

type System = {
	id: string;
	name: string;
	sort_name: string;
	publisher: Publisher | null;
	genres: string[];
	basics: Basic[];
	enabled: boolean;
	has_logo: boolean;
};

export type BasicSystem = {
	id: string;
	name: string;
	sort_name: string;
	genres: string[];
	has_logo: boolean;
};

export function systemsQueryOptions(params: {
	basic: true;
}): UseSuspenseQueryOptions<BasicSystem[]>;
export function systemsQueryOptions(params?: {
	basic?: false;
}): UseSuspenseQueryOptions<System[]>;
// biome-ignore lint/suspicious/noExplicitAny: overload implementation signature requires any to satisfy return type compatibility
export function systemsQueryOptions(params: { basic?: boolean } = {}): any {
	const path = params.basic ? "/systems/basic" : "/systems/";
	return queryOptions({
		queryKey: ["systems", params],
		queryFn: async () => {
			const res = await apiFetch(path);
			if (!res.ok) throw new Error("Failed to fetch systems");
			return (await res.json()).systems;
		},
		staleTime: 1000 * 60 * 5,
	});
}

export type AcpSystem = {
	id: string;
	name: string;
	sort_name: string;
	publisher_id: number;
	publisher: { id: number; name: string };
	genres: { id: number; genre: string }[];
	basics: Basic[];
	enabled: boolean;
	has_logo: boolean;
};

export type SystemUpdateInput = {
	name: string;
	sort_name: string;
	publisher_id: number;
	genre_ids: number[];
	basics: Basic[];
	enabled: boolean;
};

export type SystemInput = SystemUpdateInput & { id: string };

export const acpSystemsQueryOptions = queryOptions({
	queryKey: ["acp", "systems"],
	queryFn: async (): Promise<AcpSystem[]> => {
		const res = await apiFetch("/systems/acp");
		if (!res.ok) throw new Error("Failed to fetch systems");
		return res.json();
	},
});

const throwApiError = async (res: Response): Promise<never> => {
	const errors = await res
		.json()
		.then((body) => body.errors ?? [])
		.catch(() => []);
	throw new ApiError(res.status, errors);
};

export const createSystem = async (data: SystemInput): Promise<AcpSystem> => {
	const res = await apiFetch("/systems/acp", {
		method: "POST",
		body: JSON.stringify(data),
	});
	if (!res.ok) return throwApiError(res);
	return res.json();
};

export const updateSystem = async ({
	id,
	...data
}: SystemUpdateInput & { id: string }): Promise<AcpSystem> => {
	const res = await apiFetch(`/systems/acp/${id}`, {
		method: "PUT",
		body: JSON.stringify(data),
	});
	if (!res.ok) return throwApiError(res);
	return res.json();
};

export const setSystemEnabled = async ({
	id,
	enabled,
}: {
	id: string;
	enabled: boolean;
}): Promise<AcpSystem> => {
	const res = await apiFetch(`/systems/acp/${id}/enabled`, {
		method: "PUT",
		body: JSON.stringify({ enabled }),
	});
	if (!res.ok) return throwApiError(res);
	return res.json();
};

export const uploadSystemLogo = async ({
	id,
	file,
}: {
	id: string;
	file: File;
}): Promise<AcpSystem> => {
	const body = new FormData();
	body.append("logo", file);
	const res = await apiFetch(`/systems/acp/${id}/logo`, { method: "PUT", body });
	if (!res.ok) return throwApiError(res);
	return res.json();
};

export const deleteSystemLogo = async (id: string): Promise<void> => {
	const res = await apiFetch(`/systems/acp/${id}/logo`, { method: "DELETE" });
	if (!res.ok) return throwApiError(res);
};

/** Turns a failed system mutation into a message that's safe to show the user. */
export const systemErrorMessage = (error: unknown): string => {
	if (error instanceof ApiError) {
		if (error.status === 403) return "You don't have permission to manage systems.";
		if (error.status === 404 || error.status === 409 || error.status === 422) {
			const details = error.errors.map((e) => e.detail).filter(Boolean);
			if (details.length > 0) return details.join(" ");
			if (error.status === 404) {
				return "That system no longer exists. Reload the page.";
			}
			return "The system couldn't be saved. Check the fields and try again.";
		}
	}
	return "Something went wrong. Please try again.";
};
