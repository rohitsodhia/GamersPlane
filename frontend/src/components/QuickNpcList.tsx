import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { recentNpcs, tagCounts } from "#/lib/npc-groups";
import { npcsQueryOptions } from "#/queries/quick-npcs";
import styles from "./QuickNpcList.module.css";

const RECENT_LIMIT = 6;

// The game page's NPC Roster section: who was posted as lately, how the roster
// is tagged, and the way to the page that manages it.
export function QuickNpcList({
	gameId,
	margin,
	isGM,
	isReadOnly = false,
}: {
	gameId: number;
	margin: number;
	isGM: boolean;
	isReadOnly?: boolean;
}) {
	const { data: npcs, isError } = useQuery(npcsQueryOptions({ kind: "game", gameId }));

	if (!isError && npcs && npcs.length === 0 && !isGM) return null;

	const recent = npcs ? recentNpcs(npcs, RECENT_LIMIT) : [];
	const { tags, untagged } = npcs ? tagCounts(npcs) : { tags: [], untagged: 0 };
	const buttonLabel =
		isGM && !isReadOnly ? (npcs?.length === 0 ? "Add NPCs" : "Manage") : "View all";

	return (
		<div id="npc-roster">
			<div className={styles["controls"]} style={{ marginLeft: margin }}>
				<Link to="/games/$gameId/npcs" params={{ gameId }} className="skew-btn">
					{buttonLabel}
				</Link>
			</div>
			<h2 className="headerbar hb-dark has-topper">
				<i className="ra ra-hood" /> NPC Roster
			</h2>
			<div className={styles["body"]} style={{ marginInline: margin }}>
				{isError ? (
					<div className="error">Failed to load the NPC Roster</div>
				) : (
					npcs && (
						<>
							{recent.length > 0 && (
								<section>
									<h3 className={styles["heading"]}>Recently used</h3>
									<ul className={styles["recent"]}>
										{recent.map((npc) => (
											<li key={npc.id}>
												<Link
													to="/games/$gameId/npcs"
													params={{ gameId }}
													search={{ npc: npc.id }}
													className={styles["npc"]}
												>
													{npc.image ? (
														<img
															className={styles["avatar"]}
															src={npc.image.url}
															alt=""
														/>
													) : (
														<span className={styles["avatar"]} aria-hidden="true">
															{npc.name.charAt(0).toLocaleUpperCase()}
														</span>
													)}
													<span className={styles["name"]}>{npc.name}</span>
												</Link>
											</li>
										))}
									</ul>
								</section>
							)}
							{tags.length > 0 && (
								<section>
									<h3 className={styles["heading"]}>Tags</h3>
									<ul className={styles["chips"]}>
										{tags.map(({ name, count }) => (
											<li key={name}>
												<Link
													to="/games/$gameId/npcs"
													params={{ gameId }}
													search={{ tag: name }}
													className={styles["chip"]}
												>
													{name} ({count})
												</Link>
											</li>
										))}
										{untagged > 0 && (
											<li>
												<Link
													to="/games/$gameId/npcs"
													params={{ gameId }}
													search={{ untagged: true }}
													className={styles["chip"]}
												>
													Untagged ({untagged})
												</Link>
											</li>
										)}
									</ul>
								</section>
							)}
							{recent.length === 0 && tags.length === 0 && (
								<p className={styles["notice"]}>
									{npcs.length === 0
										? "No NPCs yet."
										: npcs.length === 1
											? "1 NPC, not used in a post yet."
											: `${npcs.length} NPCs, none used in a post yet.`}
								</p>
							)}
						</>
					)
				)}
			</div>
		</div>
	);
}
