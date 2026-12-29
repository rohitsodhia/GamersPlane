import { keepPreviousData, queryOptions } from "@tanstack/react-query";
import type { JSONContent } from "@tiptap/core";
import { ApiError, apiFetch } from "#/lib/api";
import type { SheetSchema } from "#/routes/characters/sheet-templates/-components/types";

export type NewSheetTemplateInput = {
	name: string;
	system_id: string;
};

export type SheetTemplateStatus = "private" | "public" | "official" | "retired";

export type BasicSheetTemplate = {
	id: number;
	name: string;
	creator: { id: number; username: string };
	system: { id: string; name: string; has_logo: boolean };
	description: JSONContent | null;
	status: SheetTemplateStatus;
	favorited: boolean;
};

// A character can only be built on a template with a published version. The
// picker lists the systems those templates are in, then one system's templates.
export const mySheetTemplateSystemsQueryOptions = queryOptions({
	queryKey: ["sheetTemplates", "my", "published", "systems"],
	queryFn: async (): Promise<{ id: string; name: string; has_logo: boolean }[]> => {
		const res = await apiFetch("/sheet_templates/my/systems?published_only=true");
		if (!res.ok) {
			const { errors } = await res.json();
			throw new ApiError(res.status, errors);
		}
		return (await res.json()).systems;
	},
});

export const mySheetTemplatesQueryOptions = (systemId: string) =>
	queryOptions({
		queryKey: ["sheetTemplates", "my", "published", "templates", systemId],
		queryFn: async (): Promise<BasicSheetTemplate[]> => {
			const search = new URLSearchParams({
				system_id: systemId,
				published_only: "true",
				paginate: "false",
			});
			const res = await apiFetch(`/sheet_templates/my?${search}`);
			if (!res.ok) {
				const { errors } = await res.json();
				throw new ApiError(res.status, errors);
			}
			return (await res.json()).sheet_templates;
		},
	});

export type GetMySheetTemplatesResponse = {
	sheet_templates: BasicSheetTemplate[];
	total: number;
	page: number;
};

export const mySheetTemplatesListQueryOptions = (
	params: { search?: string; system_id?: string; page?: number } = {},
) =>
	queryOptions({
		queryKey: ["sheetTemplates", "mine", params],
		queryFn: async (): Promise<GetMySheetTemplatesResponse> => {
			const search = new URLSearchParams();
			if (params.search) search.set("search", params.search);
			if (params.system_id) search.set("system_id", params.system_id);
			if (params.page) search.set("page", String(params.page));
			const qs = search.toString();
			const res = await apiFetch(`/sheet_templates/my${qs ? `?${qs}` : ""}`);
			if (!res.ok) {
				const { errors } = await res.json();
				throw new ApiError(res.status, errors);
			}
			return res.json();
		},
		placeholderData: keepPreviousData,
	});

export type SheetTemplate = {
	id: number;
	creator: { id: number; username: string };
	forked_from_id: number | null;
	name: string;
	system: { id: string; name: string; has_logo: boolean };
	description: JSONContent | null;
	version_id: number;
	// `null` for a draft: only publishing assigns a version number.
	version_number: number | null;
	// The newest published number (`null` before the first publish); a draft
	// publishes as this + 1.
	latest_version_number: number | null;
	changelog: JSONContent | null;
	// Only ever true for the template's creator: they're served their unpublished
	// draft when one exists, while everyone else gets the latest published version.
	is_draft: boolean;
	layout: SheetSchema;
	status: SheetTemplateStatus;
	// Only filled on a draft: fields in the latest published version the draft
	// no longer has, or has `moved` so saved values won't follow. `label` is the
	// field's value path, e.g. `abilities.str`.
	removed_fields: { id: string; label: string; moved: boolean }[];
	// Only filled by the GET; the save/publish/discard responses leave it out.
	favorited?: boolean | null;
};

export const sheetTemplateQueryOptions = (templateId: number) =>
	queryOptions({
		queryKey: ["sheetTemplate", templateId],
		queryFn: async (): Promise<SheetTemplate> => {
			const res = await apiFetch(`/sheet_templates/${templateId}`);
			if (!res.ok) {
				const { errors } = await res.json();
				throw new ApiError(res.status, errors);
			}
			return res.json();
		},
	});

export type PublishedSheetTemplateVersion = {
	number: number;
	published_at: string;
	changelog: JSONContent | null;
};

// Published versions only, newest first.
export const sheetTemplateVersionsQueryOptions = (templateId: number) =>
	queryOptions({
		queryKey: ["sheetTemplate", templateId, "versions"],
		queryFn: async (): Promise<PublishedSheetTemplateVersion[]> => {
			const res = await apiFetch(`/sheet_templates/${templateId}/versions`);
			if (!res.ok) {
				const { errors } = await res.json();
				throw new ApiError(res.status, errors);
			}
			return (await res.json()).versions;
		},
	});

export const createSheetTemplate = async (
	data: NewSheetTemplateInput,
): Promise<{ id: number }> => {
	const res = await apiFetch("/sheet_templates/", {
		method: "POST",
		body: JSON.stringify(data),
	});
	if (!res.ok) {
		const { errors } = await res.json();
		throw new ApiError(res.status, errors);
	}
	return res.json();
};

// Copies a published version (the latest unless `version` is given) into a new
// draft template owned by the caller. A deleted template's copy is published as v1
// instead, and `characters` lists the caller's characters on the copied
// version, which can move to it.
export const copySheetTemplate = async (
	templateId: number,
	version?: number,
): Promise<{ id: number; characters: { id: number; label: string }[] }> => {
	const qs = version === undefined ? "" : `?version=${version}`;
	const res = await apiFetch(`/sheet_templates/${templateId}/copy${qs}`, {
		method: "POST",
	});
	if (!res.ok) {
		const { errors } = await res.json();
		throw new ApiError(res.status, errors);
	}
	return res.json();
};

// Undoes the creator's delete; the template comes back with its versions.
export const restoreSheetTemplate = async (templateId: number): Promise<void> => {
	const res = await apiFetch(`/sheet_templates/${templateId}/restore`, {
		method: "POST",
	});
	if (!res.ok) {
		const { errors } = await res.json();
		throw new ApiError(res.status, errors);
	}
};

export type LibrarySheetTemplate = {
	id: number;
	name: string;
	system: { id: string; name: string; has_logo: boolean };
	creator: { id: number; username: string };
	description: JSONContent | null;
	status: SheetTemplateStatus;
	favorited: boolean;
};

export type GetSheetTemplateLibraryResponse = {
	sheet_templates: LibrarySheetTemplate[];
	total: number;
	page: number;
};

export const sheetTemplateLibraryQueryOptions = (
	params: { search?: string; systems?: string[]; page?: number } = {},
) =>
	queryOptions({
		queryKey: ["sheetTemplates", "library", params],
		queryFn: async (): Promise<GetSheetTemplateLibraryResponse> => {
			const search = new URLSearchParams();
			if (params.search) search.set("search", params.search);
			for (const systemId of params.systems ?? []) search.append("systems", systemId);
			if (params.page) search.set("page", String(params.page));
			const qs = search.toString();
			const res = await apiFetch(`/sheet_templates/library${qs ? `?${qs}` : ""}`);
			if (!res.ok) {
				const { errors } = await res.json();
				throw new ApiError(res.status, errors);
			}
			return res.json();
		},
		placeholderData: keepPreviousData,
	});

export const toggleSheetTemplateFavorite = async (
	templateId: number,
): Promise<{ favorited: boolean }> => {
	const res = await apiFetch(`/sheet_templates/${templateId}/toggle_favorite`, {
		method: "PATCH",
	});
	if (!res.ok) {
		const { errors } = await res.json();
		throw new ApiError(res.status, errors);
	}
	return res.json();
};

export const deleteSheetTemplate = async (templateId: number): Promise<void> => {
	const res = await apiFetch(`/sheet_templates/${templateId}`, { method: "DELETE" });
	if (!res.ok) {
		const { errors } = await res.json();
		throw new ApiError(res.status, errors);
	}
};

export const updateSheetTemplate = async (
	templateId: number,
	data: {
		name: string;
		description: JSONContent | null;
		layout: SheetSchema;
		changelog: JSONContent | null;
	},
): Promise<SheetTemplate> => {
	const res = await apiFetch(`/sheet_templates/${templateId}`, {
		method: "PATCH",
		body: JSON.stringify(data),
	});
	if (!res.ok) {
		const { errors } = await res.json();
		throw new ApiError(res.status, errors);
	}
	return res.json();
};

export const updateSheetTemplateStatus = async (
	templateId: number,
	status: "private" | "public",
): Promise<SheetTemplate> => {
	const res = await apiFetch(`/sheet_templates/${templateId}/status`, {
		method: "PATCH",
		body: JSON.stringify({ status }),
	});
	if (!res.ok) {
		const { errors } = await res.json();
		throw new ApiError(res.status, errors);
	}
	return res.json();
};

// Returns the latest published version, which the template falls back to.
export const discardSheetTemplateDraft = async (
	templateId: number,
): Promise<SheetTemplate> => {
	const res = await apiFetch(`/sheet_templates/${templateId}/draft`, {
		method: "DELETE",
	});
	if (!res.ok) {
		const { errors } = await res.json();
		throw new ApiError(res.status, errors);
	}
	return res.json();
};

export type PublishSheetTemplateResponse = SheetTemplate & {
	// Field ids new to / missing from this version, relative to the previously
	// published one.
	added_field_ids: string[];
	removed_field_ids: string[];
};

export const publishSheetTemplate = async (
	templateId: number,
): Promise<PublishSheetTemplateResponse> => {
	const res = await apiFetch(`/sheet_templates/${templateId}/publish`, {
		method: "POST",
	});
	if (!res.ok) {
		const { errors } = await res.json();
		throw new ApiError(res.status, errors);
	}
	return res.json();
};
