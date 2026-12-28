// A computed field writes its result back to the store, so one that reads its own
// result, directly or through others, would write forever. This tracks what each
// computed field reads so such a field can be left unwritten. Counting writes
// instead wouldn't do: React gives up after 50 nested updates, while a long
// chain of running totals legitimately writes one field dozens of times.

import { type Expr, evaluate } from "./formula";
import { createRefResolver } from "./loop-context";
import type { Path, Scope, SheetStore } from "./sheet-values";

type LoopCtx = Parameters<typeof createRefResolver>[2];

/** The store paths a computed field reads right now. */
type Reads = () => Path[];

const registries = new WeakMap<SheetStore, Map<string, Set<Reads>>>();

const keyOf = (path: Path) => path.join("\x1f");

export function formulaReads(
	store: SheetStore,
	formula: Expr,
	scope: Scope,
	loop: LoopCtx,
): Reads {
	return () => {
		const paths: Path[] = [];
		const resolve = createRefResolver(
			(path) => {
				paths.push(path);
				return store.get(path);
			},
			scope,
			loop,
		);
		try {
			evaluate(formula, resolve);
		} catch {
			// A malformed formula is never written through a cycle: it is always 0.
		}
		return paths;
	};
}

/** Returns the matching unregister. */
export function registerComputed(
	store: SheetStore,
	path: Path,
	reads: Reads,
): () => void {
	const fields = registries.get(store) ?? new Map<string, Set<Reads>>();
	registries.set(store, fields);
	const key = keyOf(path);
	const mine = fields.get(key) ?? new Set<Reads>();
	fields.set(key, mine.add(reads));
	return () => {
		mine.delete(reads);
		if (mine.size === 0) fields.delete(key);
	};
}

export function dependsOnItself(store: SheetStore, path: Path): boolean {
	const fields = registries.get(store);
	if (!fields) return false;
	const target = keyOf(path);
	const seen = new Set<string>();
	const pending = [target];
	for (let key = pending.pop(); key !== undefined; key = pending.pop()) {
		for (const reads of fields.get(key) ?? []) {
			for (const read of reads()) {
				const next = keyOf(read);
				if (next === target) return true;
				if (!seen.has(next)) {
					seen.add(next);
					pending.push(next);
				}
			}
		}
	}
	return false;
}
