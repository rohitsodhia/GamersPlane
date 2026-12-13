import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it } from "vitest";
import { SheetRenderer } from "./SheetRenderer";
import { SheetValuesProvider } from "./sheet-values";

it("names a grouped sheet select and its list from its visible HTML label", async () => {
	render(
		<SheetValuesProvider mode="edit">
			<SheetRenderer
				schema={{
					schema_version: 1,
					elements: [
						{
							type: "group",
							id: "mood-group",
							content: [
								{ type: "label", id: "mood-label", text: "Mood" },
								{ type: "select", id: "mood", name: "mood", values: ["calm", "angry"] },
							],
						},
					],
				}}
			/>
		</SheetValuesProvider>,
	);

	const trigger = screen.getByRole("button", { name: /mood/i });
	expect(screen.getByText("Mood")).toHaveAttribute("for", trigger.id);
	await userEvent.click(trigger);
	expect(screen.getByRole("listbox", { name: /mood/i })).toBeInTheDocument();
	await userEvent.click(screen.getByRole("option", { name: "angry" }));
	expect(trigger).toHaveTextContent("angry");
});
