import { useRef, useState } from "react";
import { Button, Dialog, Popover } from "react-aria-components";
import { DICE_SYNTAX } from "#/lib/dice-syntax";
import { usePopoverToggle } from "#/lib/use-popover-toggle";
import styles from "./DiceSyntaxHelp.module.css";

export function DiceSyntaxHelp() {
	const [open, setOpen] = useState(false);
	const triggerRef = useRef<HTMLButtonElement>(null);
	const toggle = usePopoverToggle(open, setOpen);

	return (
		<>
			<Button
				ref={triggerRef}
				className={styles["trigger"]}
				aria-label="Dice syntax help"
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
				<Dialog aria-label="Dice syntax" className={styles["content"]}>
					<dl className={styles["list"]}>
						{DICE_SYNTAX.map((entry) => (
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
