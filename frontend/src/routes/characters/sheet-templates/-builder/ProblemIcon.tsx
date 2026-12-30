import clsx from "clsx";
import { CircleAlert, TriangleAlert } from "lucide-react";
import styles from "./builder.module.css";
import type { ProblemLevel } from "./problems";

export function ProblemIcon({ level }: { level: ProblemLevel }) {
	const Icon = level === "error" ? CircleAlert : TriangleAlert;
	return (
		<Icon
			aria-hidden="true"
			data-level={level}
			className={clsx(styles["problem-icon"], styles[`problem-${level}`])}
		/>
	);
}
