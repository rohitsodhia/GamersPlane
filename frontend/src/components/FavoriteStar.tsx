import styles from "./FavoriteStar.module.css";

export function FavoriteStar() {
	return (
		<span className={styles["favorite-star"]}>
			<span aria-hidden="true">★</span>
			<span className="visually-hidden">Favorite</span>
		</span>
	);
}
