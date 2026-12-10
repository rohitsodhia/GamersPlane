import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { npcsQueryOptions } from "#/queries/quick-npcs";
import styles from "#/routes/games/$gameId/index.module.css";

// The game page's NPC Roster section: how many NPCs the viewer can use, and the
// way to the page that manages them.
export function QuickNpcList({
	gameId,
	margin,
	isReadOnly = false,
}: {
	gameId: number;
	margin: number;
	isReadOnly?: boolean;
}) {
	const { data: npcs, isError } = useQuery(npcsQueryOptions({ kind: "game", gameId }));

	return (
		<div id="npc-roster">
			<h2 className="headerbar hb-dark">
				<i className="ra ra-hood" /> NPC Roster
			</h2>
			<div style={{ marginInline: margin }}>
				{isError ? (
					<div className="error">Failed to load the NPC Roster</div>
				) : (
					npcs && (
						<p className={styles["notice"]}>
							{npcs.length === 0
								? "No NPCs yet."
								: `${npcs.length} ${npcs.length === 1 ? "NPC" : "NPCs"} you can use.`}
						</p>
					)
				)}
				<p className="align-center">
					<Link to="/games/$gameId/npcs" params={{ gameId }} className="skew-btn">
						{isReadOnly ? "View the NPC Roster" : "Manage the NPC Roster"}
					</Link>
				</p>
			</div>
		</div>
	);
}
