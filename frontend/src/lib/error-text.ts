import { ApiError } from "#/lib/api";

export const errorText = (error: unknown) =>
	error instanceof ApiError
		? error.errors.map((e) => e.detail).join(" ")
		: "Something went wrong. Please try again.";
