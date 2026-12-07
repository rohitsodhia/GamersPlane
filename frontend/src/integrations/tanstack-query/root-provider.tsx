import { QueryClient } from "@tanstack/react-query";
import { useAuthStore } from "#/stores/auth";
import { useModeratorModeStore } from "#/stores/moderator-mode";

export function getContext() {
	const queryClient = new QueryClient();

	// Reset rather than invalidate on login/logout: loaders read through
	// `ensureQueryData`, which hands back stale data as-is, so the previous user's
	// responses must be dropped. Refresh-only token changes don't trigger it.
	useAuthStore.subscribe((state, prevState) => {
		if (!!state.token !== !!prevState.token) {
			// However the session ended, the next account starts in player mode.
			if (!state.token) useModeratorModeStore.getState().setModeratorMode(false);
			queryClient.resetQueries();
		}
	});

	return {
		queryClient,
	};
}
export default function TanstackQueryProvider() {}
