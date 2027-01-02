// Controlled value store for a rendered character sheet.
//
// The sheet schema is a tree, but the *values* a user types mirror the sheet's
// SCOPE structure, not its visual structure:
//   - a scalar control (`input`, `select`, `textarea`, `checkbox`, ...)
//     contributes one key to its current scope: `name -> value`
//   - a `section` is transparent: its children write into the parent scope
//   - a `repeater` contributes one key holding an ARRAY of child-scope objects,
//     one per row: `name -> [{ ...row }, { ...row }]`
//   - a `grid` contributes one key holding an OBJECT of child-scope objects,
//     one per author-fixed row: `name -> { str: { ...row }, dex: {…} }`
//
// So the value document for the test sheet looks like:
//   { name: "Gandalf", class: "Wizard",
//     classes: [{ class: "Wizard", level: "20" }, { class: "Fighter", level: "2" }],
//     stats: { str: { score: "15", mod: 2 }, dex: { score: "10", mod: 0 } } }
//
// Nesting only ever happens at a repeater or grid boundary. A field addresses
// its value by a PATH: the accumulated scope prefix (from context) plus its own
// key, e.g. ["classes", 0, "level"] or ["stats", "str", "mod"]. Repeater rows
// push the repeater's key + row index via <ScopeProvider>; grid rows push the
// grid's key + the row's key via <KeyedScopeProvider>.
//
// Keys are field ids, not names (the example above uses names for
// readability): every value-bearing node, and every grid row, carries a
// server-minted `id`, and that's what its value is stored under, so renaming a
// field doesn't orphan saved values. Everything in the renderer still addresses
// fields by `name`; each scope carries a `name` -> id map (see `scope-keys.ts`)
// that `useScopedPath` / `useChildScope` / the ref resolver translate through.
//
// The store is a thin external store (useSyncExternalStore) so a keystroke
// re-renders only the field that changed.

import {
	createContext,
	type ReactNode,
	useCallback,
	useContext,
	useId,
	useLayoutEffect,
	useMemo,
	useRef,
	useState,
	useSyncExternalStore,
} from "react";
import styles from "./char-sheet.module.css";
import { DesignContext } from "./design-node";
import { type ScopeKeys, scopeKeysFor, storeKey } from "./scope-keys";
import type { SheetElement } from "./types";

export type Scalar = string | number | boolean | null;
/**
 * A single scope object. Array values belong to repeater keys; nested objects
 * are `grid` rows keyed by row id.
 */
export type ScopeValues = {
	[name: string]: Scalar | ScopeValues | ScopeValues[] | undefined;
};
export type Path = (string | number)[];

export type SheetMode = "edit" | "display";

export interface SheetStore {
	get(path: Path): unknown;
	/** Write `value` at `path`, creating intermediate containers as needed. */
	set(path: Path, value: unknown): void;
	/** Subscribe to changes at `path` or any descendant of it. */
	subscribe(path: Path, cb: () => void): () => void;
	snapshot(): ScopeValues;
}

// Unit-separator: safe between path segments, won't collide with field names.
export const storePathKey = (path: Path) => path.join("\x1f");

export function createSheetStore(initial: ScopeValues = {}): SheetStore {
	// Deep-clone in so callers can't mutate our tree (and vice versa on snapshot).
	let root: ScopeValues = structuredClone(initial ?? {});
	const listeners = new Map<string, Set<() => void>>();

	function readAt(path: Path): unknown {
		let node: unknown = root;
		for (const seg of path) {
			if (node == null || typeof node !== "object") return undefined;
			node = (node as Record<string | number, unknown>)[seg as never];
		}
		return node;
	}

	function writeAt(path: Path, value: unknown): void {
		if (path.length === 0) {
			root = (value ?? {}) as ScopeValues;
			return;
		}
		let node = root as Record<string | number, unknown>;
		for (let i = 0; i < path.length - 1; i++) {
			const seg = path[i];
			const next = node[seg];
			if (next == null || typeof next !== "object") {
				// The next segment's type decides the container: a number means the
				// child is an array index (repeater rows), anything else an object.
				node[seg] = typeof path[i + 1] === "number" ? [] : {};
			}
			node = node[seg] as Record<string | number, unknown>;
		}
		node[path[path.length - 1]] = value;
	}

	function notify(path: Path): void {
		// Notify the exact path and every ancestor: a repeater subscribes to
		// ["classes"] and must hear about a row splice, while ["classes", 0, "x"]
		// changing should also wake anything watching the row or the array.
		for (let i = path.length; i >= 0; i--) {
			const subs = listeners.get(storePathKey(path.slice(0, i)));
			if (subs) for (const cb of subs) cb();
		}
	}

	return {
		get: readAt,
		set(path, value) {
			writeAt(path, value);
			notify(path);
		},
		subscribe(path, cb) {
			const k = storePathKey(path);
			let subs = listeners.get(k);
			if (!subs) {
				subs = new Set();
				listeners.set(k, subs);
			}
			subs.add(cb);
			return () => {
				subs.delete(cb);
				if (subs.size === 0) listeners.delete(k);
			};
		},
		snapshot: () => structuredClone(root),
	};
}

export type LiveValue = string | number | boolean;

/**
 * Saves one live field's new value (`path` is its address in the value
 * document). Rejects with an `Error` whose message is fit to show the user.
 */
export type LiveSave = (path: Path, value: LiveValue) => Promise<void>;

interface SheetValuesContext {
	store: SheetStore;
	mode: SheetMode;
	/** Set only in display mode, when the viewer may change live fields. */
	liveSave: LiveSave | undefined;
	/** The template's system, whose lists `autocomplete` fields suggest from. */
	systemId: string | undefined;
}

const ValuesContext = createContext<SheetValuesContext | null>(null);

/**
 * One value scope: where its values live in the store (`path`), how its field
 * names map to their store keys (`keys`), and the sheet's root scope map
 * (`root`) that absolute ref paths resolve from.
 */
export interface Scope {
	path: Path;
	keys: ScopeKeys;
	root: ScopeKeys;
}

const NO_KEYS: ScopeKeys = new Map();
const EMPTY_SCOPE: Scope = { path: [], keys: NO_KEYS, root: NO_KEYS };
const ScopeContext = createContext<Scope>(EMPTY_SCOPE);

/**
 * `onLiveSave` + `canEditLive` make `live: true` fields editable in display
 * mode; without both (or outside display mode) they render as plain text.
 */
export function SheetValuesProvider({
	initialValues,
	mode = "edit",
	onLiveSave,
	canEditLive = false,
	systemId,
	children,
}: {
	initialValues?: ScopeValues;
	mode?: SheetMode;
	onLiveSave?: LiveSave;
	canEditLive?: boolean;
	/** Without it, `autocomplete` fields offer no suggestions. */
	systemId?: string;
	children: ReactNode;
}) {
	const storeRef = useRef<SheetStore>(null);
	if (storeRef.current === null) {
		storeRef.current = createSheetStore(initialValues ?? {});
	}
	const liveSave = mode === "display" && canEditLive ? onLiveSave : undefined;
	const value = useMemo<SheetValuesContext>(
		() => ({ store: storeRef.current as SheetStore, mode, liveSave, systemId }),
		[mode, liveSave, systemId],
	);
	return (
		<ValuesContext.Provider value={value}>
			<ScopeContext.Provider value={EMPTY_SCOPE}>{children}</ScopeContext.Provider>
		</ValuesContext.Provider>
	);
}

/**
 * Root value scope for the schema's top-level `elements`.
 */
export function RootScopeProvider({
	nodes,
	children,
}: {
	nodes: readonly SheetElement[];
	children: ReactNode;
}) {
	const keys = scopeKeysFor(nodes);
	const scope = useMemo<Scope>(() => ({ path: [], keys, root: keys }), [keys]);
	return <ScopeContext.Provider value={scope}>{children}</ScopeContext.Provider>;
}

function useValuesContext(): SheetValuesContext {
	const ctx = useContext(ValuesContext);
	if (ctx === null) {
		throw new Error("character-sheet value hooks require <SheetValuesProvider>");
	}
	return ctx;
}

export function useSheetStore(): SheetStore {
	return useValuesContext().store;
}

export function useSheetMode(): SheetMode {
	return useValuesContext().mode;
}

export function useSheetSystemId(): string | undefined {
	return useValuesContext().systemId;
}

/**
 * Pushes the store key for `name` (looked up in the current scope) + one
 * coordinate segment onto the scope path for a subtree, whose own field names
 * are those of `nodes` (the row template). Explicitly memoised: this becomes a
 * context value for a whole subtree, so a fresh object each render would
 * re-render and re-subscribe every field beneath.
 */
function useChildScope(
	name: string,
	segment: string | number,
	nodes: readonly SheetElement[],
): Scope {
	const parent = useContext(ScopeContext);
	const keys = scopeKeysFor(nodes);
	return useMemo<Scope>(
		() => ({
			path: [...parent.path, storeKey(parent.keys, name), segment],
			keys,
			root: parent.root,
		}),
		[parent, name, segment, keys],
	);
}

/**
 * The numeric segment makes the store create an array container.
 */
export function ScopeProvider({
	name,
	index,
	template,
	children,
}: {
	name: string;
	index: number;
	template: readonly SheetElement[];
	children: ReactNode;
}) {
	const next = useChildScope(name, index, template);
	return <ScopeContext.Provider value={next}>{children}</ScopeContext.Provider>;
}

/**
 * The `grid` counterpart of `ScopeProvider`. The string segment makes the store
 * create a plain object keyed by row id.
 */
export function KeyedScopeProvider({
	name,
	itemKey,
	template,
	children,
}: {
	name: string;
	itemKey: string;
	template: readonly SheetElement[];
	children: ReactNode;
}) {
	const next = useChildScope(name, itemKey, template);
	return <ScopeContext.Provider value={next}>{children}</ScopeContext.Provider>;
}

// A `group` mints one DOM id and publishes it here along with the `name` of the
// control that owns it (computed by the renderer: the sole bound control, or the
// one flagged `attach_label`). The owning control renders with that id; every
// `label` in the group points `htmlFor` at it. Controls outside a group, or in a
// group with no determinable owner, fall back to their own `useId()`.

interface FieldDomId {
	id: string;
	/** `name` of the control this id belongs to, or undefined if undeterminable. */
	ownerName?: string;
	/** DOM id of the group's first `label`, if it has one. */
	labelId?: string;
}

export const FieldDomIdContext = createContext<FieldDomId | null>(null);

function useControlDomId(name: string): string {
	const fallback = useId();
	const ctx = useContext(FieldDomIdContext);
	return ctx != null && ctx.ownerName === name ? ctx.id : fallback;
}

export function useLabelDomId(): string | undefined {
	return useContext(FieldDomIdContext)?.id;
}

/**
 * The label id for a control `<label for>` can't name (a contenteditable): use
 * it as `aria-labelledby`.
 */
export function useGroupLabelId(name: string): string | undefined {
	const ctx = useContext(FieldDomIdContext);
	return ctx?.ownerName === name ? ctx.labelId : undefined;
}

// The DOM id a `label` or literal `text` must carry because something else is
// `aria-labelledby` it.
const NodeDomIdContext = createContext<string | undefined>(undefined);

export function NodeDomIdProvider({
	id,
	children,
}: {
	id: string | undefined;
	children: ReactNode;
}) {
	return <NodeDomIdContext.Provider value={id}>{children}</NodeDomIdContext.Provider>;
}

/** Wraps a group's first `label`. */
export function GroupLabelSlot({ children }: { children: ReactNode }) {
	const labelId = useContext(FieldDomIdContext)?.labelId;
	return <NodeDomIdProvider id={labelId}>{children}</NodeDomIdProvider>;
}

export function useNodeDomId(): string | undefined {
	return useContext(NodeDomIdContext);
}

// A repeater's `header` is column text describing every row, not a `label` for
// any one row's control (a control can only have one `htmlFor`/labelling
// element). Instead each header cell gets a DOM id, and the row cell it labels
// picks it up as `aria-labelledby`. `Repeater` provides this scoped to exactly
// the subtree of one row cell, so it reaches a bare control or one wrapped in a
// `group` the same way, with no `name` matching needed.

const CellHeaderIdContext = createContext<string | undefined>(undefined);

export function CellHeaderIdProvider({
	headerId,
	children,
}: {
	headerId: string | undefined;
	children: ReactNode;
}) {
	return (
		<CellHeaderIdContext.Provider value={headerId}>
			{children}
		</CellHeaderIdContext.Provider>
	);
}

export function useCellAriaLabelledBy(): string | undefined {
	return useContext(CellHeaderIdContext);
}

export function useHeaderCellIds(header: readonly unknown[] | undefined): string[] {
	const headerBaseId = useId();
	return (header ?? []).map((_, i) => `${headerBaseId}-h${i}`);
}

function scopedPath(scope: Scope, name: string): Path {
	return [...scope.path, storeKey(scope.keys, name)];
}

export function useScopedPath(name: string): Path {
	const scope = useContext(ScopeContext);
	return useMemo<Path>(() => scopedPath(scope, name), [scope, name]);
}

/**
 * Stable across renders until a scope provider boundary changes it.
 */
export function useScope(): Scope {
	return useContext(ScopeContext);
}

/**
 * Fires on ANY write: a ref can point anywhere in the sheet and a computed
 * result feeding another formula is itself a write. Snapshots are primitive /
 * cached, so only a real change re-renders.
 */
export function useSheetSubscribe(): (cb: () => void) => () => void {
	const store = useSheetStore();
	return useCallback((cb: () => void) => store.subscribe(EMPTY_PATH, cb), [store]);
}

const EMPTY_PATH: Path = [];

/**
 * `value` falls back to `defaultValue` while nothing is stored. In edit mode the
 * default is also seeded into the store (in a layout effect, so dependent
 * `computed`s see it before first paint) so an untouched field round-trips
 * through `snapshot()`. Display mode is completed up front by
 * `completeDisplayValues`. An explicit stored `null` or `""` is left alone.
 * On the builder canvas nobody types, so the store follows the default.
 */
function useField<T = unknown>(
	name: string,
	defaultValue?: T,
): [T, (value: T) => void] {
	const { store, mode } = useValuesContext();
	const design = useContext(DesignContext);
	const path = useScopedPath(name);
	const subscribe = useCallback(
		(cb: () => void) => store.subscribe(path, cb),
		[store, path],
	);
	const stored = useSyncExternalStore(
		subscribe,
		() => store.get(path) as T | undefined,
	);
	const setValue = useCallback((v: T) => store.set(path, v), [store, path]);

	useLayoutEffect(() => {
		if (mode !== "edit") return;
		const current = store.get(path);
		if (design ? current !== defaultValue : current === undefined) {
			if (design || defaultValue !== undefined) store.set(path, defaultValue);
		}
	}, [mode, design, store, path, defaultValue]);

	const value = (design || stored === undefined ? defaultValue : stored) as T;
	return [value, setValue];
}

/**
 * Bundles the bindings every scalar control needs, so a new control can't wire
 * only some of them.
 */
export function useControlBinding<T = unknown>(
	name: string,
	defaultValue?: T,
): {
	domId: string;
	mode: SheetMode;
	ariaLabelledBy: string | undefined;
	value: T;
	setValue: (value: T) => void;
} {
	const domId = useControlDomId(name);
	const mode = useSheetMode();
	const ariaLabelledBy = useCellAriaLabelledBy();
	const [value, setValue] = useField<T>(name, defaultValue);
	return { domId, mode, ariaLabelledBy, value, setValue };
}

export interface LiveField {
	editable: boolean;
	/** Class for the control while a save is in flight. */
	savingClass: string | undefined;
	controlAria: {
		"aria-busy": true | undefined;
		"aria-invalid": true | undefined;
	};
	/** Why the last save failed, until the next edit. */
	error: string | null;
	/**
	 * Call when an edit starts or changes, BEFORE writing the new value to the
	 * store: it remembers the last saved value to compare against and revert to.
	 * Does nothing unless `editable`, as does `commit`.
	 */
	begin: () => void;
	/**
	 * Save `value` unless it's what was last saved. One save runs at a time; a
	 * commit made meanwhile is sent after it, and only the latest one.
	 */
	commit: (value: LiveValue) => void;
}

// Unset, "" and false are the same "empty" to a live field, so focusing and
// leaving a blank control (or ticking a box on and off) never saves.
const isBlank = (v: unknown) => v == null || v === "" || v === false;
const sameLiveValue = (a: unknown, b: unknown) => a === b || (isBlank(a) && isBlank(b));

/**
 * `current` is the value the control shows (stored, or the default). Controls
 * write edits to the store; `commit` saves through `onLiveSave`. A failure
 * restores the last saved value, unless the field has since been changed.
 */
export function useLiveField(
	name: string,
	live: boolean | undefined,
	current: unknown,
): LiveField {
	const { store, liveSave } = useValuesContext();
	const path = useScopedPath(name);
	const saved = useRef<{ value: unknown } | null>(null);
	const inFlight = useRef<{ value: LiveValue } | null>(null);
	const queued = useRef<{ value: LiveValue } | null>(null);
	const [saving, setSaving] = useState(false);
	const [error, setError] = useState<string | null>(null);
	const editable = live === true && liveSave != null;

	const begin = () => {
		if (!editable) return;
		saved.current ??= { value: current };
		if (error !== null) setError(null);
	};

	const send = async (save: LiveSave, value: LiveValue) => {
		inFlight.current = { value };
		setSaving(true);
		setError(null);
		let failure: string | null = null;
		try {
			await save(path, value);
			saved.current = { value };
		} catch (err) {
			failure = err instanceof Error ? err.message : "Couldn't save this change.";
		}

		const next = queued.current;
		queued.current = null;
		inFlight.current = null;
		if (next != null && !sameLiveValue(next.value, saved.current?.value)) {
			send(save, next.value);
			return;
		}
		setSaving(false);
		if (failure != null && next == null) {
			if (sameLiveValue(store.get(path), value)) {
				store.set(path, saved.current?.value);
			}
			setError(failure);
		}
	};

	const commit = (value: LiveValue) => {
		// `liveSave == null` is implied by `editable`; it is there to narrow the type.
		if (!editable || liveSave == null) return;
		saved.current ??= { value: current };
		if (inFlight.current != null) {
			queued.current = sameLiveValue(value, inFlight.current.value) ? null : { value };
			return;
		}
		if (!sameLiveValue(value, saved.current.value)) send(liveSave, value);
	};

	return {
		editable,
		savingClass: saving ? styles["live--saving"] : undefined,
		controlAria: {
			"aria-busy": saving || undefined,
			"aria-invalid": error !== null || undefined,
		},
		error,
		begin,
		commit,
	};
}

/**
 * `rows` is never mutated in place, so subscribers re-render. The array index is
 * the scope coordinate; React keys are the caller's concern.
 */
export function useRepeaterRows(name: string): {
	rows: ScopeValues[];
	append: () => void;
	removeAt: (index: number) => void;
	move: (from: number, to: number) => void;
	ensureCount: (count: number) => void;
	setCount: (count: number) => void;
} {
	const store = useSheetStore();
	const path = useScopedPath(name);
	const subscribe = useCallback(
		(cb: () => void) => store.subscribe(path, cb),
		[store, path],
	);
	const rows = useSyncExternalStore(
		subscribe,
		() => (store.get(path) as ScopeValues[] | undefined) ?? EMPTY_ROWS,
	);
	const append = useCallback(() => {
		const cur = (store.get(path) as ScopeValues[] | undefined) ?? [];
		store.set(path, [...cur, {}]);
	}, [store, path]);
	const removeAt = useCallback(
		(index: number) => {
			const cur = (store.get(path) as ScopeValues[] | undefined) ?? [];
			store.set(
				path,
				cur.filter((_, i) => i !== index),
			);
		},
		[store, path],
	);
	const move = useCallback(
		(from: number, to: number) => {
			const next = [...((store.get(path) as ScopeValues[] | undefined) ?? [])];
			next.splice(to, 0, ...next.splice(from, 1));
			store.set(path, next);
		},
		[store, path],
	);
	const ensureCount = useCallback(
		(count: number) => {
			const cur = (store.get(path) as ScopeValues[] | undefined) ?? [];
			if (cur.length >= count) return;
			store.set(path, [
				...cur,
				...Array.from({ length: count - cur.length }, () => ({}) as ScopeValues),
			]);
		},
		[store, path],
	);
	const setCount = useCallback(
		(count: number) => {
			const cur = (store.get(path) as ScopeValues[] | undefined) ?? [];
			if (cur.length === count) return;
			store.set(
				path,
				Array.from({ length: count }, (_, i) => cur[i] ?? ({} as ScopeValues)),
			);
		},
		[store, path],
	);
	return { rows, append, removeAt, move, ensureCount, setCount };
}

// Stable empty array so useSyncExternalStore's snapshot doesn't churn when a
// repeater has no stored rows yet.
const EMPTY_ROWS: ScopeValues[] = [];
