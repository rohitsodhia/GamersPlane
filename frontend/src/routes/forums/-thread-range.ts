export type PageRange = { first: number; last: number };

export type LoadDirection = "previous" | "more";

export function rangePages({ first, last }: PageRange): number[] {
	return Array.from({ length: last - first + 1 }, (_, i) => first + i);
}

export function extendRange(
	range: PageRange,
	direction: LoadDirection,
	numPages: number,
): PageRange {
	if (direction === "previous") {
		return range.first > 1 ? { ...range, first: range.first - 1 } : range;
	}
	return range.last < numPages ? { ...range, last: range.last + 1 } : range;
}

// Posts alternate sides by their place in the whole thread, not in their page.
export function threadPostIndex(page: number, index: number, perPage: number) {
	return (page - 1) * perPage + index;
}
