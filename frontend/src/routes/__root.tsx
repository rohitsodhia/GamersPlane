import { TanStackDevtools } from "@tanstack/react-devtools";
import { type QueryClient, useQuery } from "@tanstack/react-query";
import {
	createRootRouteWithContext,
	HeadContent,
	Outlet,
	Scripts,
} from "@tanstack/react-router";
import { TanStackRouterDevtoolsPanel } from "@tanstack/react-router-devtools";
import clsx from "clsx";
import { useEffect, useState } from "react";
import Footer from "#/components/Footer";
import GameBar from "#/components/GameBar";
import Header from "#/components/Header";
import NotFound from "#/components/NotFound";
import TanStackQueryDevtools from "#/integrations/tanstack-query/devtools";
import { backgroundStyle } from "#/lib/game-background";
import { isTokenExpiringSoon, isTokenValid } from "#/lib/jwt";
import { formatPageTitle } from "#/lib/page-title";
import { gameDetailsQueryOptions } from "#/queries/game";
import { meHeaderQueryOptions, meQueryOptions } from "#/queries/me";
import { referralLinksQueryOptions } from "#/queries/referralLinks";
import { refreshToken } from "#/queries/refresh";
import racCss from "#/rac.css?url";
import { useAuthStore } from "#/stores/auth";
import { useGameBarStore } from "#/stores/game-bar";
import { useLayoutStore } from "#/stores/layout";
import appCss from "#/styles.css?url";

const REFRESH_THRESHOLD_MS = 1000 * 60 * 60 * 24 * 2;

interface MyRouterContext {
	queryClient: QueryClient;
}

export const Route = createRootRouteWithContext<MyRouterContext>()({
	// A notFound() from any route (or an unmatched URL) is handled at the root, and
	// the failing child's own head never runs, so the title is set here.
	head: ({ match }) => ({
		meta: [
			{
				charSet: "utf-8",
			},
			{
				name: "viewport",
				content: "width=device-width, initial-scale=1",
			},
			{
				title: formatPageTitle(match._notFound ? "Not Found" : undefined),
			},
			{
				name: "apple-mobile-web-app-title",
				content: "Gamers' Plane",
			},
		],
		links: [
			{
				rel: "icon",
				type: "image/png",
				href: "/favicon-96x96.png",
				sizes: "96x96",
			},
			{
				rel: "icon",
				type: "image/svg+xml",
				href: "/favicon.svg",
			},
			{
				rel: "shortcut icon",
				href: "/favicon.ico",
			},
			{
				rel: "apple-touch-icon",
				sizes: "180x180",
				href: "/apple-touch-icon.png",
			},
			{
				rel: "manifest",
				href: "/site.webmanifest",
			},
			{
				rel: "preload",
				href: "/fonts/LucidaGrande.woff2",
				as: "font",
				type: "font/woff2",
				crossOrigin: "anonymous",
			},
			{
				rel: "stylesheet",
				href: appCss,
			},
			{
				rel: "stylesheet",
				href: racCss,
			},
		],
	}),
	shellComponent: RootDocument,
	component: RootLayout,
	// Settles the auth token in beforeLoad rather than the loader: beforeLoads run
	// parent-to-child before any loader, while loaders run in parallel, so doing
	// it here guarantees child loaders (e.g. "/" deciding Landing vs. Home) read
	// the final token from the store.
	beforeLoad: async () => {
		const { token, setToken } = useAuthStore.getState();
		if (token && !isTokenValid(token)) {
			setToken(null);
			return;
		}
		if (token && isTokenExpiringSoon(token, REFRESH_THRESHOLD_MS)) {
			setToken(await refreshToken());
		}
	},
	loader: async ({ context }) => {
		const { token, setToken } = useAuthStore.getState();
		const validToken = isTokenValid(token);
		await Promise.all([
			// The SPA shell is prerendered at build time, possibly with no API to reach.
			context.queryClient.ensureQueryData(referralLinksQueryOptions).catch(() => {}),
			...(validToken
				? [
						context.queryClient
							.ensureQueryData(meQueryOptions)
							.catch(() => setToken(null)),
						context.queryClient.ensureQueryData(meHeaderQueryOptions).catch(() => {}),
					]
				: []),
		]);
	},
	notFoundComponent: NotFound,
});

function RootLayout() {
	const token = useAuthStore((state) => state.token);
	const { isFetched: meFetched } = useQuery({ ...meQueryOptions, enabled: !!token });
	const { isFetched: referralLinksFetched } = useQuery(referralLinksQueryOptions);
	const noGap = useLayoutStore((state) => state.noGap);

	const [mounted, setMounted] = useState(false);
	useEffect(() => setMounted(true), []);
	// `mounted` is false in the prerendered shell and on the first client commit;
	// Header/Footer wait for it so the shell's build-time content never flashes.
	const authResolved = mounted && (!token || meFetched);
	const referralLinksResolved = mounted && referralLinksFetched;

	const gameId = useGameBarStore((state) => state.gameId);
	const { data: game } = useQuery({
		...gameDetailsQueryOptions(gameId ?? 0),
		enabled: mounted && gameId !== null,
	});
	const background =
		mounted && gameId !== null ? (game?.advanced_options?.background ?? null) : null;

	return (
		<>
			{authResolved && <Header />}
			<main
				className={clsx(
					"page-wrap",
					noGap && "no-gap",
					background && "game-background",
				)}
				style={background ? backgroundStyle(background, background.url) : undefined}
			>
				<Outlet />
			</main>
			{referralLinksResolved && <Footer />}
			{authResolved && <GameBar />}
		</>
	);
}

function RootDocument({ children }: { children: React.ReactNode }) {
	return (
		<html lang="en" suppressHydrationWarning>
			<head>
				<HeadContent />
			</head>
			<body>
				{children}
				<TanStackDevtools
					config={{
						position: "bottom-right",
					}}
					plugins={[
						{
							name: "Tanstack Router",
							render: <TanStackRouterDevtoolsPanel />,
						},
						TanStackQueryDevtools,
					]}
				/>
				<Scripts />
			</body>
		</html>
	);
}
