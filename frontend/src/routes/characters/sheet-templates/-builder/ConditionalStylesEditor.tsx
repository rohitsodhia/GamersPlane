import type { ReactNode } from "react";
import { parseFormula, printFormula } from "../-components/formula-text";
import type { NodePath } from "../-components/node-path";
import type { SheetElement, StyleWhen } from "../-components/types";
import styles from "./builder.module.css";
import { complexKeysFor, takesConditions } from "./descriptors";
import { FormulaField } from "./FormulaField";
import { type RefContext, refContext } from "./field-refs";
import { type Identity, ListEditor, useRowBox } from "./ListEditor";
import type { Layout } from "./paths";
import { formatStyles, keepsStyles, parseStyles, stylesProblem } from "./style-text";
import { useDraft } from "./use-draft";

const NO_RULES: readonly StyleWhen[] = [];

// Two rules can be alike in every part, and matching those by content would
// trade their rows when one is edited, so rows follow position.
const IDENTITIES: readonly Identity<StyleWhen>[] = [];

export const hasConditionalStylesEditor = (node: SheetElement) =>
	takesConditions(node) && !complexKeysFor(node).includes("style_when");

function RuleRow({
	rule,
	index,
	context,
	onChange,
	actions,
}: {
	rule: StyleWhen;
	index: number;
	context: RefContext;
	onChange: (next: StyleWhen) => void;
	actions: ReactNode;
}) {
	const number = index + 1;
	const id = `builder-field-style_when-${index}`;
	const text = printFormula(rule.when) ?? "";
	const when = useDraft(text);

	const commitWhen = (raw: string) => {
		if (raw.trim() === text) {
			when.accept();
			return;
		}
		const parsed = parseFormula(raw);
		if ("error" in parsed) {
			when.reject(raw, parsed.error);
			return;
		}
		when.accept();
		// The same formula, spaced differently. Its tree may order keys another way
		// than the stored one, so the text is what to compare.
		if (printFormula(parsed.expr) === text) return;
		onChange({ ...rule, when: parsed.expr });
	};

	const stylesBox = useRowBox({
		id: `${id}-styles`,
		name: `builder_style_when_${index}_styles`,
		"aria-label": `CSS styles, rule ${number}`,
		type: "text",
		autoComplete: "off",
		spellCheck: false,
		placeholder: "color: red; padding: 0.5rem",
		errorId: `${id}-styles-error`,
		value: formatStyles(rule.styles),
		problem: stylesProblem(rule.styles),
		check: (raw) => {
			if (keepsStyles(raw, rule.styles)) return null;
			const parsed = parseStyles(raw);
			return parsed.ok ? null : parsed.error;
		},
		onChange: (raw) => {
			if (keepsStyles(raw, rule.styles)) return;
			const parsed = parseStyles(raw);
			// A rule must have `styles`, so an emptied box leaves an empty object.
			if (parsed.ok) onChange({ ...rule, styles: parsed.value ?? {} });
		},
	});

	return (
		<>
			<div className={styles["rule-fields"]}>
				<div className={styles["rule-when"]}>
					<FormulaField
						id={`${id}-when`}
						name={`builder_style_when_${index}_when`}
						label="When"
						ariaLabel={`When, rule ${number}`}
						value={when.value}
						required
						error={when.error}
						formula={rule.when}
						context={context}
						validate={(raw) => {
							const parsed = parseFormula(raw);
							return "error" in parsed ? parsed.error : null;
						}}
						onCommit={commitWhen}
						// A new rule's condition.
						emptyValue="true"
					/>
					{rule.when === true ? (
						<p className={styles["field-note"]}>Always applies</p>
					) : null}
				</div>
				<div className={styles["roll-template"]}>
					<label htmlFor={`${id}-styles`}>CSS styles</label>
					{stylesBox.input}
					{stylesBox.error}
				</div>
			</div>
			{actions}
		</>
	);
}

/** An element's `style_when` rules. */
export function ConditionalStylesEditor({
	schema,
	selection,
	node,
	onSetKey,
}: {
	schema: Layout;
	selection: NodePath;
	node: SheetElement;
	onSetKey: (key: string, value: unknown) => void;
}) {
	const rules = node.style_when ?? NO_RULES;
	const context = refContext(schema, selection, "styling");
	const write = (next: readonly StyleWhen[]) =>
		onSetKey("style_when", next.length > 0 ? next : undefined);

	return (
		<div className={styles["conditional-styles"]}>
			<ListEditor
				legend="Conditional styles"
				noun="rule"
				entries={rules}
				identities={IDENTITIES}
				newEntry={(): StyleWhen => ({ when: true, styles: {} })}
				onChange={write}
				renderRow={(rule, index, actions) => (
					<RuleRow
						rule={rule}
						index={index}
						context={context}
						onChange={(changed) => {
							if (JSON.stringify(changed) === JSON.stringify(rule)) return;
							write(rules.map((other, i) => (i === index ? changed : other)));
						}}
						actions={actions}
					/>
				)}
			>
				{rules.length > 0 ? (
					<p className={styles["field-note"]}>
						Later rules win when two set the same property. The canvas uses default
						values, so use Preview to try values.
					</p>
				) : null}
			</ListEditor>
		</div>
	);
}
