import clsx from "clsx";
import { useRef, useState } from "react";
import { Button, Dialog, Popover } from "react-aria-components";
import help from "#/components/dice/DiceSyntaxHelp.module.css";
import { usePopoverToggle } from "#/lib/use-popover-toggle";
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
	const [open, setOpen] = useState(false);
	const triggerRef = useRef<HTMLButtonElement>(null);
	const toggle = usePopoverToggle(open, setOpen);

	return (
		<>
			<Button
				ref={triggerRef}
				className={help["trigger"]}
				aria-label="Formula syntax help"
				onPressStart={toggle.onPressStart}
				onPress={() => toggle.onOpenChange(true)}
			>
				?
			</Button>
			<Popover
				triggerRef={triggerRef}
				isOpen={open}
				onOpenChange={setOpen}
				placement="bottom end"
				className={`react-aria-Popover ${help["popover"]}`}
			>
				<Dialog aria-label="Formula syntax" className={help["content"]}>
					<dl className={clsx(help["list"], styles["formula-help"])}>
						{SYNTAX.map((entry) => (
							<div key={entry.token} className={help["entry"]}>
								<dt>
									<code>{entry.token}</code>
								</dt>
								<dd>
									{entry.description} <code>{entry.example}</code>
								</dd>
							</div>
						))}
					</dl>
				</Dialog>
			</Popover>
		</>
	);
}
