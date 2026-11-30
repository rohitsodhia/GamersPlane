import { cva, type VariantProps } from "class-variance-authority";
import type * as React from "react";
import { Button } from "#/components/tiptap/tiptap-ui-primitive/button";

import { Input } from "#/components/tiptap/tiptap-ui-primitive/input";
import { Textarea } from "#/components/tiptap/tiptap-ui-primitive/textarea";
import { cn } from "#/lib/tiptap-utils";

import "./input-group.scss";

function InputGroup({ className, ...props }: React.ComponentProps<"div">) {
	return (
		// biome-ignore lint/a11y/useSemanticElements: a <fieldset> would bring its own border and legend styling
		<div
			data-slot="tiptap-input-group"
			role="group"
			className={cn("tiptap-input-group", className)}
			{...props}
		/>
	);
}

const inputGroupAddonVariants = cva("tiptap-input-group-addon", {
	variants: {
		align: {
			"inline-start": "tiptap-input-group-addon--inline-start",
			"inline-end": "tiptap-input-group-addon--inline-end",
			"block-start": "tiptap-input-group-addon--block-start",
			"block-end": "tiptap-input-group-addon--block-end",
		},
	},
	defaultVariants: {
		align: "inline-start",
	},
});

function InputGroupAddon({
	className,
	align = "inline-start",
	...props
}: React.ComponentProps<"div"> & VariantProps<typeof inputGroupAddonVariants>) {
	return (
		// biome-ignore lint/a11y/useSemanticElements: a <fieldset> would bring its own border and legend styling
		// biome-ignore lint/a11y/useKeyWithClickEvents: the click only moves focus to the input, a mouse convenience; the input is already reachable by keyboard
		<div
			role="group"
			data-slot="tiptap-input-group-addon"
			data-align={align}
			className={cn(inputGroupAddonVariants({ align }), className)}
			onClick={(e) => {
				if ((e.target as HTMLElement).closest("button")) return;
				e.currentTarget.parentElement?.querySelector("input")?.focus();
			}}
			{...props}
		/>
	);
}

const inputGroupButtonVariants = cva("tiptap-input-group-button", {
	variants: {
		size: {
			xs: "tiptap-input-group-button--xs",
			sm: "tiptap-input-group-button--sm",
			"icon-xs": "tiptap-input-group-button--icon-xs",
			"icon-sm": "tiptap-input-group-button--icon-sm",
		},
	},
	defaultVariants: {
		size: "xs",
	},
});

function InputGroupButton({
	className,
	type = "button",
	variant = "ghost",
	size = "xs",
	...props
}: Omit<React.ComponentProps<typeof Button>, "size" | "type"> &
	VariantProps<typeof inputGroupButtonVariants> & {
		type?: "button" | "submit" | "reset";
	}) {
	return (
		<Button
			type={type}
			data-size={size}
			variant={variant}
			className={cn(inputGroupButtonVariants({ size }), className)}
			{...props}
		/>
	);
}

function InputGroupText({ className, ...props }: React.ComponentProps<"span">) {
	return <span className={cn("tiptap-input-group-text", className)} {...props} />;
}

function InputGroupInput({ className, ...props }: React.ComponentProps<"input">) {
	return (
		<Input
			data-slot="tiptap-input-group-control"
			className={cn("tiptap-input-group-control", className)}
			{...props}
		/>
	);
}

function InputGroupTextarea({ className, ...props }: React.ComponentProps<"textarea">) {
	return (
		<Textarea
			data-slot="tiptap-input-group-control"
			className={cn(
				"tiptap-input-group-control tiptap-input-group-control--textarea",
				className,
			)}
			{...props}
		/>
	);
}

export {
	InputGroup,
	InputGroupAddon,
	InputGroupButton,
	InputGroupText,
	InputGroupInput,
	InputGroupTextarea,
};
