import { useEffect, useRef } from "react";
import styles from "./-thread-load-edge.module.css";
import type { LoadDirection } from "./-thread-range";

const LABELS: Record<LoadDirection, string> = {
	previous: "Load previous",
	more: "Load more",
};

export function ThreadLoadEdge({
	direction,
	hasMore,
	isLoading,
	autoLoad,
	onLoad,
}: {
	direction: LoadDirection;
	hasMore: boolean;
	isLoading: boolean;
	autoLoad: boolean;
	onLoad: () => void;
}) {
	const sentinelRef = useRef<HTMLDivElement>(null);
	const onLoadRef = useRef(onLoad);
	useEffect(() => {
		onLoadRef.current = onLoad;
	});

	// The observer is rebuilt when a load finishes: it only reports changes, so a
	// sentinel that is still near the viewport has to be re-observed to load again.
	useEffect(() => {
		const sentinel = sentinelRef.current;
		if (!autoLoad || !hasMore || isLoading || !sentinel) return;
		const observer = new IntersectionObserver(
			(entries) => {
				if (entries.some((entry) => entry.isIntersecting)) onLoadRef.current();
			},
			{ rootMargin: "100% 0px" },
		);
		observer.observe(sentinel);
		return () => observer.disconnect();
	}, [autoLoad, hasMore, isLoading]);

	if (isLoading) {
		return (
			<div className={styles["thread-load-edge"]}>
				<output className={styles["loading"]}>Loading…</output>
			</div>
		);
	}
	if (!hasMore) return null;
	return (
		<div className={styles["thread-load-edge"]}>
			{autoLoad ? (
				<div ref={sentinelRef} className={styles["sentinel"]} aria-hidden="true" />
			) : (
				<button type="button" onClick={onLoad}>
					{LABELS[direction]}
				</button>
			)}
		</div>
	);
}
