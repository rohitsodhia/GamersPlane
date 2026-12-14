import clsx from "clsx";
import type { CSSProperties } from "react";
import { Computed } from "./Computed";
import type { DesignNodeProps } from "./design-node";
import type { Expr } from "./formula";
import { Rollable, type RollableChildProps } from "./Rollable";
import { StaticText } from "./StaticText";
import { sizeClass } from "./style-allowlist";
import type { ComputedFormat, RollSpec, SheetSize } from "./types";

interface TextProps extends DesignNodeProps {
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
	"data-sheet-node": sheetNode,
}: TextProps) {
	const className =
		formula != null
			? clsx(sizeClass(size, `text "${name ?? ""}"`), authorClassName) || undefined
			: authorClassName;
	const render = (dom: RollableChildProps) => {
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
					data-sheet-node={dom["data-sheet-node"]}
				/>
			);
		}
		return (
			<StaticText
				text={text ?? ""}
				className={dom.className}
				style={dom.style}
				data-sheet-node={dom["data-sheet-node"]}
			/>
		);
	};

	if (roll == null) return render({ className, style, "data-sheet-node": sheetNode });
	return (
		<Rollable
			roll={roll}
			fallbackReason={text ?? ""}
			className={className}
			style={style}
			data-sheet-node={sheetNode}
		>
			{render}
		</Rollable>
	);
}
