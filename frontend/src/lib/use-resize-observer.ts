import { useLayoutEffect, useRef } from "react";

/**
 * `onResize` is read from a ref, so passing a new function each render doesn't
 * recreate the observer.
 */
export function useResizeObserver<T extends HTMLElement>(onResize: (el: T) => void) {
	const ref = useRef<T>(null);
	const onResizeRef = useRef(onResize);
	onResizeRef.current = onResize;

	useLayoutEffect(() => {
		const el = ref.current;
		if (!el) return;

		const measure = () => onResizeRef.current(el);
		measure();

		const observer = new ResizeObserver(measure);
		observer.observe(el);
		return () => observer.disconnect();
	}, []);

	return ref;
}
