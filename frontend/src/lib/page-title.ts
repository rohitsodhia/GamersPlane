const SITE_NAME = "Gamers' Plane";

export function formatPageTitle(title?: string | null): string {
	return title ? `${title} | ${SITE_NAME}` : SITE_NAME;
}

// The titles and descriptions of the static pages are duplicated in
// STATIC_PAGES in api/src/app/seo/routes.py (used for link-preview cards); keep
// the two in step.
export function pageHead(title?: string | null, description?: string | null) {
	return {
		meta: [
			{ title: formatPageTitle(title) },
			...(description ? [{ name: "description", content: description }] : []),
		],
	};
}

export function pageTitle(title?: string | null) {
	return pageHead(title);
}
