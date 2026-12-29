// Mirrors the API's limit for thread, post, and private message titles.
export const TITLE_MAX_LENGTH = 100;

export function titleError(value: string, maxLength: number) {
	const title = value.trim();
	if (!title) return "Title is required.";
	// Code points, as the API counts them.
	if (Array.from(title).length > maxLength)
		return `Title must be ${maxLength} characters or fewer.`;
	return undefined;
}

// A reply's title is often sent without ever being shown, so it has to fit.
export function toReplyTitle(title: string) {
	const reply = title.startsWith("Re: ") ? title : `Re: ${title}`;
	return Array.from(reply).slice(0, TITLE_MAX_LENGTH).join("").trimEnd();
}
