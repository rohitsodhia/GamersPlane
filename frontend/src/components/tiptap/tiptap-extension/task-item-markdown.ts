import { TaskItem } from "@tiptap/extension-list";
import { InputRule } from "@tiptap/react";

// TaskItem's own rule only fires on `[ ] ` at the start of a paragraph. Typing
// markdown's `- [ ] ` first turns the line into a bullet item, so the brackets are
// never at a paragraph's start; this rule converts that bullet item to a task.
export const TaskItemMarkdown = TaskItem.extend({
	addInputRules() {
		return [
			...(this.parent?.() ?? []),
			new InputRule({
				find: /^\[([ xX])?\]\s$/,
				handler: ({ state, range, match, chain }) => {
					const { $from } = state.selection;
					const inBulletItem =
						$from.depth >= 2 &&
						$from.node(-1).type.name === "listItem" &&
						$from.node(-2).type.name === "bulletList";
					if (!inBulletItem) return null;

					const checked = match[1]?.toLowerCase() === "x";
					chain()
						.deleteRange(range)
						.toggleList("taskList", "taskItem")
						.updateAttributes("taskItem", { checked })
						.run();
					return undefined;
				},
			}),
		];
	},
});
