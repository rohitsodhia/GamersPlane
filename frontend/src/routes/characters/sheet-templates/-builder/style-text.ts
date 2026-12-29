// The text form of an element's `styles`: `color: red; padding: 0.5rem`.
import { splitTopLevel, styleProblem } from "../-components/style-allowlist";

type Declaration = { property: string; value: string } | { malformed: string };

function readDeclarations(text: string): Declaration[] {
	return splitTopLevel(text, ";").map((part) => {
		const colon = part.indexOf(":");
		const property = part.slice(0, Math.max(colon, 0)).trim();
		return property === "" || property.includes("(")
			? { malformed: part }
			: { property, value: part.slice(colon + 1).trim() };
	});
}

export function formatStyles(styles: unknown): string {
	return Object.entries(styles ?? {})
		.map(([property, value]) => `${property}: ${value}`)
		.join("; ");
}

/** Whether `styles` survives a trip through the text box unchanged. */
export function isTextStyles(styles: unknown): boolean {
	if (typeof styles !== "object" || styles === null || Array.isArray(styles)) {
		return false;
	}
	const entries = Object.entries(styles);
	// A one-line input drops line breaks.
	if (!entries.every(([, v]) => typeof v === "string" && !/[\r\n]/.test(v))) {
		return false;
	}
	const read = readDeclarations(formatStyles(styles));
	return (
		read.length === entries.length &&
		read.every((declaration, i) => {
			const [property, value] = entries[i];
			return (
				"property" in declaration &&
				declaration.property === property &&
				declaration.value === value
			);
		})
	);
}

/** The problems with a stored `styles` object, or `null`. */
export function stylesProblem(styles: unknown): string | null {
	const problems = Object.entries(styles ?? {}).flatMap(
		([property, value]) => styleProblem(property, value) ?? [],
	);
	return problems.length > 0 ? problems.join(" ") : null;
}

type ParsedStyles =
	| { ok: true; value: Record<string, string> | undefined }
	| { ok: false; error: string };

/**
 * Whether `text` says what `stored` already holds. Such text must not rewrite
 * the stored object, nor judge it again.
 */
export function keepsStyles(text: string, stored: unknown): boolean {
	if (text.trim() === formatStyles(stored).trim()) return true;
	const parsed = parseStyles(text);
	return parsed.ok && JSON.stringify(parsed.value) === JSON.stringify(stored);
}

/** All or nothing: one bad declaration rejects the text. A repeated property's last value wins. */
export function parseStyles(text: string): ParsedStyles {
	const styles: Record<string, string> = {};
	const problems: string[] = [];
	for (const declaration of readDeclarations(text)) {
		if ("malformed" in declaration) {
			problems.push(`"${declaration.malformed}" isn't "property: value".`);
			continue;
		}
		const { value } = declaration;
		const property = declaration.property.toLowerCase();
		const problem =
			value === "" ? `"${property}" needs a value.` : styleProblem(property, value);
		if (problem) problems.push(problem);
		else styles[property] = value;
	}
	if (problems.length > 0) return { ok: false, error: problems.join(" ") };
	return {
		ok: true,
		value: Object.keys(styles).length > 0 ? styles : undefined,
	};
}
