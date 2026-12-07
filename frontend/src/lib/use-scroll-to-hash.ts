import { useLocation } from "@tanstack/react-router";
import { useEffect } from "react";

/**
 * TanStack Router's own hash scroll fires before client-rendered targets exist
 * and never retries, so this scrolls once the target mounts; pass the data it
 * depends on as `deps`. On a fresh load it scrolls again once fonts settle
 * (`font-display: swap` reflows text below the fold). Pair with
 * `scroll-margin-top` for the fixed header.
 */
export function useScrollToHash(deps: unknown[]) {
	const hash = useLocation({ select: (location) => location.hash });

	useEffect(() => {
		if (!hash) return;
		document.getElementById(hash)?.scrollIntoView();
		document.fonts.ready.then(() => {
			document.getElementById(hash)?.scrollIntoView();
		});
	}, [hash, ...deps]);
}
