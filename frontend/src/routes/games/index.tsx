import { useMutation, useSuspenseQuery } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useState } from "react";
import { redirectToLoginOnAuthFailure, requireAuth } from "#/lib/auth-route";
import { pageTitle } from "#/lib/page-title";
import { useHbMargined } from "#/lib/use-hb-margined";
import { favoriteGame, type MyGameListItem, myGamesQueryOptions } from "#/queries/game";
import { GameRow } from "./-game-row";
import gameRowStyles from "./-game-row.module.css";
import styles from "./index.module.css";

export const Route = createFileRoute("/games/")({
	head: () => pageTitle("My Games"),
	beforeLoad: requireAuth,
	loader: ({ context, location }) =>
		redirectToLoginOnAuthFailure(
			context.queryClient.ensureQueryData(myGamesQueryOptions()),
			location,
		),
	component: RouteComponent,
});

function RouteComponent() {
	const { data: games } = useSuspenseQuery(myGamesQueryOptions());

	const [favoriteOverrides, setFavoriteOverrides] = useState<Record<number, boolean>>(
		{},
	);
	const favoriteMutation = useMutation({
		mutationFn: (gameId: number) => favoriteGame(gameId),
		onSuccess: (data, gameId) =>
			setFavoriteOverrides((prev) => ({ ...prev, [gameId]: data.favorite })),
	});

	const isFavorited = (game: MyGameListItem) =>
		favoriteOverrides[game.id] ?? game.favorited;
	// The API sends title order within a system, which the stable sort keeps.
	const sorted = [...games].sort(
		(a, b) =>
			Number(isFavorited(b)) - Number(isFavorited(a)) ||
			a.system_sort_name.localeCompare(b.system_sort_name),
	);
	const playing = sorted.filter((game) => !game.is_gm && !game.is_retired);
	const running = sorted.filter((game) => game.is_gm && !game.is_retired);
	const retired = sorted.filter((game) => game.is_retired);

	const playingHb = useHbMargined<HTMLHeadingElement>();
	const runningHb = useHbMargined<HTMLHeadingElement>();

	return (
		<div>
			<h1 className="headerbar">
				<i className="ra ra-gamers-plane" /> My Games
			</h1>

			<div id="games-playing">
				<div className={`hb-topper ${styles["topper"]}`}>
					<div className="trapezoid red-trapezoid">
						<Link to="/forums/{-$forumId}" params={{ forumId: 10 }}>
							Games Tavern
						</Link>
						<Link to="/games/list">Browse games</Link>
					</div>
				</div>
				<h2 className="headerbar hb-dark has-topper" ref={playingHb.ref}>
					Games I'm Playing
				</h2>
				{playing.length > 0 ? (
					<ul
						className={gameRowStyles["game-list"]}
						style={{ marginInline: playingHb.margin }}
					>
						{playing.map((game) => (
							<GameRow
								key={game.id}
								game={game}
								favorite={{
									favorited: favoriteOverrides[game.id] ?? game.favorited,
									onToggle: () => favoriteMutation.mutate(game.id),
									pending:
										favoriteMutation.isPending &&
										favoriteMutation.variables === game.id,
								}}
								end={<ForumLink forumId={game.forum_id} />}
							/>
						))}
					</ul>
				) : (
					<div className="empty-notice" style={{ marginInline: playingHb.margin }}>
						It seems you aren't playing any games yet.
						<br />
						You might want to <a href="/forums/">find one in the Games Tavern</a>.
					</div>
				)}
			</div>

			<div id="games-running">
				<div className={`hb-topper ${styles["topper"]}`}>
					<div className="trapezoid red-trapezoid">
						<Link to="/games/new">Create a New Game</Link>
					</div>
				</div>
				<h2 className="headerbar hb-dark has-topper" ref={runningHb.ref}>
					Games I'm Running
				</h2>
				{running.length > 0 ? (
					<ul
						className={gameRowStyles["game-list"]}
						style={{ marginInline: runningHb.margin }}
					>
						{running.map((game) => (
							<GameRow
								key={game.id}
								game={game}
								favorite={{
									favorited: favoriteOverrides[game.id] ?? game.favorited,
									onToggle: () => favoriteMutation.mutate(game.id),
									pending:
										favoriteMutation.isPending &&
										favoriteMutation.variables === game.id,
								}}
								end={<ForumLink forumId={game.forum_id} />}
								hideGM
							/>
						))}
					</ul>
				) : (
					<div className="empty-notice" style={{ marginInline: runningHb.margin }}>
						It seems you aren't running any games yet.
						<br />
						You might want to <Link to="/games/new">get started</Link>.
					</div>
				)}
			</div>

			{retired.length > 0 && (
				<details className={styles["retired-games"]}>
					<summary>Retired games</summary>
					<ul className={gameRowStyles["game-list"]}>
						{retired.map((game) => (
							<GameRow
								key={game.id}
								game={game}
								favorite={{
									favorited: favoriteOverrides[game.id] ?? game.favorited,
									onToggle: () => favoriteMutation.mutate(game.id),
									pending:
										favoriteMutation.isPending &&
										favoriteMutation.variables === game.id,
								}}
								end={<ForumLink forumId={game.forum_id} />}
							/>
						))}
					</ul>
				</details>
			)}
		</div>
	);
}

function ForumLink({ forumId }: { forumId: number }) {
	return (
		<Link
			to="/forums/{-$forumId}"
			params={{ forumId }}
			className={styles["forum-link"]}
		>
			<i className="ra ra-speech-bubble" /> Forum
		</Link>
	);
}
