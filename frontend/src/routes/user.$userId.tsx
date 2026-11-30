import {
	useMutation,
	useQuery,
	useQueryClient,
	useSuspenseQuery,
} from "@tanstack/react-query";
import { createFileRoute, Link, notFound } from "@tanstack/react-router";
import clsx from "clsx";
import { type CSSProperties, useState } from "react";
import { inactiveLabel } from "#/components/InactiveMarker";
import RAIcon from "#/components/RAIcon";
import { ReportLink } from "#/components/ReportLink";
import { formatDate } from "#/lib/format-date";
import { useHbMargined } from "#/lib/use-hb-margined";
import { hasCustomAvatar, lastActivityText } from "#/lib/users";
import { hasPermission, meQueryOptions } from "#/queries/me";
import { toggleUserBan, userQueryOptions } from "#/queries/users";
import { useAuthStore } from "#/stores/auth";
import styles from "./user.$userId.module.css";

export const Route = createFileRoute("/user/$userId")({
	params: {
		parse: (params) => ({ userId: Number(params.userId) }),
	},
	beforeLoad: ({ params }) => {
		if (!Number.isInteger(params.userId) || params.userId < 1) throw notFound();
	},
	loader: async ({ context, params }) => {
		try {
			await context.queryClient.ensureQueryData(userQueryOptions(params.userId));
		} catch {
			throw notFound();
		}
	},
	component: RouteComponent,
});

type SystemCount = { system: { id: string; name: string }; count: number };

function StatCard({ system, label }: { system: SystemCount["system"]; label: string }) {
	const [logoMissing, setLogoMissing] = useState(false);
	return (
		<div className={styles["stat-card"]}>
			<div className={styles["stat-logo"]}>
				{logoMissing ? (
					<span className={styles["stat-logo-text"]}>{system.name}</span>
				) : (
					<img
						src={`/images/logos/${system.id}.png`}
						alt=""
						onError={() => setLogoMissing(true)}
						// An image that failed before hydration never fires onError here.
						ref={(img) => {
							if (img?.complete && img.naturalWidth === 0) setLogoMissing(true);
						}}
					/>
				)}
			</div>
			{!logoMissing && <p>{system.name}</p>}
			<p>{label}</p>
		</div>
	);
}

function SystemStats({
	id,
	title,
	summary,
	unit,
	total,
	systems,
	empty,
}: {
	id: string;
	title: string;
	summary: string;
	unit: string;
	total: number;
	systems: SystemCount[];
	empty: string;
}) {
	const ranked = [...systems].sort(
		(a, b) => b.count - a.count || a.system.name.localeCompare(b.system.name),
	);
	return (
		<div id={id}>
			<h2 className="headerbar hb-dark">{title}</h2>
			{ranked.length > 0 && <p className="hb-margined">{summary}</p>}
			<div className={clsx(styles["stat-grid"], "hb-margined")}>
				{ranked.map(({ system, count }) => (
					<StatCard
						key={system.id}
						system={system}
						label={`${count} ${unit}${count > 1 ? "s" : ""} - ${total > 0 ? Math.round((count / total) * 100) : 0}%`}
					/>
				))}
				{ranked.length === 0 && <div className={styles["no-items"]}>{empty}</div>}
			</div>
		</div>
	);
}

function RouteComponent() {
	const { userId } = Route.useParams();
	const { data: user } = useSuspenseQuery(userQueryOptions(userId));

	const queryClient = useQueryClient();
	const token = useAuthStore((state) => state.token);
	const { data: me } = useQuery({ ...meQueryOptions, enabled: !!token });

	// user 1 is the protected system account and can't be banned
	const allowBan = hasPermission(me, "manage_users") && user.id !== 1;

	const ban = useMutation({
		mutationFn: () => toggleUserBan(user.id),
		onSuccess: () =>
			queryClient.invalidateQueries({ queryKey: userQueryOptions(userId).queryKey }),
	});

	const inactive = inactiveLabel(user.lastActivity);
	const charCount = user.characters.count;
	const gameCount = user.gmStats.count;

	const hbMaginedMain = useHbMargined<HTMLHeadingElement>();
	const hbMaginedSub = useHbMargined<HTMLHeadingElement>();

	return (
		<div>
			<h1 className="headerbar" ref={hbMaginedMain.ref}>
				{user.username}
			</h1>
			<div
				className="hb-margined"
				style={{ "--hb-margin": `${hbMaginedMain.margin}px` } as CSSProperties}
			>
				{allowBan && (
					<div className="align-right">
						<Link
							to="/acp/users/$userId"
							params={{ userId: user.id }}
							className="skew-btn"
						>
							ACP Logs
						</Link>
						<button
							type="button"
							onClick={() => ban.mutate()}
							disabled={ban.isPending}
							className="skew-btn"
						>
							{user.banned ? "Unban" : "Ban"} User
						</button>
					</div>
				)}
				<div className={styles["user-profile-struct"]}>
					<div className={styles["avatar-wrapper"]}>
						<img src={user.avatar} className="avatar" alt={`${user.username} Avatar`} />
						<div>
							<Link to="/pms/send" search={{ userId: user.id }}>
								Send Private Message
							</Link>
						</div>
						{me && me.id !== user.id && (
							<>
								<div>
									<ReportLink
										targetType="user"
										targetId={user.id}
										targetLabel={`user ${user.username}`}
									>
										Report user
									</ReportLink>
								</div>
								{hasCustomAvatar(user.avatar) && (
									<div>
										<ReportLink
											targetType="user_avatar"
											targetId={user.id}
											targetLabel={`avatar of ${user.username}`}
										>
											Report avatar
										</ReportLink>
									</div>
								)}
							</>
						)}
					</div>
					<div
						className={styles["user-profile-info"]}
						style={{ "--hb-margin": `${hbMaginedSub.margin}px` } as CSSProperties}
					>
						<h2 className="headerbar hb-dark" ref={hbMaginedSub.ref}>
							User Information
						</h2>
						<div className={clsx(styles["section-info"], "hb-margined")}>
							<div>
								<strong>Member Since</strong>
								<div>{formatDate(user.joinDate)}</div>
							</div>
							{inactive ? (
								<div>
									<strong>Inactive</strong>
									<div>{inactive}</div>
								</div>
							) : (
								user.lastActivity && (
									<div>
										<strong>Last activity</strong>
										<div>{lastActivityText(user.lastActivity)}</div>
									</div>
								)
							)}
							{user.pronouns && (
								<div>
									<strong>Pronouns</strong>
									<div>{user.pronouns}</div>
								</div>
							)}
							{user.showAge && (
								<div>
									<strong>Age</strong>
									<div>{user.age}</div>
								</div>
							)}
							{user.location && (
								<div>
									<strong>Location</strong>
									<div>{user.location}</div>
								</div>
							)}
						</div>
						{(user.lookingForAGame || user.gameInterests) && (
							<div id="gameInterests" className="userInfoBox">
								<h2 className="headerbar hb-dark">
									<RAIcon className="ra-health" />{" "}
									{user.lookingForAGame
										? "I'm looking for a game"
										: "My game interests"}
								</h2>
								<div className={clsx(styles["game-interests"], "hb-margined")}>
									{user.gameInterests}
								</div>
							</div>
						)}
						<h2 className="headerbar hb-dark">Forum Stats</h2>
						<div className={clsx(styles["section-info"], "hb-margined")}>
							<div>
								<strong>Total Posts:</strong>
								<div>{user.postCount}</div>
							</div>
							<div>
								<strong>Community Posts:</strong>
								<div>{user.communityPostCount}</div>
							</div>
							<div>
								<strong>Game Posts:</strong>
								<div>{user.gamePostCount}</div>
							</div>
						</div>
						{user.activeGames.length > 0 && (
							<div className="activeGames userInfoBox">
								<h2 className="headerbar hb-dark">Active Games</h2>
								<div className="hb-margined">
									<p>Game activity this week</p>
									<ul className={styles["active-games"]}>
										{user.activeGames.map((activeGame) => (
											<li key={activeGame.id}>
												{activeGame.isGM && (
													<span
														className={clsx("badge badge-game-gm", styles["game-role"])}
													>
														GM
													</span>
												)}
												<Link
													to="/games/$gameId"
													params={{ gameId: activeGame.id }}
													className={styles["game-title"]}
												>
													{activeGame.name}
												</Link>
												<span className={styles["game-system"]}>
													{activeGame.system}
												</span>
												{activeGame.forumId && (
													<Link
														to="/forums/{-$forumId}"
														params={{ forumId: activeGame.forumId }}
														className={clsx(
															"badge badge-game-public",
															styles["game-forum"],
														)}
													>
														Public
													</Link>
												)}
											</li>
										))}
									</ul>
								</div>
							</div>
						)}
						<SystemStats
							id="charStats"
							title="Characters Stats"
							summary={`${user.username} has made ${charCount} character${charCount > 1 ? "s" : ""} so far.`}
							unit="char"
							total={charCount}
							systems={user.characters.systems}
							empty={`${user.username} has not yet made any characters.`}
						/>
						<SystemStats
							id="gameStats"
							title="GM Stats"
							summary={`${user.username} has run ${gameCount} game${gameCount > 1 ? "s" : ""} so far.`}
							unit="game"
							total={gameCount}
							systems={user.gmStats.systems}
							empty={`${user.username} has not yet run any games.`}
						/>
					</div>
				</div>
			</div>
		</div>
	);
}
