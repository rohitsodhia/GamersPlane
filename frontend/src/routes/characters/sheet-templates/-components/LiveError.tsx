import styles from "./char-sheet.module.css";

export function LiveError({ error }: { error: string | null }) {
	return error ? (
		<span role="alert" className={styles["live-error"]}>
			{error}
		</span>
	) : null;
}
