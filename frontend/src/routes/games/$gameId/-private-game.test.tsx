import { render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";
import type { GameDetails } from "#/queries/game";
import PrivateGamePage from "./-private-game";

vi.mock("@tanstack/react-router", () => ({
	Link: ({ children, to }: { children: ReactNode; to: string }) => (
		<a href={to}>{children}</a>
	),
}));
vi.mock("#/components/ReportLink", () => ({ ReportLink: () => null }));
vi.mock("#/lib/use-hb-margined", () => ({
	useHbMargined: () => ({ ref: null, margin: 0 }),
}));

const game = {
	id: 5,
	title: "Lost Mines",
	system: "dnd5",
	gm: { id: 2, username: "alice" },
	created: "2026-01-01T00:00:00Z",
} as GameDetails;

const renderPage = (loggedIn: boolean) =>
	render(<PrivateGamePage game={game} systems={[]} loggedIn={loggedIn} />);

describe("PrivateGamePage", () => {
	it("offers a logged-in viewer a message to the GM", () => {
		renderPage(true);

		expect(screen.getByRole("link", { name: "Message the GM" })).toBeDefined();
		expect(screen.queryByRole("link", { name: "Login" })).toBeNull();
	});

	it("offers a guest the login link instead", () => {
		renderPage(false);

		expect(screen.getByRole("link", { name: "Login" })).toBeDefined();
		expect(screen.queryByRole("link", { name: "Message the GM" })).toBeNull();
	});
});
