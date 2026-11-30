import { TaskItem } from "@tiptap/extension-list";
import { mergeAttributes } from "@tiptap/react";

// A posted task list shows state but can't be toggled; the stock markup's live
// checkbox would flip on click (the post's stored state wouldn't change).
export const TaskItemReadOnly = TaskItem.extend({
	renderHTML({ node, HTMLAttributes }) {
		return [
			"li",
			mergeAttributes(this.options.HTMLAttributes, HTMLAttributes, {
				"data-type": this.name,
			}),
			[
				"label",
				[
					"input",
					{
						type: "checkbox",
						checked: node.attrs["checked"] ? "checked" : null,
						disabled: "disabled",
					},
				],
				["span"],
			],
			["div", 0],
		];
	},
});
