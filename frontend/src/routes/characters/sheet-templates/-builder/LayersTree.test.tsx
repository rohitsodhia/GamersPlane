import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { SheetSchema } from "../-components/types";
import { TemplateBuilder } from "./TemplateBuilder";
import { useBuilderHistory } from "./use-builder-history";

beforeEach(() => {
	vi.stubGlobal(
		"ResizeObserver",
		class {
			observe() {}
			unobserve() {}
			disconnect() {}
		},
	);
	vi.stubGlobal("matchMedia", () => ({
		matches: false,
		addEventListener() {},
		removeEventListener() {},
	}));
});
afterEach(() => {
	vi.unstubAllGlobals();
	localStorage.clear();
});

const SCHEMA = {
	schema_version: 1,
	elements: [{ type: "section", content: [{ type: "header", text: "One" }] }],
} as SheetSchema;

function Harness({ onChange }: { onChange: (next: SheetSchema) => void }) {
	const history = useBuilderHistory(SCHEMA, onChange);
	return <TemplateBuilder schema={SCHEMA} history={history} />;
}

// The app mounts React on `document`, which puts its capture handlers ahead of
// the drag session's own listener there. Only a file's first render can do that.
it("cancels a keyboard drag with Esc, leaving the selection alone", async () => {
	const user = userEvent.setup();
	const onChange = vi.fn();
	render(
		<html lang="en">
			<body>
				<Harness onChange={onChange} />
			</body>
		</html>,
		{ container: document as unknown as HTMLElement },
	);
	await user.click(screen.getByRole("button", { name: "Layers" }));
	const tree = screen.getByRole("treegrid", { name: "Layers" });
	const row = () => within(tree).getByRole("row", { name: "Section · One" });
	await waitFor(() => expect(row()).toHaveFocus());
	await user.click(row());

	within(row()).getByRole("button", { name: "Drag Section · One" }).focus();
	await user.keyboard("{Enter}");
	await waitFor(() =>
		expect(document.activeElement).toHaveAccessibleName(
			expect.stringMatching(/^(Drop|Insert)/),
		),
	);
	await user.keyboard("{Escape}");

	expect(onChange).not.toHaveBeenCalled();
	expect(row()).toHaveAttribute("aria-selected", "true");
	expect(within(tree).queryByRole("button", { name: /^(Drop|Insert)/ })).toBeNull();
});
