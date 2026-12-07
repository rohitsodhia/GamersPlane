import clsx from "clsx";
import {
	type CSSProperties,
	type ReactNode,
	useCallback,
	useRef,
	useSyncExternalStore,
} from "react";
import { type Expr, evaluate, FormulaError } from "./formula";
import { useRefResolver } from "./loop-context";
import { useSheetSubscribe } from "./sheet-values";
import { filterUtilityClasses, resolveStyles } from "./style-allowlist";
import type { StyleBundle, StyleWhen } from "./types";

/**
 * A formula that throws `FormulaError` counts as falsy (DEV-warned), like
 * `computed`. Active class tokens are filtered to the `char-sheet-*` allowlist,
 * as for a static `class`.
 */
export function resolveWhen(
	classWhen: Record<string, Expr> | undefined,
	styleWhen: StyleWhen[] | undefined,
	resolve: (ref: string) => unknown,
	context: string,
): { classes: string[]; styleBundle: StyleBundle } {
	const truthy = (expr: Expr): boolean => {
		try {
			return Boolean(evaluate(expr, resolve));
		} catch (err) {
			if (import.meta.env.DEV && err instanceof FormulaError) {
				console.warn(`[sheet] ${context}: when-condition: ${err.message}`);
			}
			return false;
		}
	};

	const classes = classWhen
		? filterUtilityClasses(
				Object.keys(classWhen).filter((token) => truthy(classWhen[token])),
				context,
			)
		: [];
	const styleBundle: StyleBundle = styleWhen
		? Object.assign(
				{},
				...styleWhen.filter((entry) => truthy(entry.when)).map((entry) => entry.styles),
			)
		: {};

	return { classes, styleBundle };
}

interface WhenStyledProps {
	classWhen?: Record<string, Expr>;
	styleWhen?: StyleWhen[];
	base: { className?: string; style?: CSSProperties };
	/** Path string, for DEV warnings only. */
	context: string;
	children: (merged: { className?: string; style?: CSSProperties }) => ReactNode;
}

/**
 * Subscribes to the whole sheet, like `computed`, because a condition's refs can
 * see any write. Returns a stable merged object while the active set is
 * unchanged, so it is safe as a `useSyncExternalStore` snapshot.
 */
export function WhenStyled({
	classWhen,
	styleWhen,
	base,
	context,
	children,
}: WhenStyledProps) {
	const resolve = useRefResolver();
	const subscribe = useSheetSubscribe();

	const cache = useRef<{
		key: string;
		merged: { className?: string; style?: CSSProperties };
	} | null>(null);

	const getSnapshot = useCallback(() => {
		const { classes, styleBundle } = resolveWhen(
			classWhen,
			styleWhen,
			resolve,
			context,
		);
		const condStyle = resolveStyles(styleBundle, context);
		const key = JSON.stringify([
			classes,
			condStyle ?? null,
			base.className ?? null,
			base.style ?? null,
		]);
		if (cache.current?.key !== key) {
			cache.current = {
				key,
				merged: {
					className: clsx(base.className, classes) || undefined,
					style: base.style || condStyle ? { ...base.style, ...condStyle } : undefined,
				},
			};
		}
		return cache.current.merged;
	}, [resolve, classWhen, styleWhen, base.className, base.style, context]);

	const merged = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
	return <>{children(merged)}</>;
}
