import { notFound, redirect } from "@tanstack/react-router";
import { ApiError } from "#/lib/api";

/**
 * Rethrows an API 404 as `notFound()` so the route renders the 404 page; other
 * errors pass through. Composes with `redirectToLoginOnAuthFailure` in either
 * order.
 */
export function notFoundOnMissing<T>(promise: Promise<T>): Promise<T> {
	return promise.catch((error) => {
		if (error instanceof ApiError && error.status === 404) {
			throw notFound();
		}
		throw error;
	});
}

/**
 * Rethrows an API 403 as a redirect to the 403 page. Wrap it around
 * `redirectToLoginOnAuthFailure` so a missing login still goes to login first.
 */
export function forbiddenOnDenied<T>(promise: Promise<T>): Promise<T> {
	return promise.catch((error) => {
		if (error instanceof ApiError && error.status === 403) {
			throw redirect({ to: "/403", replace: true });
		}
		throw error;
	});
}

export function requirePositiveId(id: number) {
	if (!Number.isInteger(id) || id < 1) throw notFound();
}
