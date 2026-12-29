import type { SheetElement } from "./types";

/** The element types that render a form control of their own. */
export const CONTROL_TYPES: ReadonlySet<SheetElement["type"]> = new Set([
	"input",
	"textarea",
	"select",
	"checkbox",
]);
