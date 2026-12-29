import type { ComponentProps } from "react";
import type { Expr } from "../-components/formula";
import type { SheetElement } from "../-components/types";
import { FormulaSyntaxHelp } from "./FormulaSyntaxHelp";
import { availableRefs, type RefContext, refProblem } from "./field-refs";
import { formulaRefs } from "./formula-cycles";
import { TemplateField } from "./TemplateField";

const writeRef = (ref: string) => ref;

// A name, a number, or a `)` can't be followed directly by another value.
function addPlus(before: string): string {
	if (!/[A-Za-z0-9_)]\s*$/.test(before)) return "";
	return /\s$/.test(before) ? "+ " : " + ";
}

/** A `TemplateField` for a formula typed as text. */
export function FormulaField({
	formula,
	context,
	omit,
	...props
}: Omit<
	ComponentProps<typeof TemplateField>,
	"warnings" | "getGroups" | "help" | "writeRef" | "separator"
> & {
	/** The stored tree, whose refs are checked. */
	formula: Expr;
	context: RefContext;
	/** A field the menu leaves out. */
	omit?: SheetElement;
}) {
	const warnings = [...new Set(formulaRefs(formula))].flatMap((ref) => {
		const problem = refProblem(ref, context);
		return problem ? [`${ref} doesn't resolve: ${problem}.`] : [];
	});

	return (
		<TemplateField
			{...props}
			warnings={warnings}
			getGroups={() =>
				availableRefs(context).map((group) => ({
					...group,
					fields: group.fields.filter(
						(field) =>
							(!omit || field.node !== omit) && field.node?.type !== "textarea",
					),
				}))
			}
			help={<FormulaSyntaxHelp />}
			writeRef={writeRef}
			separator={addPlus}
		/>
	);
}
