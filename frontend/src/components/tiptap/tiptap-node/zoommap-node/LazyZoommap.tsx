import { useEffect, useRef, useState } from "react";
import { ZoommapViewer, type ZoommapViewerProps } from "./ZoommapViewer";

// About one screen above and below the viewport.
const LOAD_MARGIN = "100% 0px";

/** Mounts the viewer once the block is near the viewport, then keeps it mounted. */
export function LazyZoommap(props: ZoommapViewerProps) {
	const ref = useRef<HTMLDivElement>(null);
	const [near, setNear] = useState(typeof IntersectionObserver === "undefined");

	useEffect(() => {
		const element = ref.current;
		if (near || !element) return;
		const observer = new IntersectionObserver(
			(entries) => {
				if (entries.some((entry) => entry.isIntersecting)) setNear(true);
			},
			{ rootMargin: LOAD_MARGIN },
		);
		observer.observe(element);
		return () => observer.disconnect();
	}, [near]);

	return <div ref={ref}>{near ? <ZoommapViewer {...props} /> : null}</div>;
}
