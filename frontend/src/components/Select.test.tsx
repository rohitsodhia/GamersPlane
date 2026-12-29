import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { Select } from "./Select";

describe("Select", () => {
	it.each([
		["a label pointing at it", undefined, undefined],
		["ariaLabel", "Stance", undefined],
		["ariaLabelledBy", undefined, "stance-label"],
	])(
		"reads as its label and value, named by %s",
		async (_how, ariaLabel, ariaLabelledBy) => {
			render(
				<>
					{!ariaLabel && (
						<label id="stance-label" htmlFor={ariaLabelledBy ? undefined : "stance"}>
							Stance
						</label>
					)}
					<Select
						id="stance"
						name="stance"
						items={["Low", "High"]}
						getId={(item) => item}
						getLabel={(item) => item}
						selectedId="Low"
						onChange={() => {}}
						ariaLabel={ariaLabel}
						ariaLabelledBy={ariaLabelledBy}
					/>
				</>,
			);

			await userEvent.click(screen.getByRole("button", { name: "Stance Low" }));

			expect(screen.getByRole("listbox", { name: "Stance" })).toBeInTheDocument();
		},
	);
});
