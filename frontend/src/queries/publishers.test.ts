import { describe, expect, it } from "vitest";
import { ApiError } from "#/lib/api";
import { publisherErrorMessage } from "./publishers";

describe("publisherErrorMessage", () => {
	it("shows the API's detail for a conflict", () => {
		const error = new ApiError(409, [
			{ code: "conflict", detail: "A publisher with that name already exists" },
		]);

		expect(publisherErrorMessage(error)).toBe(
			"A publisher with that name already exists",
		);
	});

	it("falls back to a generic save message when a 422 has no details", () => {
		expect(publisherErrorMessage(new ApiError(422, []))).toBe(
			"The publisher couldn't be saved. Check the fields and try again.",
		);
	});

	it("maps 403 and 404 to their own messages", () => {
		expect(publisherErrorMessage(new ApiError(403, []))).toMatch(/permission/);
		expect(publisherErrorMessage(new ApiError(404, []))).toMatch(/no longer exists/);
	});

	it("does not leak unknown errors", () => {
		expect(publisherErrorMessage(new Error("boom"))).toBe(
			"Something went wrong. Please try again.",
		);
	});
});
