// Limits mirror the API (api/src/app/systems/acp_schemas.py and publishers/schemas.py).
export const ID_PATTERN = /^[a-z0-9_]{1,20}$/;
export const ID_HINT =
	"Lowercase letters, numbers, and underscores, up to 20 characters.";
export const NAME_MAX = 40;
export const BASIC_LABEL_MAX = 100;
export const BASIC_URL_MAX = 500;
export const MAX_BASICS = 20;
export const PUBLISHER_WEBSITE_MAX = 200;
export const GENRE_MAX = 40;
export const LOGO_TYPES = ["image/png", "image/jpeg", "image/webp"];
export const LOGO_MAX_BYTES = 2 * 1024 * 1024;

/** Sort name follows the name until the user makes it differ from the lowercased name. */
export const followSortName = (
	previousName: string,
	sortName: string,
	nextName: string,
): string =>
	sortName === "" || sortName === previousName.toLowerCase()
		? nextName.toLowerCase()
		: sortName;

export const moveItem = <T>(items: T[], index: number, offset: -1 | 1): T[] => {
	const target = index + offset;
	if (index < 0 || index >= items.length || target < 0 || target >= items.length) {
		return items;
	}
	const next = [...items];
	[next[index], next[target]] = [next[target], next[index]];
	return next;
};

export const removeItem = <T>(items: T[], index: number): T[] =>
	items.filter((_, i) => i !== index);

export const validateSystemId = (id: string): string | undefined => {
	if (!id) return "ID is required.";
	if (!ID_PATTERN.test(id)) return ID_HINT;
	return undefined;
};

export const validateRequiredName = (
	name: string,
	label: string,
): string | undefined => {
	const trimmed = name.trim();
	if (!trimmed) return `${label} is required.`;
	if (trimmed.length > NAME_MAX) {
		return `${label} must be ${NAME_MAX} characters or fewer.`;
	}
	return undefined;
};

export const validateHttpUrl = (value: string, max: number): string | undefined => {
	const trimmed = value.trim();
	if (/\s/.test(trimmed)) return "URL must not contain spaces.";
	if (trimmed.length > max) return `URL must be ${max} characters or fewer.`;
	let parsed: URL;
	try {
		parsed = new URL(trimmed);
	} catch {
		return "URL must be a valid http:// or https:// URL.";
	}
	if (!["http:", "https:"].includes(parsed.protocol) || !parsed.host) {
		return "URL must be a valid http:// or https:// URL.";
	}
	return undefined;
};

export type BasicRowErrors = { label?: string; url?: string };

export const validateBasicRow = (row: {
	label: string;
	url: string;
}): BasicRowErrors => {
	const errors: BasicRowErrors = {};
	const label = row.label.trim();
	if (!label) errors.label = "Label is required.";
	else if (label.length > BASIC_LABEL_MAX) {
		errors.label = `Label must be ${BASIC_LABEL_MAX} characters or fewer.`;
	}
	if (!row.url.trim()) errors.url = "URL is required.";
	else errors.url = validateHttpUrl(row.url, BASIC_URL_MAX);
	if (!errors.url) delete errors.url;
	return errors;
};

export const validateLogoFile = (file: {
	type: string;
	size: number;
}): string | undefined => {
	if (!LOGO_TYPES.includes(file.type))
		return "The logo must be a PNG, JPEG, or WebP image.";
	if (file.size > LOGO_MAX_BYTES) return "The logo must be 2MB or smaller.";
	return undefined;
};
