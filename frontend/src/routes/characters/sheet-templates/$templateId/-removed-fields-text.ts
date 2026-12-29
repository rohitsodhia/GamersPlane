import type { SheetTemplate } from "#/queries/sheetTemplate";

type RemovedFields = SheetTemplate["removed_fields"];

function split(fields: RemovedFields) {
	return {
		removed: fields.filter((field) => !field.moved),
		moved: fields.filter((field) => field.moved),
	};
}

const labels = (fields: RemovedFields) => fields.map((field) => field.label).join(", ");

const itOrThem = (fields: RemovedFields) => (fields.length === 1 ? "it" : "them");

/** The warning shown on a draft whose `removed_fields` isn't empty. */
export function draftWarning(fields: RemovedFields): string {
	const { removed, moved } = split(fields);
	const aField = (list: RemovedFields) => (list.length === 1 ? "a field" : "fields");
	const removes = `This draft removes ${aField(removed)} from the published version: ${labels(removed)}`;
	if (moved.length === 0) return removes;
	const lead =
		removed.length === 0
			? `This draft moves ${moved.length === 1 ? "a published field" : "published fields"}`
			: `${removes}. It also moves ${aField(moved)}`;
	return `${lead}: ${labels(moved)}. Characters' saved values for ${itOrThem(moved)} won't carry over.`;
}

/** What publishing asks the author to confirm. */
export function publishWarning(fields: RemovedFields): string {
	const { removed, moved } = split(fields);
	const thisField = (list: RemovedFields) =>
		list.length === 1 ? "this field" : "these fields";
	const sentences: string[] = [];
	if (removed.length > 0) {
		sentences.push(
			`Publishing will remove ${thisField(removed)}: ${labels(removed)}.`,
			`Characters moved to the new version will lose their values in ${itOrThem(removed)}.`,
		);
	}
	if (moved.length > 0) {
		const lead = removed.length > 0 ? "It will also" : "Publishing will";
		sentences.push(
			`${lead} move ${thisField(moved)}: ${labels(moved)}.`,
			`Characters' saved values for ${itOrThem(moved)} won't carry over to the new version.`,
		);
	}
	return sentences.join(" ");
}
