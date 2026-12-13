import { type RefObject, useEffect, useLayoutEffect, useRef } from "react";

type Anchor = { element: Element; top: number };

/**
 * Keeps the post being read in place when content is added or grows above it
 * (a prepended page, late-loading images). Browsers with native scroll
 * anchoring have already corrected by the time this measures, so the offset is
 * 0 and nothing moves; it matters where they haven't. `firstPostId` changing
 * marks a prepend, which is corrected before paint.
 */
export function usePrependScrollAnchor(
	containerRef: RefObject<HTMLElement | null>,
	firstPostId: number | undefined,
) {
	const anchorRef = useRef<Anchor | null>(null);

	useEffect(() => {
		const container = containerRef.current;
		if (!container) return;

		const record = () => {
			for (const element of container.querySelectorAll("[data-page] > [id^='post-']")) {
				const { top, bottom } = element.getBoundingClientRect();
				if (bottom > 0) {
					anchorRef.current = { element, top };
					return;
				}
			}
			anchorRef.current = null;
		};
		const correct = () => {
			const anchor = anchorRef.current;
			if (!anchor?.element.isConnected) return record();
			const offset = anchor.element.getBoundingClientRect().top - anchor.top;
			if (Math.abs(offset) >= 1) {
				window.scrollBy({ top: offset, behavior: "instant" });
			}
		};

		let frame = 0;
		const onScroll = () => {
			cancelAnimationFrame(frame);
			frame = requestAnimationFrame(record);
		};
		record();
		window.addEventListener("scroll", onScroll, { passive: true });
		const resizeObserver = new ResizeObserver(correct);
		resizeObserver.observe(container);
		return () => {
			cancelAnimationFrame(frame);
			window.removeEventListener("scroll", onScroll);
			resizeObserver.disconnect();
		};
	}, [containerRef]);

	// biome-ignore lint/correctness/useExhaustiveDependencies: firstPostId is the trigger, not an input
	useLayoutEffect(() => {
		const anchor = anchorRef.current;
		if (!anchor?.element.isConnected) return;
		const offset = anchor.element.getBoundingClientRect().top - anchor.top;
		if (Math.abs(offset) >= 1) {
			window.scrollBy({ top: offset, behavior: "instant" });
		}
	}, [firstPostId]);
}
