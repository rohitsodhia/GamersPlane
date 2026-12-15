import type { ReactNode } from "react";
import { Tabs as RACTabs, Tab, TabList, TabPanel } from "react-aria-components";
import styles from "./Tabs.module.css";

export interface TabItem {
	id: string;
	label: string;
	content: ReactNode;
}

/**
 * A controlled tab set. The tab bar stays put and only the selected panel
 * scrolls, so the root needs a bounded height from its parent.
 */
export function Tabs({
	tabs,
	selectedId,
	onChange,
	ariaLabel,
	className,
}: {
	tabs: TabItem[];
	selectedId: string;
	onChange: (id: string) => void;
	ariaLabel: string;
	className?: string;
}) {
	return (
		<RACTabs
			className={className ? `${styles["tabs"]} ${className}` : styles["tabs"]}
			selectedKey={selectedId}
			onSelectionChange={(key) => onChange(String(key))}
		>
			<TabList className={styles["tab-list"]} aria-label={ariaLabel}>
				{tabs.map((tab) => (
					<Tab key={tab.id} id={tab.id} className={styles["tab"]}>
						{tab.label}
					</Tab>
				))}
			</TabList>
			{tabs.map((tab) => (
				<TabPanel key={tab.id} id={tab.id} className={styles["tab-panel"]}>
					{tab.content}
				</TabPanel>
			))}
		</RACTabs>
	);
}
