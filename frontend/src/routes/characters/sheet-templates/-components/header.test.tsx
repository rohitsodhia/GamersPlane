import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { Header } from "./Header";

describe("Header", () => {
	it("renders the dark headerbar by default", () => {
		render(<Header text="Abilities" />);
		const h = screen.getByRole("heading", { level: 2 });
		expect(h.className).toBe("headerbar hb-dark");
	});

	it("renders the dark headerbar for headerbar: true, keeping the author class", () => {
		render(<Header text="Abilities" headerbar className="char-sheet--centered" />);
		expect(screen.getByRole("heading", { level: 2 }).className).toBe(
			"headerbar hb-dark char-sheet--centered",
		);
	});

	it("renders a plain h2 for headerbar: false", () => {
		render(
			<Header text="Abilities" headerbar={false} className="char-sheet--centered" />,
		);
		expect(screen.getByRole("heading", { level: 2 }).className).toBe(
			"char-sheet--centered",
		);
	});
});
