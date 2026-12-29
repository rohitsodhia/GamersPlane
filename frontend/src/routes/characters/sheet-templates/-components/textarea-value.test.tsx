import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SheetRenderer } from "./SheetRenderer";
import { type LiveSave, type ScopeValues, SheetValuesProvider } from "./sheet-values";
import { plainTextValue, richTextValue } from "./textarea-value";
import type { SheetSchema } from "./types";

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
});

const paragraph = (...content: unknown[]) => ({ type: "paragraph", content });
const text = (value: string) => ({ type: "text", text: value });

const DOC = {
	type: "doc",
	content: [
		paragraph(text("one"), { type: "hardBreak" }, text("two")),
		paragraph(),
		{
			type: "bulletList",
			content: [{ type: "listItem", content: [paragraph(text("three"))] }],
		},
	],
};

describe("a text box holding the other kind's value", () => {
	it("reads a string as one paragraph per line", () => {
		expect(richTextValue("one\n\ntwo")).toEqual({
			type: "doc",
			content: [paragraph(text("one")), paragraph(), paragraph(text("two"))],
		});
	});

	it("reads a document as one line per block", () => {
		expect(plainTextValue(DOC)).toBe("one\ntwo\n\nthree");
	});

	it("reads an object that isn't a document as empty", () => {
		expect(richTextValue({ type: "paragraph" })).toBeUndefined();
		expect(plainTextValue({ type: "paragraph" })).toBeUndefined();
	});

	it("shows a number in a plain box", () => {
		expect(plainTextValue(10)).toBe("10");
	});

	it("shows an old document in a live plain box without saving it", async () => {
		const onLiveSave = vi.fn<LiveSave>().mockResolvedValue();
		render(
			<SheetValuesProvider
				mode="display"
				initialValues={{ notes: DOC } as unknown as ScopeValues}
				onLiveSave={onLiveSave}
				canEditLive
			>
				<SheetRenderer
					schema={{
						schema_version: 1,
						elements: [{ type: "textarea", name: "notes", live: true }],
					}}
				/>
			</SheetValuesProvider>,
		);

		const box = screen.getByRole("textbox");
		expect(box).toHaveValue("one\ntwo\n\nthree");
		await userEvent.click(box);
		await userEvent.tab();

		expect(onLiveSave).not.toHaveBeenCalled();
	});

	it("shows an old string in a rich box", () => {
		const schema = {
			schema_version: 1,
			elements: [{ type: "textarea", name: "notes", richtext: true }],
		} as SheetSchema;
		render(
			<SheetValuesProvider mode="display" initialValues={{ notes: "an old note" }}>
				<SheetRenderer schema={schema} />
			</SheetValuesProvider>,
		);

		expect(screen.getByText("an old note")).toBeInTheDocument();
	});
});
