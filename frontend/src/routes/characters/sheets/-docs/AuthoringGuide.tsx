import GithubSlugger from "github-slugger";
import json from "highlight.js/lib/languages/json";
import type { CSSProperties } from "react";
import ReactMarkdown from "react-markdown";
import rehypeHighlight from "rehype-highlight";
import rehypeSlug from "rehype-slug";
import remarkGfm from "remark-gfm";
import type { Pluggable } from "unified";
import { useHbMargined } from "#/lib/use-hb-margined";
import styles from "../docs.module.css";

interface TocEntry {
	id: string;
	text: string;
	level: 2 | 3;
}

export function parseGuide(source: string) {
	const slugger = new GithubSlugger();
	const toc: TocEntry[] = [];
	const sectionIds = new Map<string, string>();
	let title = "";
	let inFence = false;
	const bodyLines: string[] = [];

	for (const line of source.split("\n")) {
		if (line.startsWith("```")) inFence = !inFence;
		const heading = inFence ? null : /^(#{1,6})\s+(.*?)\s*#*$/.exec(line);
		if (!heading) {
			bodyLines.push(line);
			continue;
		}
		const level = heading[1].length;
		// Mirrors the text rehype-slug sees: inline markup is gone from it.
		const text = heading[2].replace(/[`*]/g, "");
		if (level === 1 && !title) {
			title = text;
			continue;
		}
		const id = slugger.slug(text);
		if (level === 2 || level === 3) {
			toc.push({ id, text, level });
			const number = /^(\d+(?:\.\d+)*)\.?\s/.exec(text);
			if (number) sectionIds.set(number[1], id);
		}
		bodyLines.push(line);
	}

	return { title, toc, sectionIds, body: bodyLines.join("\n") };
}

interface MdNode {
	type: string;
	value?: string;
	url?: string;
	children?: MdNode[];
}

const SECTION_REF = /§(\d+(?:\.\d+)*)/g;
const UNLINKABLE = new Set(["code", "inlineCode", "link", "linkReference", "html"]);

function linkSectionRefs(node: MdNode, sectionIds: Map<string, string>) {
	if (!node.children) return;
	const next: MdNode[] = [];
	for (const child of node.children) {
		if (child.type !== "text" || child.value === undefined) {
			if (!UNLINKABLE.has(child.type)) linkSectionRefs(child, sectionIds);
			next.push(child);
			continue;
		}
		let last = 0;
		for (const match of child.value.matchAll(SECTION_REF)) {
			const id = sectionIds.get(match[1]);
			if (!id) continue;
			if (match.index > last) {
				next.push({ type: "text", value: child.value.slice(last, match.index) });
			}
			next.push({
				type: "link",
				url: `#${id}`,
				children: [{ type: "text", value: match[0] }],
			});
			last = match.index + match[0].length;
		}
		if (last === 0) next.push(child);
		else if (last < child.value.length) {
			next.push({ type: "text", value: child.value.slice(last) });
		}
	}
	node.children = next;
}

function remarkSectionRefs(sectionIds: Map<string, string>) {
	return (tree: MdNode) => linkSectionRefs(tree, sectionIds);
}

const REHYPE_PLUGINS: Pluggable[] = [
	rehypeSlug,
	[
		rehypeHighlight,
		{ languages: { json }, aliases: { json: ["jsonc"] }, detect: false },
	],
];

export function AuthoringGuide({ source }: { source: string }) {
	const hbMargined = useHbMargined<HTMLHeadingElement>();
	const { title, toc, sectionIds, body } = parseGuide(source);

	return (
		<div>
			<h1 className="headerbar" ref={hbMargined.ref}>
				{title}
			</h1>
			<div
				className={styles["content"]}
				style={{ "--hb-margin": `${hbMargined.margin}px` } as CSSProperties}
			>
				<div className={styles["docs-wrapper"]}>
					<nav className={styles["sidebar"]} aria-label="Contents">
						<ul>
							{toc.map((entry) => (
								<li key={entry.id} className={styles[`toc-h${entry.level}`]}>
									<a href={`#${entry.id}`}>{entry.text}</a>
								</li>
							))}
						</ul>
					</nav>
					<article className={styles["guide"]}>
						<ReactMarkdown
							remarkPlugins={[remarkGfm, [remarkSectionRefs, sectionIds]]}
							rehypePlugins={REHYPE_PLUGINS}
							components={{
								table: ({ node: _node, ...props }) => (
									<div className={styles["table-wrap"]}>
										<table {...props} />
									</div>
								),
							}}
						>
							{body}
						</ReactMarkdown>
					</article>
				</div>
			</div>
		</div>
	);
}
