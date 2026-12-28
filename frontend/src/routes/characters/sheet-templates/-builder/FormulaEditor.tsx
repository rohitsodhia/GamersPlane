import { useState } from "react";
import type { Expr } from "../-components/formula";
import { parseFormula, printFormula } from "../-components/formula-text";
import type { SheetElement } from "../-components/types";
import { FormulaSyntaxHelp } from "./FormulaSyntaxHelp";
import { availableRefs, refContext, refProblem } from "./field-refs";
import { formulaCycle, formulaRefs } from "./formula-cycles";
import { isComputed } from "./group-field";
import { getNode, type Layout, type NodePath } from "./paths";
import { TemplateField } from "./TemplateField";

const writeRef = (ref: string) => ref;

// A name, a number, or a `)` can't be followed directly by another value.
function addPlus(before: string): string {
	if (!/[A-Za-z0-9_)]\s*$/.test(before)) return "";
	return /\s$/.test(before) ? "+ " : " + ";
}

/** The formula as text, or `null` when only the Code tab can show it. */
function formulaText(node: SheetElement): string | null {
	return isComputed(node) ? printFormula((node as { formula: Expr }).formula) : null;
}

export const hasFormulaEditor = (node: SheetElement) => formulaText(node) !== null;

export function FormulaEditor({
	schema,
	selection,
	onSetKey,
}: {
	schema: Layout;
	selection: NodePath;
	onSetKey: (key: string, value: unknown) => void;
}) {
	// `at` is the stored text the draft was rejected against; an undo drops it.
	const [rejected, setRejected] = useState<{ at: string; error: string } | null>(null);
	const node = getNode(schema, selection);
	const text = node ? formulaText(node) : null;
	if (!node || text === null) return null;

	const context = refContext(schema, selection, "formula");

	const cycleError = (expr: unknown) => {
		const chain = formulaCycle(schema, selection, expr);
		return chain ? `This formula depends on itself: ${chain.join(" → ")}.` : null;
	};

	const check = (raw: string): { expr: Expr } | { error: string } => {
		const parsed = parseFormula(raw);
		if ("error" in parsed) return parsed;
		const error = cycleError(parsed.expr);
		return error ? { error } : parsed;
	};

	const commit = (raw: string) => {
		if (raw.trim() === text) {
			setRejected(null);
			return;
		}
		const result = check(raw);
		if ("error" in result) {
			setRejected({ at: text, error: result.error });
			return;
		}
		setRejected(null);
		onSetKey("formula", result.expr);
	};

	const formula = (node as { formula: Expr }).formula;
	const warnings = [...new Set(formulaRefs(formula))].flatMap((ref) => {
		const problem = refProblem(ref, context);
		return problem ? [`${ref} doesn't resolve: ${problem}.`] : [];
	});

	return (
		<TemplateField
			id="builder-field-formula"
			name="builder_text_formula"
			label="Formula"
			value={text}
			required
			// A formula written in the Code tab is checked too.
			error={rejected?.at === text ? rejected.error : cycleError(formula)}
			warnings={warnings}
			validate={(raw) => {
				const result = check(raw);
				return "error" in result ? result.error : null;
			}}
			onCommit={commit}
			getGroups={() =>
				availableRefs(context).map((group) => ({
					...group,
					fields: group.fields.filter(
						(field) => field.node !== node && field.node?.type !== "textarea",
					),
				}))
			}
			help={<FormulaSyntaxHelp />}
			writeRef={writeRef}
			separator={addPlus}
			// A new calculated field's formula.
			emptyValue="0"
		/>
	);
}
