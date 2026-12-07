import { useState } from "react";
import { useResizeObserver } from "#/lib/use-resize-observer";

/**
 * Measures a .headerbar's doubled margin-inline-start in px (it can be sized in
 * ems). Attach `ref` to the headerbar and apply `margin` to elements that must
 * line up with it. Measures on mount, so call the hook in the component that
 * renders the headerbar.
 */
export function useHbMargined<T extends HTMLElement>() {
	const [margin, setMargin] = useState(0);
	const [overPadding, setOverPadding] = useState(0);

	const ref = useResizeObserver<T>((el) => {
		const cs = getComputedStyle(el);
		setMargin(parseFloat(cs.marginInlineStart) * 2);
		setOverPadding(parseFloat(cs.marginInlineStart) - parseFloat(cs.marginInlineStart));
	});

	return { ref, margin, overPadding };
}
