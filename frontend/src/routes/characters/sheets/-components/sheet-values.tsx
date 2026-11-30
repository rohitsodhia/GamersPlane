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
// re-renders only the field that changed, and so the future reactivity engine
// can subscribe to the same slices and write computed values back. The same
// store backs display mode: it is seeded from the character's stored values,
// completed once before the first render with any missing defaults and computed
// results (see `display-values.ts`), and after that written to only by `live`
// fields (see `useLiveField`), which save through the provider's `onLiveSave`
// as they change.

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
import { type ScopeKeys, scopeKeysFor, storeKey } from "./scope-keys";
import type { SheetElement } from "./types";

export type Scalar = string | number | boolean | null;
/** A single scope object. Array values belong to repeater keys only. */
export type ScopeValues = { [name: string]: Scalar | ScopeValues[] | undefined };
export type Path = (string | number)[];

export type SheetMode = "edit" | "display";

export interface SheetStore {
	/** Read the value at `path`; `undefined` when nothing is stored there. */
	get(path: Path): unknown;
	/** Write `value` at `path`, creating intermediate containers as needed. */
	set(path: Path, value: unknown): void;
	/** Subscribe to changes at `path` or any descendant of it. */
	subscribe(path: Path, cb: () => void): () => void;
	/** Deep copy of the whole value document, for submitting. */
	snapshot(): ScopeValues;
}

// Unit-separator: safe between path segments, won't collide with field names.
const PATH_SEP = "\x1f";
const keyOf = (path: Path) => path.join(PATH_SEP);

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
			const subs = listeners.get(keyOf(path.slice(0, i)));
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
			const k = keyOf(path);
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

/** The scalar a live field saves. */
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
 * Creates the value store (once) and makes it available to every field rendered
 * inside. `SheetRenderer` must be rendered under this provider. Read the store
 * back out with `useSheetStore()` to seed `initialValues` or to `snapshot()` on
 * submit. `mode` is the render mode every element component branches on.
 *
 * `onLiveSave` + `canEditLive` make `live: true` fields editable in display
 * mode: they save through the handler as they change. Without both (or outside
 * display mode) live fields render like any other, as plain text.
 */
export function SheetValuesProvider({
	initialValues,
	mode = "edit",
	onLiveSave,
	canEditLive = false,
	children,
}: {
	initialValues?: ScopeValues;
	mode?: SheetMode;
	onLiveSave?: LiveSave;
	canEditLive?: boolean;
	children: ReactNode;
}) {
	const storeRef = useRef<SheetStore>(null);
	if (storeRef.current === null) {
		storeRef.current = createSheetStore(initialValues ?? {});
	}
	const liveSave = mode === "display" && canEditLive ? onLiveSave : undefined;
	const value = useMemo<SheetValuesContext>(
		() => ({ store: storeRef.current as SheetStore, mode, liveSave }),
		[mode, liveSave],
	);
	return (
		<ValuesContext.Provider value={value}>
			<ScopeContext.Provider value={EMPTY_SCOPE}>{children}</ScopeContext.Provider>
		</ValuesContext.Provider>
	);
}

/**
 * The sheet's root value scope: `nodes` is the schema's top-level `elements`,
 * whose fields' `name`s it maps to their store keys. `SheetRenderer` wraps the
 * whole tree in this.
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
 * Extends the current value scope with `name` + `index` for one repeater row, so
 * the fields inside it read/write ["...prefix", <repeater key>, index, <field
 * key>]. The numeric segment makes the store create an array container.
 * `template` is the repeater's row template, whose fields make up the row scope.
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
 * The `grid` counterpart of `ScopeProvider`: extends the scope with `name` +
 * `itemKey` (a string — the row's id) for one fixed row, so its fields
 * read/write ["...prefix", <grid key>, itemKey, <field key>]. The string segment
 * makes the store create a plain object container (keyed by row, not
 * positional). `template` is the row's cells, whose fields make up the row scope.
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

// --- Label wiring --------------------------------------------------------------
//
// A `group` mints one DOM id and publishes it here along with the `name` of the
// control that owns it (computed by the renderer: the sole bound control, or the
// one flagged `attach_label`). The owning control renders with that id; every
// `label` in the group points `htmlFor` at it. Controls outside a group, or in a
// group with no determinable owner, fall back to their own `useId()`.

interface FieldDomId {
	id: string;
	/** `name` of the control this id belongs to, or undefined if undeterminable. */
	ownerName?: string;
}

export const FieldDomIdContext = createContext<FieldDomId | null>(null);

/** DOM id a bound control should render with, given its `name`. */
export function useControlDomId(name: string): string {
	const fallback = useId();
	const ctx = useContext(FieldDomIdContext);
	return ctx != null && ctx.ownerName === name ? ctx.id : fallback;
}

/** DOM id a `label` should target, or undefined when it has no group control. */
export function useLabelDomId(): string | undefined {
	return useContext(FieldDomIdContext)?.id;
}

// --- Repeater header wiring -----------------------------------------------
//
// A repeater's `header` is column text describing every row, not a `label` for
// any one row's control (a control can only have one `htmlFor`/labelling
// element). Instead each header cell gets a DOM id, and the row cell it labels
// picks it up as `aria-labelledby`. `Repeater` provides this scoped to exactly
// the subtree of one row cell, so it reaches a bare control or one wrapped in a
// `group` the same way, with no `name` matching needed.

const CellHeaderIdContext = createContext<string | undefined>(undefined);

/** Wraps one row cell's subtree so its control(s) can pick up the header id. */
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

/** The header cell id a control should render as `aria-labelledby`, if any. */
export function useCellAriaLabelledBy(): string | undefined {
	return useContext(CellHeaderIdContext);
}

/**
 * Template node types that occupy one column of a repeater's `header` (in
 * template order). Everything else — an add/remove `button`,
 * `collapsible-toggle`, `collapsible` (its content has no fixed column, being
 * per-row togglable) — is skipped and consumes no header slot.
 */
const HEADERABLE_TYPES = new Set([
	"group",
	"input",
	"textarea",
	"select",
	"checkbox",
	"text",
]);

/**
 * Mints one stable DOM id per header cell for a repeater (`header` is static
 * per-schema), and exposes which template node types consume one. A row
 * builder walks its own template in order, advancing only on headerable
 * nodes, so markers/toggles/collapsibles in between don't shift the column
 * alignment with these ids.
 */
export function useHeaderCellIds(header: { type: string }[] | undefined): {
	headerIds: string[];
	isHeaderable: (type: string) => boolean;
} {
	const headerBaseId = useId();
	const headerIds = (header ?? []).map((_, i) => `${headerBaseId}-h${i}`);
	return { headerIds, isHeaderable: (type) => HEADERABLE_TYPES.has(type) };
}

/** The absolute store path for the field `name` in `scope`. */
export function scopedPath(scope: Scope, name: string): Path {
	return [...scope.path, storeKey(scope.keys, name)];
}

/** The absolute value path for `name` in the current scope. */
export function useScopedPath(name: string): Path {
	const scope = useContext(ScopeContext);
	return useMemo<Path>(() => scopedPath(scope, name), [scope, name]);
}

/**
 * The current value scope (path + name-to-key map). Stable across renders
 * until a `ScopeProvider` / `KeyedScopeProvider` boundary changes it — used to
 * resolve scope-local refs (e.g. a `class_when` / `style_when` formula).
 */
export function useScope(): Scope {
	return useContext(ScopeContext);
}

/**
 * A `useSyncExternalStore` subscribe function that fires on ANY write to the
 * sheet. What formula-driven elements (computed `text`, `class_when` /
 * `style_when`, a formula `loop` count) subscribe with: a ref can point
 * anywhere in the sheet (`stats.str.mod` from the root, `$row.x` in a row),
 * and a computed result feeding another formula is itself a write, so
 * watching the whole sheet keeps every chain current. Each subscriber
 * re-evaluates per write, but its snapshot is a primitive / cached object, so
 * only an actual change re-renders.
 */
export function useSheetSubscribe(): (cb: () => void) => () => void {
	const store = useSheetStore();
	return useCallback((cb: () => void) => store.subscribe(EMPTY_PATH, cb), [store]);
}

const EMPTY_PATH: Path = [];

/**
 * Two-way binding for a scalar field. `value` is whatever is stored, falling back
 * to `defaultValue` while nothing is stored; `setValue` writes it back and
 * notifies subscribers. In display mode only a `live` field calls `setValue`
 * (see `useLiveField`), but the read path is identical.
 *
 * When `defaultValue` is given and nothing is stored yet, it is also seeded into
 * the store (edit mode only; display mode is completed up front by
 * `completeDisplayValues`) so an untouched-but-defaulted field still round-trips
 * through `snapshot()`. The seed runs in a layout effect so dependent `computed`s see it
 * before the first paint. An explicit stored `null` or `""` is left alone.
 */
export function useField<T = unknown>(
	name: string,
	defaultValue?: T,
): [T, (value: T) => void] {
	const { store, mode } = useValuesContext();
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
		if (mode !== "edit" || defaultValue === undefined) return;
		if (store.get(path) === undefined) store.set(path, defaultValue);
	}, [mode, store, path, defaultValue]);

	const value = (stored === undefined ? defaultValue : stored) as T;
	return [value, setValue];
}

/**
 * The binding every scalar control (`Input`, `Textarea`, `Select`, ...) needs:
 * its DOM id, the current render mode, the header id (if any) it should expose
 * as `aria-labelledby`, and its two-way value binding. Bundling these means a
 * new control can't accidentally wire up only some of them.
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
	/** Whether this field is `live` and the viewer can change it in display mode. */
	editable: boolean;
	saving: boolean;
	/** Why the last save failed, until the next edit. */
	error: string | null;
	/**
	 * Call when an edit starts or changes, BEFORE writing the new value to the
	 * store: it remembers the last saved value to compare against and revert to.
	 */
	begin: () => void;
	/** Save `value` unless it's what was last saved. A failure reverts the store. */
	commit: (value: LiveValue) => void;
}

// Unset, "" and false are the same "empty" to a live field, so focusing and
// leaving a blank control (or ticking a box on and off) never saves.
const isBlank = (v: unknown) => v == null || v === "" || v === false;
const sameLiveValue = (a: unknown, b: unknown) => a === b || (isBlank(a) && isBlank(b));

/**
 * Display-mode saving for a `live` scalar field, bound to the field `name` in
 * the current scope. `current` is the value the control is showing (the stored
 * value, or its default while nothing is stored). The control writes edits to the
 * store as normal; `commit` then saves them through the provider's `onLiveSave`,
 * and puts the last saved value back if that fails.
 */
export function useLiveField(
	name: string,
	live: boolean | undefined,
	current: unknown,
): LiveField {
	const { store, liveSave } = useValuesContext();
	const path = useScopedPath(name);
	const saved = useRef<{ value: unknown } | null>(null);
	const inFlight = useRef<{ value: unknown } | null>(null);
	const [saving, setSaving] = useState(false);
	const [error, setError] = useState<string | null>(null);

	const begin = () => {
		saved.current ??= { value: store.get(path) ?? current };
		if (error !== null) setError(null);
	};

	const commit = async (value: LiveValue) => {
		if (liveSave == null) return;
		saved.current ??= { value: store.get(path) ?? current };
		if (sameLiveValue(value, saved.current.value)) return;
		if (inFlight.current && sameLiveValue(value, inFlight.current.value)) return;

		const mine = { value };
		inFlight.current = mine;
		setSaving(true);
		setError(null);
		try {
			await liveSave(path, value);
			saved.current = mine;
		} catch (err) {
			store.set(path, saved.current?.value);
			setError(err instanceof Error ? err.message : "Couldn't save this change.");
		} finally {
			if (inFlight.current === mine) {
				inFlight.current = null;
				setSaving(false);
			}
		}
	};

	return { editable: live === true && liveSave != null, saving, error, begin, commit };
}

/**
 * Row management for a repeater. `rows` is the stored array (never mutated in
 * place — add/remove replace it so subscribers re-render). Row identity for
 * React keys is the caller's concern; the array index is the scope coordinate.
 */
export function useRepeaterRows(name: string): {
	rows: ScopeValues[];
	append: () => void;
	removeAt: (index: number) => void;
	ensureCount: (count: number) => void;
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
	return { rows, append, removeAt, ensureCount };
}

// Stable empty array so useSyncExternalStore's snapshot doesn't churn when a
// repeater has no stored rows yet.
const EMPTY_ROWS: ScopeValues[] = [];
