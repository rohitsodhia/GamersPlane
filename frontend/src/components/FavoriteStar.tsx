import styles from "./FavoriteStar.module.css";

/** A star marking an item the viewer favorited, placed after its label. */
export function FavoriteStar() {
	return (
		<span className={styles["favorite-star"]}>
			<span aria-hidden="true">★</span>
			<span className="visually-hidden">Favorite</span>
		</span>
	);
}
