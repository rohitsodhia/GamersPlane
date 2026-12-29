import { DESCRIPTORS } from "./descriptors";
import { getNode, type Layout } from "./paths";
import {
	collectRequired,
	REQUIRED_FIELDS,
	REQUIRED_NAMES,
	type RequiredName,
	requiredLabel,
} from "./required";
import { nodeLabel } from "./targets";

/**
 * Why the template can't be published yet, with the fields that can simply be
 * added.
 */
export function requiredNotice(
	layout: Layout,
): { message: string; addable: RequiredName[] } | null {
	const found = collectRequired(layout);
	const missing = REQUIRED_NAMES.filter((key) => found[key].matches.length === 0);
	const clashes = REQUIRED_NAMES.flatMap((key) =>
		found[key].conflicts.map((path) => {
			const node = getNode(layout, path);
			const subject = node ? nodeLabel(node) : `An element named "${key}"`;
			return `${subject} uses the name the ${requiredLabel(key)} field needs, and that field has to be of type ${DESCRIPTORS[REQUIRED_FIELDS[key]].label}`;
		}),
	);
	const duplicated = REQUIRED_NAMES.filter((key) => found[key].matches.length > 1);
	const problems: string[] = [];
	if (clashes.length > 0) {
		problems.push(`${clashes.join(". ")}. Rename or delete it first.`);
	}
	if (duplicated.length > 0) {
		const counts = duplicated
			.map((key) => `${found[key].matches.length} ${requiredLabel(key)} fields`)
			.join(" and ");
		const extras = duplicated.reduce(
			(sum, key) => sum + found[key].matches.length - 1,
			0,
		);
		const allowed = duplicated.length > 1 ? "one of each" : "one";
		problems.push(
			`${clashes.length > 0 ? "It also" : "it"} has ${counts}, and only ${allowed} is allowed. Delete the ${extras > 1 ? "extras" : "extra one"} first.`,
		);
	}
	if (problems.length > 0) {
		return {
			message: `This template can't be published: ${problems.join(" ")}`,
			addable: [],
		};
	}
	if (missing.length === 0) return null;
	const wanted = missing.map((key) => `a ${requiredLabel(key)} field`).join(" and ");
	return {
		message: `This template can't be published until it has ${wanted}.`,
		addable: missing,
	};
}
