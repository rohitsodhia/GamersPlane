export type SheetMode = "build" | "try";

/** The user-facing wording for the sheet page's two modes; change it here only. */
export const SHEET_MODES: Record<SheetMode, { label: string; description: string }> = {
	build: {
		label: "Build",
		description: "Arrange and edit blocks. Changes are kept in the draft.",
	},
	try: {
		label: "Try it out",
		description: "Fill in the sheet as a player would. Nothing is saved.",
	},
};

export const SHEET_MODE_ORDER: readonly SheetMode[] = ["build", "try"];
