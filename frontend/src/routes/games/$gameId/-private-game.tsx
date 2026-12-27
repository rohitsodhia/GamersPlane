import { Link } from "@tanstack/react-router";
import type { CSSProperties } from "react";
import { ReportLink } from "#/components/ReportLink";
import { formatDate } from "#/lib/format-date";
import { useHbMargined } from "#/lib/use-hb-margined";
import type { GameDetails } from "#/queries/game";
import type { BasicSystem } from "#/queries/systems";
import { DetailRow, systemName } from "./-details";
import styles from "./index.module.css";

export default function PrivateGamePage({
	game,
	systems,
	loggedIn,
}: {
	game: GameDetails;
	systems: BasicSystem[];
	loggedIn: boolean;
}) {
	const hbMarginedH1 = useHbMargined<HTMLHeadingElement>();
	const hbMarginedH2 = useHbMargined<HTMLHeadingElement>();

	return (
		<div>
			<h1 className={`headerbar ${styles["title"]}`} ref={hbMarginedH1.ref}>
				<i className="ra ra-d6" /> {game.title}
			</h1>

			<div
				className="hb-margined"
				style={{ "--hb-margin": `${hbMarginedH1.margin}px` } as CSSProperties}
			>
				{loggedIn && (
					<div className={styles["report-links"]}>
						<ReportLink targetType="game" targetId={game.id} targetLabel="this game">
							Report game
						</ReportLink>
					</div>
				)}
				<div className={styles["details"]}>
					<DetailRow label="Game Title">{game.title}</DetailRow>
					<DetailRow label="System">{systemName(systems, game.system)}</DetailRow>
					<DetailRow label="Game Master">
						<Link
							to="/user/$userId"
							params={{ userId: game.gm.id }}
							className="username"
						>
							{game.gm.username}
						</Link>
					</DetailRow>
					<DetailRow label="Created">{formatDate(game.created)}</DetailRow>
				</div>

				<div className={styles["private"]}>
					<h2 className="headerbar hb-dark" ref={hbMarginedH2.ref}>
						<i className="ra ra-locked-fortress" /> Private Game
					</h2>
					<div className="align-center" style={{ marginInline: hbMarginedH2.margin }}>
						<p>This game is private. Only its players can see the details.</p>
						<p>
							{loggedIn ? (
								<Link
									to="/pms/send"
									search={{ userId: game.gm.id }}
									className="skew-btn"
								>
									<i className="ra ra-quill-ink" /> Message the GM
								</Link>
							) : (
								<>
									Already in this game?{" "}
									<Link to="/login" search={{ redirect: `/games/${game.id}` }}>
										Login
									</Link>
								</>
							)}
						</p>
					</div>
				</div>
			</div>
		</div>
	);
}
