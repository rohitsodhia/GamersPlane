import type { SheetTemplateStatus } from "#/queries/sheetTemplate";
import styles from "./TemplateStatusBadge.module.css";

const LABELS: Record<SheetTemplateStatus, string> = {
	private: "Private",
	public: "Public",
	official: "Official",
	retired: "Retired",
};

export function TemplateStatusBadge({ status }: { status: SheetTemplateStatus }) {
	return (
		<span className={styles["badge"]} data-status={status}>
			{LABELS[status]}
		</span>
	);
}
