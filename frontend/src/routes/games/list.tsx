import { createFileRoute, Link, Outlet } from "@tanstack/react-router";
import { z } from "zod";
import {
	gameFiltersSearchSchema,
	ListFilters,
	listFiltersSearchSchema,
} from "#/components/ListFilters";
import { pageHead } from "#/lib/page-title";
import { useHbMargined } from "#/lib/use-hb-margined";
import { systemsQueryOptions } from "#/queries/systems";
import styles from "./list.module.css";

export const Route = createFileRoute("/games/list")({
	head: () =>
		pageHead(
			"Browse Games",
			"Browse play-by-post tabletop RPG games on Gamers' Plane and find one that's recruiting players.",
		),
	validateSearch: listFiltersSearchSchema.extend(gameFiltersSearchSchema.shape).extend({
		page: z.number().optional(),
	}),
	loader: async ({ context }) => {
		await context.queryClient.ensureQueryData(systemsQueryOptions({ basic: true }));
	},
	component: RouteComponent,
});

function RouteComponent() {
	const hbMargined = useHbMargined<HTMLHeadingElement>();

	return (
		<div>
			<h1 className="headerbar" ref={hbMargined.ref}>
				<i className="ra ra-d6" /> Browse Games
			</h1>

			<div style={{ marginInline: hbMargined.margin }}>
				<p className={styles["notify-link"]}>
					<Link to="/profile" hash="new-game-notifications">
						Get notified of new games
					</Link>
				</p>
				<ListFilters
					filters={["search"]}
					moreFilters={["systems", "status", "postFrequency"]}
					idPrefix="games"
				/>

				<Outlet />
			</div>
		</div>
	);
}
