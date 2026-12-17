import { useQuery, useSuspenseQuery } from "@tanstack/react-query";
import { createFileRoute, Link, notFound } from "@tanstack/react-router";
import type { CSSProperties } from "react";
import { z } from "zod";
import type { TagFilter } from "#/lib/npc-groups";
import { pageTitle } from "#/lib/page-title";
import { useHbMargined } from "#/lib/use-hb-margined";
import { gameDetailsQueryOptions } from "#/queries/game";
import { meQueryOptions } from "#/queries/me";
import { useAuthStore } from "#/stores/auth";
import { useGameBarGame } from "#/stores/game-bar";
import { NpcRoster } from "./-npc-roster";

export const Route = createFileRoute("/games/$gameId/npcs")({
	params: {
		parse: (params) => ({ gameId: Number(params.gameId) }),
	},
	beforeLoad: ({ params }) => {
		if (!Number.isInteger(params.gameId) || params.gameId < 1) throw notFound();
	},
	loader: async ({ context, params }) => {
		try {
			const game = await context.queryClient.ensureQueryData(
				gameDetailsQueryOptions(params.gameId),
			);
			return { title: `NPC Roster: ${game.title}` };
		} catch {
			throw notFound();
		}
	},
	head: ({ loaderData }) => pageTitle(loaderData?.title),
	validateSearch: z.object({
		tag: z.coerce.string().optional().catch(undefined),
		untagged: z.literal(true).optional().catch(undefined),
		npc: z.coerce.number().int().min(1).optional().catch(undefined),
	}),
	component: RouteComponent,
});

function RouteComponent() {
	const { gameId } = Route.useParams();
	const { tag, untagged, npc } = Route.useSearch();
	const initialFilter: TagFilter = untagged
		? { kind: "untagged" }
		: tag === undefined
			? null
			: { kind: "tag", name: tag };
	const { data: game } = useSuspenseQuery(gameDetailsQueryOptions(gameId));
	useGameBarGame(gameId);
	const token = useAuthStore((state) => state.token);
	const { data: me, isPending: mePending } = useQuery({
		...meQueryOptions,
		enabled: !!token,
	});
	const hbMargined = useHbMargined<HTMLHeadingElement>();

	const viewer = me ? game.players.find((player) => player.id === me.id) : undefined;
	const isApproved = viewer?.state === "accepted";
	const isPrimaryGM = me?.id === game.gm.id;
	const accepted = game.players.filter(
		(player) => player.state === "accepted" && player.id !== game.gm.id,
	);

	return (
		<div>
			<h1 className="headerbar" ref={hbMargined.ref}>
				<i className="ra ra-hood" /> NPC Roster
			</h1>
			<div
				className="hb-margined"
				style={{ "--hb-margin": `${hbMargined.margin}px` } as CSSProperties}
			>
				<p>
					<Link to="/games/$gameId" params={{ gameId }}>
						Back to {game.title}
					</Link>
				</p>
				{token && mePending ? null : isApproved ? (
					<NpcRoster
						gameId={gameId}
						initialFilter={initialFilter}
						initialNpcId={npc}
						isPrimaryGM={isPrimaryGM}
						gms={accepted.filter((player) => player.is_gm)}
						players={accepted.filter((player) => !player.is_gm)}
						isReadOnly={!!game.retired}
					/>
				) : (
					<p>Only players in this game can see its NPC Roster.</p>
				)}
			</div>
		</div>
	);
}
