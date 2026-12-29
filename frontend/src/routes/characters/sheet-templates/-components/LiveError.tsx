import styles from "./char-sheet.module.css";

export function LiveError({ error, id }: { error: string | null; id?: string }) {
	return error ? (
		<span id={id} role="alert" className={styles["live-error"]}>
			{error}
		</span>
	) : null;
}
