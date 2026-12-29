import { SyntaxHelp } from "#/components/SyntaxHelp";
import styles from "./builder.module.css";

const SYNTAX = [
	{ token: "hp", description: "A field's value.", example: "stats.str.mod" },
	{ token: "$row.", description: "A field in the same row.", example: "$row.score" },
	{ token: "+ - * / %", description: "Arithmetic.", example: "(score - 10) / 2" },
	{ token: "== !=", description: "Equal, not equal.", example: "level == 1" },
	{ token: "< <= > >=", description: "Compare.", example: "hp <= 0" },
	{ token: "&& || !", description: "And, or, not.", example: "!(a || b)" },
	{ token: "if", description: "One value or another.", example: "if(hp > 0, 1, 0)" },
	{
		token: "floor ceil round",
		description: "Round down, up, or to the nearest.",
		example: "floor(level / 2)",
	},
	{ token: "abs", description: "Drop the minus sign.", example: "abs(x)" },
	{ token: "min max", description: "Smallest or largest.", example: "max(a, b, c)" },
	{
		token: "clamp",
		description: "Keep a value between two others.",
		example: "clamp(x, 0, 10)",
	},
	{ token: "sum", description: "Add them all.", example: "sum(a, b, c)" },
];

export function FormulaSyntaxHelp() {
	return (
		<SyntaxHelp
			label="Formula syntax help"
			title="Formula syntax"
			entries={SYNTAX}
			listClassName={styles["formula-help"]}
		/>
	);
}
