import type { Expr } from "../-components/formula";
import { parseFormula, printFormula } from "../-components/formula-text";
import type { NodePath } from "../-components/node-path";
import type { SheetElement } from "../-components/types";
import { FormulaField } from "./FormulaField";
import { refContext } from "./field-refs";
import { formulaCycle } from "./formula-cycles";
import { isComputed } from "./group-field";
import { getNode, type Layout } from "./paths";
import { useDraft } from "./use-draft";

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
	const node = getNode(schema, selection);
	const text = node ? formulaText(node) : null;
	const draft = useDraft(text ?? "");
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
			draft.accept();
			return;
		}
		const result = check(raw);
		if ("error" in result) {
			draft.reject(raw, result.error);
			return;
		}
		draft.accept();
		onSetKey("formula", result.expr);
	};

	const formula = (node as { formula: Expr }).formula;

	return (
		<FormulaField
			id="builder-field-formula"
			name="builder_text_formula"
			label="Formula"
			value={draft.value}
			required
			// A formula written in the Code tab is checked too.
			error={draft.error ?? cycleError(formula)}
			formula={formula}
			context={context}
			omit={node}
			validate={(raw) => {
				const result = check(raw);
				return "error" in result ? result.error : null;
			}}
			onCommit={commit}
			// A new calculated field's formula.
			emptyValue="0"
		/>
	);
}
