import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it } from "vitest";
import TorRollControls from "./TorRollControls";
import { TOR_DEFAULTS } from "./tor-roll";

function Controls() {
	const [value, setValue] = useState(TOR_DEFAULTS);
	return (
		<TorRollControls
			value={value}
			onChange={(patch) => setValue((previous) => ({ ...previous, ...patch }))}
			errors={{}}
		/>
	);
}

describe("TorRollControls", () => {
	it("unchecks and disables Miserable while Adversary is checked", async () => {
		const user = userEvent.setup();
		render(<Controls />);
		const adversary = screen.getByRole("checkbox", { name: "Adversary" });
		const miserable = screen.getByRole("checkbox", { name: "Miserable" });

		await user.click(miserable);
		expect(miserable).toBeChecked();
		await user.click(adversary);
		expect(miserable).not.toBeChecked();
		expect(miserable).toBeDisabled();

		await user.click(adversary);
		expect(miserable).toBeEnabled();
		expect(miserable).not.toBeChecked();
	});
});
