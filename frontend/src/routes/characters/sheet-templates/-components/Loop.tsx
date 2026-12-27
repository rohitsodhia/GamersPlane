import clsx from "clsx";
import {
	type CSSProperties,
	type ReactNode,
	useCallback,
	useMemo,
	useSyncExternalStore,
} from "react";
import styles from "./char-sheet.module.css";
import type { DesignNodeProps } from "./design-node";
import { type Expr, evaluate, FormulaError, type RefResolver } from "./formula";
import { LoopIterationProvider, useListMode, useRefResolver } from "./loop-context";
import { useSheetSubscribe } from "./sheet-values";
import type { SheetElement, StyleWhen } from "./types";
import { WhenStyled } from "./when-styling";

/** Hard ceiling on a `loop`'s iteration count, so a runaway formula can't hang. */
export const MAX_LOOP_ITERATIONS = 200;

/**
 * Floors and clamps to `[0, MAX_LOOP_ITERATIONS]`; a non-finite / negative
 * result or malformed formula yields 0 (DEV-warned).
 */
export function resolveLoopCount(
	count: number | Expr,
	resolve: RefResolver,
	context: string,
): number {
	let raw: number;
	if (typeof count === "number") {
		raw = count;
	} else {
		try {
			raw = Number(evaluate(count, resolve));
		} catch (err) {
			if (import.meta.env.DEV && err instanceof FormulaError) {
				console.warn(`[sheet] ${context}: loop count: ${err.message}`);
			}
			return 0;
		}
	}
	if (!Number.isFinite(raw) || raw <= 0) return 0;
	return Math.min(Math.floor(raw), MAX_LOOP_ITERATIONS);
}

export interface LoopIteration {
	index: number;
	/** The `items` entry for this iteration, or null for a `count` loop. */
	item: Record<string, unknown> | null;
}

/**
 * Flattens a `loop`'s two authoring forms into the iteration list the component
 * renders. `items` wins if both are set (DEV-warned); neither set renders
 * nothing (DEV-warned). Both forms are capped at `MAX_LOOP_ITERATIONS`.
 */
export function computeLoopIterations(
	spec: {
		items?: readonly Record<string, unknown>[];
		count?: number | Expr;
	},
	resolve: RefResolver,
	context: string,
): LoopIteration[] {
	if (spec.items != null) {
		if (spec.count != null && import.meta.env.DEV) {
			console.warn(
				`[sheet] ${context}: loop has both "items" and "count"; ignoring "count"`,
			);
		}
		return spec.items
			.slice(0, MAX_LOOP_ITERATIONS)
			.map((item, index) => ({ index, item }));
	}
	if (spec.count == null) {
		if (import.meta.env.DEV) {
			console.warn(
				`[sheet] ${context}: loop has neither "items" nor "count"; nothing to render`,
			);
		}
		return [];
	}
	const n = resolveLoopCount(spec.count, resolve, context);
	return Array.from({ length: n }, (_, index) => ({ index, item: null }));
}

interface LoopProps extends DesignNodeProps {
	items?: Record<string, string | number | boolean | null>[];
	count?: number | Expr;
	template: SheetElement[];
	itemClassName?: string;
	itemStyle?: CSSProperties;
	/** Per-iteration conditional class (the node's `class_when`), evaluated with `$index` in scope. */
	classWhen?: Record<string, Expr>;
	styleWhen?: StyleWhen[];
	/** Node path, for DEV warnings. */
	context: string;
	/** Design mode: renders one iteration when there would be none, so the template stays selectable. */
	design?: boolean;
	renderBody: (cell: SheetElement, index: number, cellIndex: number) => ReactNode;
}

/**
 * Repeats `template` once per iteration (see `LoopElement`). Adds no value scope
 * — it only wraps each iteration in a `LoopIterationProvider` so the body can
 * read `$index` (and, for the `items` form, the entry's fields). Inside a `list`
 * each iteration is an `<li>`; otherwise a block `loop-item` element.
 * The node's `class` / `styles` / `class_when` / `style_when` apply per
 * iteration (so a condition can key off `$index`), not to any outer container —
 * there is none; wrap the `loop` in a `section` / `group` for layout.
 */
export function Loop({
	items,
	count,
	template,
	itemClassName,
	itemStyle,
	classWhen,
	styleWhen,
	context,
	design,
	renderBody,
	"data-sheet-node": sheetNode,
}: LoopProps) {
	const resolve = useRefResolver();
	const inList = useListMode();

	// Only a formula `count` is dynamic; `items` and a literal `count` are fixed
	// by the schema. Subscribe to the whole sheet so a formula recomputes when a
	// referenced field changes; the snapshot is a number, so it stays stable.
	const isDynamicCount = items == null && count != null && typeof count !== "number";
	const subscribe = useSheetSubscribe();
	const readDynamicCount = useCallback(
		() => (isDynamicCount ? resolveLoopCount(count as Expr, resolve, context) : 0),
		[isDynamicCount, count, resolve, context],
	);
	const dynamicCount = useSyncExternalStore(
		subscribe,
		readDynamicCount,
		readDynamicCount,
	);

	const iterations = useMemo(
		() =>
			computeLoopIterations(
				{ items, count: isDynamicCount ? dynamicCount : (count as number | undefined) },
				resolve,
				context,
			),
		[items, count, isDynamicCount, dynamicCount, resolve, context],
	);
	const shown: LoopIteration[] =
		design && iterations.length === 0 ? [{ index: 0, item: null }] : iterations;

	const ItemTag = inList ? "li" : "div";
	const baseClassName =
		clsx(!inList && styles["loop-item"], itemClassName) || undefined;
	const hasWhen = classWhen != null || styleWhen != null;

	return (
		<>
			{shown.map(({ index, item }) => (
				<LoopIterationProvider key={index} index={index} item={item}>
					{hasWhen ? (
						<WhenStyled
							classWhen={classWhen}
							styleWhen={styleWhen}
							base={{ className: baseClassName, style: itemStyle }}
							context={`${context}[${index}]`}
						>
							{(merged) => (
								<ItemTag {...merged} data-sheet-node={sheetNode}>
									{template.map((cell, ci) => renderBody(cell, index, ci))}
								</ItemTag>
							)}
						</WhenStyled>
					) : (
						<ItemTag
							className={baseClassName}
							style={itemStyle}
							data-sheet-node={sheetNode}
						>
							{template.map((cell, ci) => renderBody(cell, index, ci))}
						</ItemTag>
					)}
				</LoopIterationProvider>
			))}
		</>
	);
}
