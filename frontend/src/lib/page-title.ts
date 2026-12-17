const SITE_NAME = "Gamers' Plane";

export function formatPageTitle(title?: string | null): string {
	return title ? `${title} | ${SITE_NAME}` : SITE_NAME;
}

export function pageTitle(title?: string | null) {
	return { meta: [{ title: formatPageTitle(title) }] };
}
