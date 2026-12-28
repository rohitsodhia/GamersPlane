import { readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { SheetElement, SheetSchema } from "../-components/types";
import type { NodePath } from "./paths";

const TEMPLATES_DIR = resolve(process.cwd(), "..", "cli", "data", "sheet_templates");

export const seedFiles = readdirSync(TEMPLATES_DIR).filter((name) =>
	name.endsWith(".json"),
);

export const readSeed = (file: string) =>
	JSON.parse(readFileSync(resolve(TEMPLATES_DIR, file), "utf8")) as SheetSchema;

export interface Placement {
	path: NodePath;
	parentPath: NodePath | null;
	slot: string;
	node: SheetElement;
}

/** Every element in the layout with where it sits, parents before children. */
export function placementsOf(schema: SheetSchema): Placement[] {
	const out: Placement[] = [];
	const walk = (nodes: SheetElement[], parentPath: NodePath | null, slot: string) => {
		nodes.forEach((node, index) => {
			const path = [...(parentPath ?? []), slot, index];
			out.push({ path, parentPath, slot, node });
			for (const key of ["content", "header", "template"]) {
				const children = (node as unknown as Record<string, unknown>)[key];
				if (Array.isArray(children)) walk(children as SheetElement[], path, key);
			}
		});
	};
	walk(schema.elements, null, "elements");
	return out;
}
