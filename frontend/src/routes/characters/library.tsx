import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { type CSSProperties, useState } from "react";
import { z } from "zod";
import {
	ListFilters,
	listFiltersSearchSchema,
	typeFilterSearchSchema,
} from "#/components/ListFilters";
import LoadingSpinner from "#/components/LoadingSpinner";
import Paginate from "#/components/Paginate";
import { requireAuth } from "#/lib/auth-route";
import { errorText } from "#/lib/error-text";
import { pageHead } from "#/lib/page-title";
import { useHbMargined } from "#/lib/use-hb-margined";
import {
	type GetLibraryResponse,
	libraryQueryOptions,
	toggleCharacterFavorite,
} from "#/queries/character";
import { systemsQueryOptions } from "#/queries/systems";
import styles from "./library.module.css";

export const Route = createFileRoute("/characters/library")({
	head: () =>
		pageHead(
			"Character Library",
			"Browse characters players have shared on Gamers' Plane.",
		),
	beforeLoad: requireAuth,
	validateSearch: listFiltersSearchSchema.extend(typeFilterSearchSchema.shape).extend({
		page: z.number().optional(),
	}),
	// Only the systems list is loaded here (no loaderDeps on the filters) so
	// filter/page changes don't re-run the loader and flash the pending
	// component; LibraryResults' useQuery fetches them client-side instead.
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
				Character Library
			</h1>
			<div
				className="hb-margined"
				style={{ "--hb-margin": `${hbMargined.margin}px` } as CSSProperties}
			>
				<ListFilters filters={["search", "systems", "type"]} idPrefix="characters" />
				<LibraryResults />
			</div>
		</div>
	);
}

function LibraryResults() {
	const { page: urlPage, search, systems, type } = Route.useSearch();
	const page = urlPage ?? 1;

	const { data, isFetching, isError } = useQuery(
		libraryQueryOptions({ search, type, systems, page }),
	);
	const characters = data?.characters ?? [];

	// Write the server's answer into the cached lists in place rather than
	// invalidating: a refetch sets isFetching, which would swap the list for
	// the spinner.
	const queryClient = useQueryClient();
	const [actionError, setActionError] = useState<string | null>(null);
	const toggleFavoriteMutation = useMutation({
		mutationFn: toggleCharacterFavorite,
		onMutate: () => setActionError(null),
		onError: (error) => setActionError(errorText(error)),
		onSuccess: ({ favorited }, characterId) => {
			queryClient.setQueriesData<GetLibraryResponse>(
				{ queryKey: ["characters", "library"] },
				(old) =>
					old && {
						...old,
						characters: old.characters.map((character) =>
							character.id === characterId ? { ...character, favorited } : character,
						),
					},
			);
		},
	});

	return (
		<div className={styles["library-results"]}>
			{actionError !== null && (
				<div className="banner error-banner sticky-banner" role="alert">
					{actionError}
				</div>
			)}
			{isFetching ? (
				<LoadingSpinner />
			) : isError ? (
				<div className="banner error-banner">
					Could not load the library. Please try again.
				</div>
			) : characters.length > 0 ? (
				<ul className={styles["library-list"]}>
					{characters.map((character) => (
						<li key={character.id}>
							<div className={styles.label}>
								<Link
									to="/characters/$characterId"
									params={{ characterId: character.id }}
								>
									{character.label}
								</Link>
							</div>
							<div className={styles["system-name"]}>{character.system.name}</div>
							<div className={styles.owner}>
								<Link
									to="/user/$userId"
									params={{ userId: character.user.id }}
									className="username"
								>
									{character.user.username}
								</Link>
							</div>
							<div className={styles.favorite}>
								<button
									type="button"
									disabled={
										toggleFavoriteMutation.isPending &&
										toggleFavoriteMutation.variables === character.id
									}
									onClick={() => toggleFavoriteMutation.mutate(character.id)}
								>
									{character.favorited ? (
										<img src="/images/icons/bookmark_on.png" alt="Favorited" />
									) : (
										<img src="/images/icons/bookmark_off.png" alt="Favorite" />
									)}
								</button>
							</div>
						</li>
					))}
				</ul>
			) : (
				<div className="empty-notice">No characters match your filters.</div>
			)}

			<div className={styles["library-pagination"]}>
				<Paginate numItems={data?.total ?? 0} current={page} onPageChange={() => {}} />
			</div>
		</div>
	);
}
