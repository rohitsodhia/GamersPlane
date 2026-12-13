import { render, screen } from "@testing-library/react";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { AuthoringGuide, parseGuide } from "./AuthoringGuide";
import guideSource from "./SHEET_AUTHORING.md?raw";

// Rendering and syntax-highlighting the complete guide is slower under suite load.
const FULL_GUIDE_TIMEOUT = 15_000;

beforeAll(() => {
	vi.stubGlobal(
		"ResizeObserver",
		class {
			observe() {}
			disconnect() {}
		},
	);
});

describe("AuthoringGuide", () => {
	it(
		"renders the document title and every h2",
		() => {
			const { container } = render(<AuthoringGuide source={guideSource} />);
			const { title, toc } = parseGuide(guideSource);

			expect(screen.getByRole("heading", { level: 1 }).textContent).toBe(title);
			expect(container.querySelectorAll("article h2")).toHaveLength(
				toc.filter((entry) => entry.level === 2).length,
			);
		},
		FULL_GUIDE_TIMEOUT,
	);

	it(
		"links every contents entry to the rendered heading with the same text",
		() => {
			const { container } = render(<AuthoringGuide source={guideSource} />);
			const links = [...container.querySelectorAll<HTMLAnchorElement>("nav a")];
			const { toc } = parseGuide(guideSource);

			expect(links).toHaveLength(toc.length);
			const headings = new Map(
				[...container.querySelectorAll<HTMLElement>("article :is(h2, h3)[id]")].map(
					(heading) => [heading.id, heading],
				),
			);
			for (const link of links) {
				const heading = headings.get(link.getAttribute("href")?.slice(1) ?? "");
				expect(heading?.textContent).toBe(link.textContent);
			}
		},
		FULL_GUIDE_TIMEOUT,
	);

	it(
		"resolves every in-document anchor to a rendered id",
		() => {
			const { container } = render(<AuthoringGuide source={guideSource} />);
			const anchors = [
				...container.querySelectorAll<HTMLAnchorElement>("article a[href^='#']"),
			];
			const ids = new Set(
				[...container.querySelectorAll<HTMLElement>("[id]")].map((el) => el.id),
			);

			for (const anchor of anchors) {
				const target = anchor.getAttribute("href")?.slice(1);
				expect(ids.has(target ?? ""), `Missing anchor target: ${target}`).toBe(true);
			}
		},
		FULL_GUIDE_TIMEOUT,
	);

	it("wraps tables for horizontal scrolling and highlights json fences", () => {
		const { container } = render(
			<AuthoringGuide
				source={[
					"# T",
					"| a |",
					"| - |",
					"| b |",
					"",
					"```jsonc",
					'{ "k": 1 }',
					"```",
				].join("\n")}
			/>,
		);

		expect(container.querySelector("article table")?.parentElement?.tagName).toBe(
			"DIV",
		);
		expect(container.querySelector("code .hljs-attr")).not.toBeNull();
	});
});

describe("section references", () => {
	const doc = (...lines: string[]) =>
		render(<AuthoringGuide source={["# T", ...lines].join("\n")} />).container;

	it("links §N.N and §N to h3 and dotted h2 headings, keeping sentence punctuation outside", () => {
		const container = doc(
			"## 7. Formulas",
			"### 8.3 Reusable bundles",
			"",
			"See §8.3. Also **§7**.",
			"",
			"| ref |",
			"| - |",
			"| §8.3 |",
		);
		const hrefs = [...container.querySelectorAll("article p a, article td a")].map(
			(a) => [a.textContent, a.getAttribute("href")],
		);

		expect(hrefs).toEqual([
			["§8.3", "#83-reusable-bundles"],
			["§7", "#7-formulas"],
			["§8.3", "#83-reusable-bundles"],
		]);
	});

	it("leaves references in code and unmatched references as plain text", () => {
		const container = doc(
			"### 1.1 Real",
			"",
			"`§1.1` and §9.9",
			"",
			"```",
			"§1.1",
			"```",
		);

		expect(container.querySelectorAll("article a")).toHaveLength(0);
		expect(container.querySelector("article p")?.textContent).toBe("§1.1 and §9.9");
	});

	it("resolves every reference in the real guide to a heading", () => {
		const { sectionIds } = parseGuide(guideSource);
		const prose = guideSource.replace(/```[\s\S]*?```/g, "").replace(/`[^`\n]*`/g, "");
		const refs = [...prose.matchAll(/§(\d+(?:\.\d+)*)/g)].map((m) => m[1]);

		expect(refs.length).toBeGreaterThan(0);
		expect(refs.filter((ref) => !sectionIds.has(ref))).toEqual([]);
	});
});

describe("parseGuide", () => {
	it("ignores headings inside code fences and disambiguates repeated headings", () => {
		const { toc } = parseGuide(
			["# T", "## A", "```", "## not a heading", "```", "## A"].join("\n"),
		);

		expect(toc.map((entry) => entry.id)).toEqual(["a", "a-1"]);
	});

	it("slugs from heading text without inline markup and keeps h3 entries", () => {
		const { toc } = parseGuide(["# T", "### 2.1 The `foo_bar` key"].join("\n"));

		expect(toc).toEqual([
			{ id: "21-the-foo_bar-key", text: "2.1 The foo_bar key", level: 3 },
		]);
	});
});
