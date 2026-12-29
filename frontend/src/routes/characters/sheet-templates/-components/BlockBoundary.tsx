import { Component, type ReactNode } from "react";
import styles from "./char-sheet.module.css";
import type { DesignNodeProps } from "./design-node";

interface BlockBoundaryProps extends DesignNodeProps {
	/** A new `node` or `bundles` gives a failed block another try. */
	node: unknown;
	bundles: unknown;
	/** Path string, for DEV warnings only. */
	context: string;
	children: ReactNode;
}

interface BlockBoundaryState {
	failed: boolean;
	node: unknown;
	bundles: unknown;
}

export function warnBlockFailed(context: string, error: unknown) {
	if (import.meta.env.DEV) {
		console.warn(`[sheet] ${context}: couldn't show this block: ${String(error)}`);
	}
}

/** Stands in for a block that couldn't be rendered. */
export function BlockError({ "data-sheet-node": sheetNode }: DesignNodeProps) {
	return (
		<div className={styles["block-error"]} data-sheet-node={sheetNode}>
			This block can't be shown.
		</div>
	);
}

/** Keeps a block that throws from taking the rest of the sheet with it. */
export class BlockBoundary extends Component<BlockBoundaryProps, BlockBoundaryState> {
	state: BlockBoundaryState = {
		failed: false,
		node: this.props.node,
		bundles: this.props.bundles,
	};

	static getDerivedStateFromError(): Partial<BlockBoundaryState> {
		return { failed: true };
	}

	static getDerivedStateFromProps(
		props: BlockBoundaryProps,
		state: BlockBoundaryState,
	): BlockBoundaryState | null {
		if (props.node === state.node && props.bundles === state.bundles) return null;
		return { failed: false, node: props.node, bundles: props.bundles };
	}

	componentDidCatch(error: unknown) {
		warnBlockFailed(this.props.context, error);
	}

	render() {
		if (!this.state.failed) return this.props.children;
		return <BlockError data-sheet-node={this.props["data-sheet-node"]} />;
	}
}
