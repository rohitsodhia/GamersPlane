import clsx from "clsx";
import {
	type CSSProperties,
	useCallback,
	useEffect,
	useId,
	useSyncExternalStore,
} from "react";
import styles from "./char-sheet.module.css";
import type { DesignNodeProps } from "./design-node";
import { type Expr, evaluate, FormulaError, type FormulaValue } from "./formula";
import { useRefResolver } from "./loop-context";
import {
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

	useEffect(() => {
		if (mode !== "edit") return;
		if (store.get(selfPath) !== value) store.set(selfPath, value);
	}, [mode, store, selfPath, value]);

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
	if (format === "signed") return value >= 0 ? `+${value}` : String(value);
	return String(value);
}
