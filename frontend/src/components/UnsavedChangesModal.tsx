import { Button, Dialog, Heading, Modal, ModalOverlay } from "react-aria-components";
import styles from "./UnsavedChangesModal.module.css";

// Closing it any way other than "Leave without saving" (Escape, a click outside)
// counts as staying.
export function UnsavedChangesModal({
	isOpen,
	onStay,
	onLeave,
}: {
	isOpen: boolean;
	onStay: () => void;
	onLeave: () => void;
}) {
	return (
		<ModalOverlay
			className={styles["overlay"]}
			isOpen={isOpen}
			onOpenChange={(open) => {
				if (!open) onStay();
			}}
			isDismissable
		>
			<Modal className={styles["modal"]}>
				<Dialog role="alertdialog" className={styles["dialog"]}>
					<Heading slot="title" className={styles["title"]}>
						Unsaved changes
					</Heading>
					<p className={styles["body"]}>
						You have unsaved changes. If you leave this page, they will be lost.
					</p>
					<div className={styles["actions"]}>
						<Button className="skew-btn" onPress={onLeave}>
							Leave without saving
						</Button>
						<Button className="skew-btn" onPress={onStay} autoFocus>
							Stay
						</Button>
					</div>
				</Dialog>
			</Modal>
		</ModalOverlay>
	);
}
