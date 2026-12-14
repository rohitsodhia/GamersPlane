import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import type { SheetSchema } from "../-components/types";
import { Inspector } from "./Inspector";
import type { NodePath } from "./paths";

const layout = (...elements: unknown[]) =>
	({ schema_version: 1, elements }) as SheetSchema;

function setup(schema: SheetSchema, selection: NodePath | null) {
	const onSetKey = vi.fn();
	const onOpenCode = vi.fn();
	render(
		<Inspector
			schema={schema}
			selection={selection}
			onSetKey={onSetKey}
			onOpenCode={onOpenCode}
		/>,
	);
	return { onSetKey, onOpenCode, user: userEvent.setup() };
}

const HEADER = layout({ type: "header", text: "Stats" });
const FIRST: NodePath = ["elements", 0];

describe("text fields", () => {
	it("commit on blur, and on Enter, under a descriptive name", async () => {
		const { onSetKey, user } = setup(HEADER, FIRST);
		const field = screen.getByLabelText("Text");
		expect(field).toHaveAttribute("name", "builder_header_text");

		await user.clear(field);
		await user.type(field, "Skills");
		expect(onSetKey).not.toHaveBeenCalled();
		await user.tab();
		expect(onSetKey).toHaveBeenLastCalledWith("text", "Skills");

		await user.clear(field);
		await user.type(field, "Gear{Enter}");
		expect(onSetKey).toHaveBeenLastCalledWith("text", "Gear");
	});

	it("rejects an empty required field with a visible error", async () => {
		const { onSetKey, user } = setup(HEADER, FIRST);

		await user.clear(screen.getByLabelText("Text"));
		await user.tab();

		expect(screen.getByRole("alert")).toHaveTextContent("Text is required.");
		expect(onSetKey).not.toHaveBeenCalled();
	});

	it("drops an optional key when emptied", async () => {
		const { onSetKey, user } = setup(
			layout({ type: "header", text: "Stats", class: "big" }),
			FIRST,
		);

		await user.clear(screen.getByLabelText("CSS classes"));
		await user.tab();

		expect(onSetKey).toHaveBeenCalledWith("class", undefined);
	});

	it("commits numbers as numbers", async () => {
		const { onSetKey, user } = setup(layout({ type: "column", content: [] }), FIRST);

		await user.type(screen.getByLabelText("Grow"), "2");
		await user.tab();

		expect(onSetKey).toHaveBeenCalledWith("grow", 2);
	});
});

describe("name", () => {
	const named = layout({
		type: "section",
		content: [
			{ type: "input", name: "str" },
			{ type: "input", name: "dex" },
		],
	});
	const DEX: NodePath = ["elements", 0, "content", 1];

	it("is refused when another field in scope has it, and warns that references aren't rewritten", async () => {
		const { onSetKey, user } = setup(named, DEX);
		expect(
			screen.getByText(/references to the old name aren't updated yet/i),
		).toBeInTheDocument();

		const field = screen.getByLabelText("Name");
		await user.clear(field);
		await user.type(field, "str");
		await user.tab();

		expect(screen.getByRole("alert")).toHaveTextContent('"str" is already used');
		expect(onSetKey).not.toHaveBeenCalled();
	});

	it("is accepted when free, including keeping its own name", async () => {
		const { onSetKey, user } = setup(named, DEX);
		const field = screen.getByLabelText("Name");

		await user.click(field);
		await user.tab();
		expect(screen.queryByRole("alert")).not.toBeInTheDocument();

		await user.clear(field);
		await user.type(field, "con");
		await user.tab();
		expect(onSetKey).toHaveBeenLastCalledWith("name", "con");
	});
});

describe("other field kinds", () => {
	it("commits an enum choice immediately", async () => {
		const { onSetKey, user } = setup(layout({ type: "row", content: [] }), FIRST);

		await user.click(screen.getByRole("button", { name: /Direction/ }));
		await user.click(await screen.findByRole("option", { name: "vertical" }));

		expect(onSetKey).toHaveBeenCalledWith("orient_children", "vertical");
	});

	it("commits a boolean immediately, as the default's opposite", async () => {
		const { onSetKey, user } = setup(HEADER, FIRST);

		await user.click(screen.getByLabelText("Header bar"));

		expect(onSetKey).toHaveBeenCalledWith("headerbar", false);
	});

	it("edits a list one option per line, dropping blank lines", async () => {
		const { onSetKey, user } = setup(
			layout({ type: "select", name: "class", values: ["Fighter", "Mage"] }),
			FIRST,
		);
		const field = screen.getByLabelText("Options (one per line)");
		expect(field).toHaveValue("Fighter\nMage");

		await user.clear(field);
		await user.type(field, "Rogue{Enter}{Enter}Cleric");
		await user.tab();

		expect(onSetKey).toHaveBeenCalledWith("values", ["Rogue", "Cleric"]);
	});
});

describe("Code-tab-only keys", () => {
	it("are listed with a way to open the Code tab", async () => {
		const { onOpenCode, user } = setup(
			layout({ type: "text", name: "mod", formula: { op: "add", args: [1, 2] } }),
			FIRST,
		);

		expect(screen.getByText(/Set in the Code tab: formula/)).toBeInTheDocument();
		await user.click(screen.getByRole("button", { name: "Edit in the Code tab" }));

		expect(onOpenCode).toHaveBeenCalled();
	});
});

describe("with nothing selected", () => {
	it("prompts for a selection and still links the guide", () => {
		setup(HEADER, null);

		expect(screen.getByText(/select a block/i)).toBeInTheDocument();
		expect(screen.getByRole("link", { name: "Sheet Authoring Guide" })).toHaveAttribute(
			"target",
			"_blank",
		);
	});
});
