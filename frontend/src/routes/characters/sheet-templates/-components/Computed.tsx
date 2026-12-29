import clsx from "clsx";
import {
	type CSSProperties,
	useCallback,
	useEffect,
	useId,
	useLayoutEffect,
	useSyncExternalStore,
} from "react";
import styles from "./char-sheet.module.css";
import { dependsOnItself, formulaReads, registerComputed } from "./computed-cycles";
import type { DesignNodeProps } from "./design-node";
import {
	type Expr,
	evaluate,
	FormulaError,
	type FormulaValue,
	formatSigned,
} from "./formula";
import { useLoopContext, useRefResolver } from "./loop-context";
import {
	useScope,
	useScopedPath,
	useSheetMode,
	useSheetStore,
	useSheetSubscribe,
} from "./sheet-values";
import type { ComputedFormat } from "./types";

interface ComputedProps extends DesignNodeProps {
	name: string;
	formula: Expr;
	format?: ComputedFormat;
	className?: string;
	style?: CSSProperties;
}

/**
 * In edit mode the result is written back to the store under `name` so other
 * formulas and the saved character can read it. Display mode only reads: a
 * missing result is filled once before first render (see `display-values.ts`).
 */
export function Computed({
	name,
	formula,
	format,
	className,
	style,
	"data-sheet-node": sheetNode,
}: ComputedProps) {
	const domId = useId();
	const mode = useSheetMode();
	const store = useSheetStore();
	const selfPath = useScopedPath(name);
	const resolve = useRefResolver();
	const subscribe = useSheetSubscribe();

	const getSnapshot = useCallback((): FormulaValue => {
		try {
			return evaluate(formula, resolve);
		} catch (err) {
			if (import.meta.env.DEV && err instanceof FormulaError) {
				console.warn(`[sheet] computed "${name}": ${err.message}`);
			}
			return 0;
		}
	}, [resolve, formula, name]);

	// Primitive result — useSyncExternalStore's Object.is check makes it stable
	// across renders when nothing changed, so no extra memo is needed.
	const value = useSyncExternalStore(subscribe, getSnapshot);

	const scope = useScope();
	const loop = useLoopContext();
	// A layout effect, so every computed field is registered before any writes.
	useLayoutEffect(() => {
		if (mode !== "edit") return;
		return registerComputed(store, selfPath, formulaReads(store, formula, scope, loop));
	}, [mode, store, selfPath, formula, scope, loop]);

	useEffect(() => {
		if (mode !== "edit" || store.get(selfPath) === value) return;
		if (dependsOnItself(store, selfPath)) {
			if (import.meta.env.DEV) {
				console.warn(
					`[sheet] computed "${name}" depends on itself, so its result isn't saved`,
				);
			}
			return;
		}
		store.set(selfPath, value);
	}, [mode, store, selfPath, value, name]);

	return (
		<div
			className={clsx(styles["field"], styles["field--text"], className)}
			style={style}
			data-sheet-node={sheetNode}
		>
			<span id={domId} className={clsx(styles["value"], styles["text-value"])}>
				{formatValue(value, format)}
			</span>
		</div>
	);
}

function formatValue(value: FormulaValue, format: ComputedFormat = "number"): string {
	if (typeof value === "boolean") return value ? "yes" : "no";
	if (Number.isNaN(value)) return "";
	// 3 * 0.1 is 0.30000000000000004; integers are exact and can exceed 12 digits.
	const shown = Number.isInteger(value) ? value : Number(value.toPrecision(12));
	if (format === "signed") return formatSigned(shown);
	return String(shown);
}
