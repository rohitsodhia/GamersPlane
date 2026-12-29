import { useState } from "react";

interface Rejection {
	/** The stored text the draft was rejected against. */
	at: string;
	text: string;
	error: string;
}

/**
 * The rejected text of one box and why it was rejected, which live and die
 * together: a rejection holds only while the stored text is the one it was made
 * against. Give `value` to the box as a `SyncedInput` value.
 */
export function useDraft(stored: string) {
	const [rejected, setRejected] = useState<Rejection | null>(null);
	// Dropped, not just hidden, so it can't return if the stored text does.
	if (rejected && rejected.at !== stored) setRejected(null);
	const live = rejected?.at === stored ? rejected : null;
	return {
		value: live?.text ?? stored,
		error: live?.error ?? null,
		reject: (text: string, error: string) => setRejected({ at: stored, text, error }),
		accept: () => setRejected(null),
	};
}
