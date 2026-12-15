import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it } from "vitest";
import { Tabs } from "./Tabs";

const TABS = [
	{ id: "a", label: "Alpha", content: <p>alpha body</p> },
	{ id: "b", label: "Beta", content: <p>beta body</p> },
];

function Harness() {
	const [id, setId] = useState("a");
	return <Tabs ariaLabel="Letters" tabs={TABS} selectedId={id} onChange={setId} />;
}

describe("Tabs", () => {
	it("shows only the selected panel and moves the selection with the arrow keys", async () => {
		const user = userEvent.setup();
		render(<Harness />);

		expect(screen.getByRole("tablist", { name: "Letters" })).toBeInTheDocument();
		expect(screen.getByRole("tabpanel")).toHaveTextContent("alpha body");
		expect(screen.queryByText("beta body")).not.toBeInTheDocument();

		await user.tab();
		await user.keyboard("{ArrowRight}");

		expect(screen.getByRole("tab", { name: "Beta" })).toHaveAttribute(
			"aria-selected",
			"true",
		);
		expect(screen.getByRole("tabpanel")).toHaveTextContent("beta body");
	});
});
