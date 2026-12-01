import { type Ref, useEffect, useImperativeHandle, useRef, useState } from "react";
import styles from "./Turnstile.module.css";

type TurnstileOptions = {
	sitekey: string;
	action: string;
	theme: "auto" | "light" | "dark";
	callback: (token: string) => void;
	"expired-callback": () => void;
	"error-callback": () => void;
};

declare global {
	interface Window {
		turnstile?: {
			render: (container: HTMLElement, options: TurnstileOptions) => string;
			reset: (widgetId: string) => void;
			remove: (widgetId: string) => void;
		};
	}
}

const SCRIPT_SRC =
	"https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";

export const TURNSTILE_SITE_KEY: string | undefined =
	import.meta.env.VITE_TURNSTILE_SITE_KEY || undefined;

// Without a site key the widget renders nothing and forms submit without a token (the API still decides)
export const TURNSTILE_ENABLED = !!TURNSTILE_SITE_KEY;

export type TurnstileHandle = {
	/** Tokens are single-use, so call this after every submit attempt that fails. */
	reset: () => void;
};

let scriptPromise: Promise<void> | null = null;

function loadScript(): Promise<void> {
	if (window.turnstile) return Promise.resolve();
	scriptPromise ??= new Promise<void>((resolve, reject) => {
		const script = document.createElement("script");
		script.src = SCRIPT_SRC;
		script.async = true;
		script.defer = true;
		script.onload = () => resolve();
		script.onerror = () => {
			script.remove();
			scriptPromise = null;
			reject(new Error("Turnstile failed to load"));
		};
		document.head.appendChild(script);
	});
	return scriptPromise;
}

export function Turnstile({
	action,
	onToken,
	ref,
}: {
	action: "register" | "contact";
	onToken: (token: string | null) => void;
	ref?: Ref<TurnstileHandle>;
}) {
	const containerRef = useRef<HTMLDivElement>(null);
	const widgetIdRef = useRef<string | null>(null);
	const onTokenRef = useRef(onToken);
	const [loadFailed, setLoadFailed] = useState(false);

	useEffect(() => {
		onTokenRef.current = onToken;
	});

	useImperativeHandle(ref, () => ({
		reset: () => {
			onTokenRef.current(null);
			if (widgetIdRef.current !== null) window.turnstile?.reset(widgetIdRef.current);
		},
	}));

	useEffect(() => {
		if (!TURNSTILE_SITE_KEY) return;
		let cancelled = false;

		loadScript()
			.then(() => {
				const container = containerRef.current;
				if (cancelled || !container || !window.turnstile) return;
				widgetIdRef.current = window.turnstile.render(container, {
					sitekey: TURNSTILE_SITE_KEY,
					action,
					theme: "auto",
					callback: (token) => onTokenRef.current(token),
					"expired-callback": () => onTokenRef.current(null),
					"error-callback": () => onTokenRef.current(null),
				});
			})
			.catch(() => {
				if (!cancelled) setLoadFailed(true);
			});

		return () => {
			cancelled = true;
			if (widgetIdRef.current !== null) {
				window.turnstile?.remove(widgetIdRef.current);
				widgetIdRef.current = null;
			}
		};
	}, [action]);

	if (!TURNSTILE_SITE_KEY) return null;

	return (
		<>
			<div ref={containerRef} className={styles["turnstile"]} />
			{loadFailed && (
				<p className={styles["load-error"]}>
					The verification couldn't load. Check your connection and refresh the page.
				</p>
			)}
		</>
	);
}
