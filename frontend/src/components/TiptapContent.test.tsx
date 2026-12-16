import { render, screen } from "@testing-library/react";
import type { JSONContent } from "@tiptap/core";
import { describe, expect, it, vi } from "vitest";
import { TiptapContent } from "#/components/TiptapContent";

vi.mock("@tanstack/react-router", () => ({ useNavigate: () => vi.fn() }));

const SRC = "https://example.com/map.png";
const map = (attrs: Record<string, unknown>): JSONContent => ({
	type: "zoommap",
	attrs,
});
const doc = (...content: JSONContent[]): JSONContent => ({ type: "doc", content });

describe("TiptapContent slots", () => {
	it("mounts a viewer into every zoommap block and hides its fallback", () => {
		const { container } = render(
			<TiptapContent
				content={doc(
					map({ src: SRC, pins: [{ x: 1, y: 2, label: "A", color: "red" }] }),
					{ type: "paragraph", content: [{ type: "text", text: "between" }] },
					map({ src: "https://example.com/other.png", zoom: 1, pins: [] }),
				)}
			/>,
		);
		const slots = container.querySelectorAll('[data-type="zoommap"]');
		expect(slots).toHaveLength(2);
		for (const slot of slots) {
			expect(slot).toHaveAttribute("data-hydrated");
			expect(slot.querySelector("output")).not.toBeNull();
		}
	});

	it("mounts no viewer for a map whose stored src is not http(s)", () => {
		const { container } = render(
			<TiptapContent content={doc(map({ src: "javascript:alert(1)", pins: [] }))} />,
		);
		expect(container.querySelector("output")).toBeNull();
		expect(container.querySelector("[data-hydrated]")).toBeNull();
		expect(container.querySelector("a")).toBeNull();
	});

	it("still fills the poll slot while maps are on the page", () => {
		render(
			<TiptapContent
				content={doc(map({ src: SRC, pins: [] }), { type: "poll" })}
				poll={<p>the poll</p>}
			/>,
		);
		expect(screen.getByText("the poll").closest('[data-type="poll"]')).not.toBeNull();
	});
});
