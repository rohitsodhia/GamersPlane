export type TemplateMode = "build" | "try";

/** The user-facing wording for the template page's two modes; change it here only. */
export const TEMPLATE_MODES: Record<
	TemplateMode,
	{ label: string; description: string }
> = {
	build: {
		label: "Edit layout",
		description: "Arrange and edit blocks. Changes are kept in the draft.",
	},
	try: {
		label: "Preview",
		description: "Fill in the sheet as a player would. Nothing is saved.",
	},
};

export const TEMPLATE_MODE_ORDER: readonly TemplateMode[] = ["build", "try"];
