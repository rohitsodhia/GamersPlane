import type { QueryClient } from "@tanstack/react-query";
import { redirect } from "@tanstack/react-router";
import { ApiError } from "#/lib/api";
import { isTokenValid } from "#/lib/jwt";
import { hasPermission, meQueryOptions } from "#/queries/me";
import { useAuthStore } from "#/stores/auth";

export function requireAuth({ location }: { location: { href: string } }) {
	const { token, setToken } = useAuthStore.getState();
	if (!token || !isTokenValid(token)) {
		if (token) setToken(null);
		throw redirect({
			to: "/login",
			search: { redirect: location.href },
		});
	}
	return { token };
}

/**
 * Loader guard for ACP sub-routes: redirects home unless the current user holds
 * one of `verbs` as a global permission (`admin` satisfies any check). Assumes
 * the parent `/acp` route has already gated on ACP access itself.
 */
export function requireAcpPermission(...verbs: string[]) {
	return async ({ context }: { context: { queryClient: QueryClient } }) => {
		const me = await context.queryClient
			.ensureQueryData(meQueryOptions)
			.catch(() => null);
		if (!hasPermission(me, ...verbs)) {
			throw redirect({ to: "/" });
		}
	};
}

/** Redirects home unless the user moderates at least one forum. */
export async function requireForumModerator({
	context,
}: {
	context: { queryClient: QueryClient };
}) {
	const me = await context.queryClient
		.ensureQueryData(meQueryOptions)
		.catch(() => null);
	if (!me?.forumModerate) {
		throw redirect({ to: "/" });
	}
}

/**
 * Redirects home unless the user can administer roles (admins, role owners,
 * scoped `role_admin` holders).
 */
export async function requireRoleAdmin({
	context,
}: {
	context: { queryClient: QueryClient };
}) {
	const me = await context.queryClient
		.ensureQueryData(meQueryOptions)
		.catch(() => null);
	if (!me?.roleAdmin) {
		throw redirect({ to: "/" });
	}
}

/**
 * For data that is sometimes public and sometimes owner-only: a 403 without a
 * valid token redirects to login and back; a 403 with a valid token is a real
 * permission failure and surfaces as an error.
 */
export function redirectToLoginOnAuthFailure<T>(
	promise: Promise<T>,
	location: { href: string },
): Promise<T> {
	return promise.catch((error) => {
		const { token, setToken } = useAuthStore.getState();
		if (error instanceof ApiError && error.status === 403 && !isTokenValid(token)) {
			setToken(null);
			throw redirect({
				to: "/login",
				search: { redirect: location.href },
			});
		}
		throw error;
	});
}
