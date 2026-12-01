import { describe, expect, it } from "vitest";
import { ApiError } from "#/lib/api";
import { systemErrorMessage } from "./systems";

describe("systemErrorMessage", () => {
	it("uses the API's own details for a conflict", () => {
		const error = new ApiError(409, [
			{ code: "conflict", detail: "A system with that ID already exists" },
		]);
		expect(systemErrorMessage(error)).toBe("A system with that ID already exists");
	});

	it("falls back to a generic message when a 422 has no details", () => {
		expect(systemErrorMessage(new ApiError(422, []))).toMatch(/couldn't be saved/);
	});

	it("explains a missing system on 404 without details", () => {
		expect(systemErrorMessage(new ApiError(404, []))).toMatch(/no longer exists/);
	});

	it("is generic for non-API errors", () => {
		expect(systemErrorMessage(new Error("boom"))).toBe(
			"Something went wrong. Please try again.",
		);
	});
});
