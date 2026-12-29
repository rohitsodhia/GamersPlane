import clsx from "clsx";
import { useRef, useState } from "react";
import { Button, Dialog, Popover } from "react-aria-components";
import { usePopoverToggle } from "#/lib/use-popover-toggle";
import styles from "./SyntaxHelp.module.css";

export interface SyntaxEntry {
	token: string;
	description: string;
	example: string;
}

/** A "?" button that opens a table of a small language's syntax. */
export function SyntaxHelp({
	label,
	title,
	entries,
	listClassName,
}: {
	/** The button's accessible name. */
	label: string;
	/** The popover's accessible name. */
	title: string;
	entries: readonly SyntaxEntry[];
	listClassName?: string;
}) {
	const [open, setOpen] = useState(false);
	const triggerRef = useRef<HTMLButtonElement>(null);
	const toggle = usePopoverToggle(open, setOpen);

	return (
		<>
			<Button
				ref={triggerRef}
				className={styles["trigger"]}
				aria-label={label}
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
				className={`react-aria-Popover ${styles["popover"]}`}
			>
				<Dialog aria-label={title} className={styles["content"]}>
					<dl className={clsx(styles["list"], listClassName)}>
						{entries.map((entry) => (
							<div key={entry.token} className={styles["entry"]}>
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
