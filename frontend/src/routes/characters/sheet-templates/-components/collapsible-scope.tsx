// Open/closed state for `collapsible` regions and their external
// `collapsible-toggle`s.
//
// A collapsible's trigger can't live inside the region it hides — it would be
// hidden with it — so the two are wired by `name` through a scope here rather
// than by nesting. A scope is minted at the sheet root and once per repeater /
// grid row, so a toggle with `target: "notes"` and the `collapsible` it drives
// resolve against the SAME state even when several rows each carry a "notes"
// pair (independent per row).

import {
	createContext,
	type ReactNode,
	useCallback,
	useContext,
	useId,
	useLayoutEffect,
	useMemo,
	useState,
} from "react";

interface CollapsibleScope {
	/** Current open state for `name`; `fallback` while nothing is registered. */
	isOpen(name: string, fallback: boolean): boolean;
	/** Flip `name` (treated as closed if it was never registered). */
	toggle(name: string): void;
	/** Record a region's initial state — first call per `name` wins. */
	register(name: string, open: boolean): void;
	/** Derived the same for the region and its toggle (`aria-controls`). */
	bodyId(name: string): string;
	/** Whether the region is left out for holding nothing (see `holdsNothing`). */
	isEmpty(name: string): boolean;
	setEmpty(name: string, empty: boolean): void;
}

const CollapsibleScopeContext = createContext<CollapsibleScope | null>(null);

export function CollapsibleScopeProvider({ children }: { children: ReactNode }) {
	const scopeId = useId();
	const [open, setOpen] = useState<Record<string, boolean>>({});
	const [empty, setEmptied] = useState<Record<string, boolean>>({});
	// Stable, as the region's effect depends on it: two regions sharing a name
	// would otherwise overwrite each other forever.
	const setEmpty = useCallback(
		(name: string, value: boolean) =>
			setEmptied((e) => ((e[name] ?? false) === value ? e : { ...e, [name]: value })),
		[],
	);

	// `open` and `empty` are in the dep list so the context value changes identity
	// on every change to either — that is what wakes the consuming `Collapsible`s
	// and toggles (a memoised-stable value would leave them frozen).
	const value = useMemo<CollapsibleScope>(
		() => ({
			isOpen: (name, fallback) => (Object.hasOwn(open, name) ? open[name] : fallback),
			toggle: (name) => setOpen((o) => ({ ...o, [name]: !(o[name] ?? false) })),
			register: (name, initial) =>
				setOpen((o) => (Object.hasOwn(o, name) ? o : { ...o, [name]: initial })),
			bodyId: (name) => `${scopeId}-collapsible-${name}`,
			isEmpty: (name) => Object.hasOwn(empty, name) && empty[name],
			setEmpty,
		}),
		[scopeId, open, empty, setEmpty],
	);

	return (
		<CollapsibleScopeContext.Provider value={value}>
			{children}
		</CollapsibleScopeContext.Provider>
	);
}

function useCollapsibleScope(): CollapsibleScope {
	const ctx = useContext(CollapsibleScopeContext);
	if (ctx === null) {
		throw new Error("collapsible elements require <CollapsibleScopeProvider>");
	}
	return ctx;
}

/**
 * Registers in a layout effect, so the first render falls back to `!collapsed`
 * and the DOM settles before paint.
 */
export function useCollapsible(name: string, collapsed: boolean, empty: boolean) {
	const scope = useCollapsibleScope();
	const { setEmpty } = scope;
	useLayoutEffect(() => {
		setEmpty(name, empty);
		return () => setEmpty(name, false);
	}, [setEmpty, name, empty]);
	// biome-ignore lint/correctness/useExhaustiveDependencies: `collapsed` is an authoring value, not runtime state; register no-ops after the first call anyway
	useLayoutEffect(() => {
		scope.register(name, !collapsed);
	}, [scope, name]);
	return { open: scope.isOpen(name, !collapsed), bodyId: scope.bodyId(name) };
}

export function useCollapsibleToggle(target: string) {
	const scope = useCollapsibleScope();
	return {
		open: scope.isOpen(target, false),
		bodyId: scope.bodyId(target),
		empty: scope.isEmpty(target),
		toggle: () => scope.toggle(target),
	};
}
