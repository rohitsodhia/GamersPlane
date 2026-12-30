import clsx from "clsx";
import { ChevronRight } from "lucide-react";
import { useId, useState } from "react";
import { type NodePath, pathKey } from "../-components/node-path";
import styles from "./builder.module.css";
import { DESCRIPTORS } from "./descriptors";
import { layerLabel } from "./layers";
import { ProblemIcon } from "./ProblemIcon";
import { getNode, type Layout } from "./paths";
import { LEVEL_LABELS, summaryText, worstLevel } from "./problem-text";
import type { Problem } from "./problems";
import type { RequiredName } from "./required";

/** Everything wrong with the template: a count, and on request the whole list. */
export function ProblemSummary({
	schema,
	problems,
	addable,
	onAdd,
	onShow,
}: {
	schema: Layout;
	problems: readonly Problem[];
	/** Missing required fields that can simply be added. */
	addable: readonly RequiredName[];
	onAdd: () => void;
	onShow: (path: NodePath) => void;
}) {
	const [isOpen, setOpen] = useState(false);
	const listId = useId();
	if (problems.length === 0) return null;

	return (
		<section
			className={styles["problems"]}
			aria-label="Template problems"
			data-builder-problems
		>
			<div className={styles["problems-line"]}>
				<ProblemIcon level={worstLevel(problems)} />
				<span className={styles["problems-text"]}>{summaryText(problems)}</span>
				{addable.length > 0 ? (
					<button type="button" className={styles["compact-button"]} onClick={onAdd}>
						{addable.length > 1 ? "Add them" : "Add it"}
					</button>
				) : null}
				<button
					type="button"
					className={clsx(styles["compact-button"], styles["problems-toggle"])}
					aria-expanded={isOpen}
					aria-controls={isOpen ? listId : undefined}
					onClick={() => setOpen(!isOpen)}
				>
					<ChevronRight aria-hidden="true" />
					Details
				</button>
			</div>
			{isOpen ? (
				<ul id={listId} className={styles["problems-list"]}>
					{problems.map(({ path, level, message }) => {
						const node = path ? getNode(schema, path) : undefined;
						const text = (
							<>
								<ProblemIcon level={level} />
								<span>
									<span className="visually-hidden">{LEVEL_LABELS[level]}: </span>
									{node ? <strong>{layerLabel(node)}: </strong> : null}
									{message}
								</span>
							</>
						);
						return (
							<li key={`${path ? pathKey(path) : ""} ${message}`}>
								{/* The pane can't edit a block of an unknown type. */}
								{path && node && Object.hasOwn(DESCRIPTORS, node.type) ? (
									<button
										type="button"
										className={styles["problem-item"]}
										onClick={(e) => {
											const button = e.currentTarget;
											onShow(path);
											button.focus();
										}}
									>
										{text}
									</button>
								) : (
									<div className={styles["problem-item"]}>{text}</div>
								)}
							</li>
						);
					})}
				</ul>
			) : null}
		</section>
	);
}
