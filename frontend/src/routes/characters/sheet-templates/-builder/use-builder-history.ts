import { useState } from "react";
import type { NodePath } from "../-components/node-path";
import type { SheetSchema } from "../-components/types";
import type { ListChange } from "./layers";

const DEFAULT_LIMIT = 100;

/** The formatting a save already applies, so a builder edit leaves the Code tab diff small. */
export function serializeLayout(schema: SheetSchema): string {
	return JSON.stringify(schema, null, 4);
}

/** What the builder needs to put its position-based state back around an edit. */
export interface EditContext {
	/** The selection on either side of the edit. */
	before: NodePath | null;
	after: NodePath | null;
	/** How the edit shifted list indexes, if it did. */
	change: ListChange | null;
	/** Layers rows that were open inside a block the edit removed. */
	reopen: string[];
}

interface Entry {
	/** The layout to go back (or forward) to. */
	schema: SheetSchema;
	context: EditContext | undefined;
}

interface HistoryState {
	past: Entry[];
	future: Entry[];
	/** Serialized layout the history was last in step with; `null` before the first action. */
	synced: string | null;
}

const EMPTY: HistoryState = { past: [], future: [], synced: null };

export interface BuilderHistory {
	/** Applies a builder edit: pushes the current layout to the undo stack and calls `onChange`. */
	commit: (next: SheetSchema, context?: EditContext) => void;
	/** Returns the undone edit's context. */
	undo: () => EditContext | undefined;
	/** Returns the redone edit's context. */
	redo: () => EditContext | undefined;
	canUndo: boolean;
	canRedo: boolean;
}

/**
 * Undo/redo over layout snapshots. The document is owned by the caller; the
 * history only remembers what the builder did to it. When the layout no longer
 * matches what the builder last produced (a Code tab edit, a save, a discard),
 * the history is treated as empty, so undo can never roll back a hand-edit.
 */
export function useBuilderHistory(
	schema: SheetSchema,
	onChange: (next: SheetSchema) => void,
	limit = DEFAULT_LIMIT,
): BuilderHistory {
	const [state, setState] = useState(EMPTY);
	const serialized = serializeLayout(schema);
	const inSync = state.synced === null || state.synced === serialized;
	const past = inSync ? state.past : [];
	const future = inSync ? state.future : [];

	const apply = (nextState: HistoryState, next: SheetSchema) => {
		setState({ ...nextState, synced: serializeLayout(next) });
		onChange(next);
	};

	return {
		commit: (next, context) => {
			if (serializeLayout(next) === serialized) return;
			apply(
				{
					past: [...past, { schema, context }].slice(-limit),
					future: [],
					synced: null,
				},
				next,
			);
		},
		undo: () => {
			const entry = past[past.length - 1];
			if (!entry) return;
			apply(
				{
					past: past.slice(0, -1),
					future: [{ schema, context: entry.context }, ...future],
					synced: null,
				},
				entry.schema,
			);
			return entry.context;
		},
		redo: () => {
			const [entry, ...rest] = future;
			if (!entry) return;
			apply(
				{
					past: [...past, { schema, context: entry.context }],
					future: rest,
					synced: null,
				},
				entry.schema,
			);
			return entry.context;
		},
		canUndo: past.length > 0,
		canRedo: future.length > 0,
	};
}
