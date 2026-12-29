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
		if (import.meta.env.DEV) {
			console.warn(
				`[sheet] ${this.props.context}: couldn't show this block: ${String(error)}`,
			);
		}
	}

	render() {
		if (!this.state.failed) return this.props.children;
		return (
			<div
				className={styles["block-error"]}
				data-sheet-node={this.props["data-sheet-node"]}
			>
				This block can't be shown.
			</div>
		);
	}
}
