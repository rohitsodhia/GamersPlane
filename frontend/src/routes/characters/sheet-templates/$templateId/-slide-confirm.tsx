import clsx from "clsx";
import type { ReactNode } from "react";
import styles from "./-slide-confirm.module.css";

// A confirmation that slides open beneath whatever triggers it. Closed, it's
// `inert`, so its buttons drop out of the tab order while hidden.
export function SlideConfirm({
	id,
	open,
	boxClassName,
	disabled,
	error,
	onConfirm,
	onCancel,
	children,
}: {
	id: string;
	open: boolean;
	// On the box, not the root, so any spacing it adds collapses away with it.
	boxClassName?: string;
	disabled: boolean;
	error: string | null;
	onConfirm: () => void;
	onCancel: () => void;
	children: ReactNode;
}) {
	return (
		<div id={id} className={styles["confirm"]} data-open={open} inert={!open}>
			<div className={styles["confirm-inner"]}>
				<div className={clsx(styles["confirm-box"], boxClassName)}>
					{children}
					<div className={styles["confirm-actions"]}>
						<button
							type="button"
							className="skew-btn"
							onClick={onConfirm}
							disabled={disabled}
						>
							Confirm
						</button>
						<button
							type="button"
							className="skew-btn"
							onClick={onCancel}
							disabled={disabled}
						>
							Cancel
						</button>
						{error ? (
							<span className="error" role="alert">
								{error}
							</span>
						) : null}
					</div>
				</div>
			</div>
		</div>
	);
}
