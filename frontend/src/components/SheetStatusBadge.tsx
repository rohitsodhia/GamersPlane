import type { CharacterSheetStatus } from "#/queries/characterSheet";
import styles from "./SheetStatusBadge.module.css";

const LABELS: Record<CharacterSheetStatus, string> = {
	private: "Private",
	public: "Public",
	official: "Official",
	retired: "Retired",
};

export function SheetStatusBadge({ status }: { status: CharacterSheetStatus }) {
	return (
		<span className={styles["badge"]} data-status={status}>
			{LABELS[status]}
		</span>
	);
}
