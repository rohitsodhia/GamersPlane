import { useCallback, useEffect, useRef, useState } from "react";

/**
 * Flips on when `flash()` is called and off after `duration` ms; repeat calls
 * re-arm the timer. Pair with `<FadeOut>`.
 */
export function useFlash(duration = 3000) {
	const [active, setActive] = useState(false);
	const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

	const flash = useCallback(() => {
		clearTimeout(timer.current);
		setActive(true);
		timer.current = setTimeout(() => setActive(false), duration);
	}, [duration]);

	useEffect(() => () => clearTimeout(timer.current), []);

	return [active, flash] as const;
}
