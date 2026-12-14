import styles from "./builder.module.css";
import {
	DESCRIPTORS,
	ELEMENT_TYPES,
	type ElementType,
	type PaletteGroup,
} from "./descriptors";
import type { Layout } from "./paths";
import { canInsertType, type InsertTarget, nodeLabel } from "./targets";

const GROUPS: PaletteGroup[] = ["Layout", "Fields", "Text", "Repeating"];

function describeTarget(target: InsertTarget): string {
	if (!target.anchor) return "Adds to the end of the sheet.";
	const label = nodeLabel(target.anchor);
	if (target.where === "inside") return `Adds inside ${label}.`;
	return `Adds ${target.where} ${label}.`;
}

export function Palette({
	schema,
	target,
	armed,
	onInsert,
	onCancelArmed,
}: {
	schema: Layout;
	target: InsertTarget;
	/** An "Insert before/after" menu action is waiting for a type. */
	armed: boolean;
	onInsert: (type: ElementType) => void;
	onCancelArmed: () => void;
}) {
	return (
		<nav className={styles["palette"]} aria-label="Elements">
			<h2 className={styles["pane-heading"]}>Elements</h2>
			<p className={styles["palette-target"]} aria-live="polite">
				{describeTarget(target)}
				{armed ? (
					<>
						{" "}
						<button type="button" className="link-btn" onClick={onCancelArmed}>
							Cancel
						</button>
					</>
				) : null}
			</p>
			{GROUPS.map((group) => {
				const types = ELEMENT_TYPES.filter(
					(type) => DESCRIPTORS[type].palette === group,
				);
				return (
					<section key={group} aria-labelledby={`palette-group-${group}`}>
						<h3 id={`palette-group-${group}`} className={styles["palette-group"]}>
							{group}
						</h3>
						<ul className={styles["palette-list"]}>
							{types.map((type) => (
								<li key={type}>
									<button
										type="button"
										className={styles["palette-item"]}
										disabled={!canInsertType(schema, target, type)}
										onClick={() => onInsert(type)}
									>
										{DESCRIPTORS[type].label}
									</button>
								</li>
							))}
						</ul>
					</section>
				);
			})}
		</nav>
	);
}
