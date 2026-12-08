import clsx from "clsx";
import type { CSSProperties } from "react";
import { Computed } from "./Computed";
import type { Expr } from "./formula";
import { Rollable } from "./Rollable";
import { StaticText } from "./StaticText";
import { sizeClass } from "./style-allowlist";
import type { ComputedFormat, RollSpec, SheetSize } from "./types";

interface TextProps {
	text?: string;
	formula?: Expr;
	name?: string;
	format?: ComputedFormat;
	roll?: RollSpec;
	size?: SheetSize;
	className?: string;
	style?: CSSProperties;
}

/**
 * Dispatches on `formula`: computed (`Computed`, result written back under
 * `name`) or literal (`StaticText`, no store contact). Kept as separate
 * components so the computed path stays isolated.
 */
export function Text({
	text,
	formula,
	name,
	format,
	roll,
	size,
	className: authorClassName,
	style,
}: TextProps) {
	const className =
		formula != null
			? clsx(sizeClass(size, `text "${name ?? ""}"`), authorClassName) || undefined
			: authorClassName;
	const render = (dom: { className?: string; style?: CSSProperties }) => {
		if (formula != null) {
			if (import.meta.env.DEV && !name) {
				console.warn(
					'[sheet] text: "formula" is set without "name"; the computed result is not written back',
				);
			}
			return (
				<Computed
					name={name ?? ""}
					formula={formula}
					format={format}
					className={dom.className}
					style={dom.style}
				/>
			);
		}
		return <StaticText text={text ?? ""} className={dom.className} style={dom.style} />;
	};

	if (roll == null) return render({ className, style });
	return (
		<Rollable
			roll={roll}
			fallbackReason={text ?? ""}
			className={className}
			style={style}
		>
			{render}
		</Rollable>
	);
}
