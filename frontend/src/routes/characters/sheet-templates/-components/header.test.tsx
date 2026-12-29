import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { Header } from "./Header";

describe("Header", () => {
	it.each([undefined, true])(
		"renders the dark headerbar for headerbar: %s, keeping the author class",
		(headerbar) => {
			render(
				<Header
					text="Abilities"
					headerbar={headerbar}
					className="char-sheet--centered"
				/>,
			);
			expect(screen.getByRole("heading", { level: 2 }).className).toBe(
				"headerbar hb-dark char-sheet--centered",
			);
		},
	);

	it("renders a plain h2 for headerbar: false", () => {
		render(
			<Header text="Abilities" headerbar={false} className="char-sheet--centered" />,
		);
		expect(screen.getByRole("heading", { level: 2 }).className).toBe(
			"char-sheet--centered",
		);
	});
});
