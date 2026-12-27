import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { ModeToggle } from "./ModeToggle";
import { TEMPLATE_MODES } from "./modes";

describe("ModeToggle", () => {
	it("labels the modes and describes the current one from the shared constants", async () => {
		const user = userEvent.setup();
		const onChange = vi.fn();
		const { rerender } = render(<ModeToggle mode="build" onChange={onChange} />);

		expect(
			screen.getByRole("button", { name: TEMPLATE_MODES.build.label }),
		).toHaveAttribute("aria-pressed", "true");
		expect(screen.getByText(TEMPLATE_MODES.build.description)).toBeInTheDocument();

		await user.click(screen.getByRole("button", { name: TEMPLATE_MODES.try.label }));
		expect(onChange).toHaveBeenCalledWith("try");

		rerender(<ModeToggle mode="try" onChange={onChange} />);
		expect(screen.getByText(TEMPLATE_MODES.try.description)).toBeInTheDocument();
	});
});
