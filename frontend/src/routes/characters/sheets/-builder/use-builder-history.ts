import { useState } from "react";
import type { SheetSchema } from "../-components/types";

const DEFAULT_LIMIT = 100;

/** The formatting a save already applies, so a builder edit leaves the Code tab diff small. */
export function serializeLayout(schema: SheetSchema): string {
	return JSON.stringify(schema, null, 4);
}

interface HistoryState {
	past: SheetSchema[];
	future: SheetSchema[];
	/** Serialized layout the history was last in step with; `null` before the first action. */
	synced: string | null;
}

const EMPTY: HistoryState = { past: [], future: [], synced: null };

export interface BuilderHistory {
	/** Applies a builder edit: pushes the current layout to the undo stack and calls `onChange`. */
	commit: (next: SheetSchema) => void;
	undo: () => void;
	redo: () => void;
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
		commit: (next) => {
			if (serializeLayout(next) === serialized) return;
			apply({ past: [...past, schema].slice(-limit), future: [], synced: null }, next);
		},
		undo: () => {
			const previous = past[past.length - 1];
			if (!previous) return;
			apply(
				{ past: past.slice(0, -1), future: [schema, ...future], synced: null },
				previous,
			);
		},
		redo: () => {
			const [next, ...rest] = future;
			if (!next) return;
			apply({ past: [...past, schema], future: rest, synced: null }, next);
		},
		canUndo: past.length > 0,
		canRedo: future.length > 0,
	};
}
