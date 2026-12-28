import type { Ref } from "react";
import { useFilter } from "react-aria";
import {
	Autocomplete,
	Button,
	type ButtonProps,
	Header,
	Input,
	Menu,
	MenuItem,
	MenuSection,
	MenuTrigger,
	Popover,
	SearchField,
} from "react-aria-components";
import { NO_PASSWORD_MANAGER_ATTRS } from "#/lib/constants";
import styles from "./builder.module.css";
import type { FieldGroup } from "./field-refs";

/** The "Insert field" button and its filterable menu of refs. */
export function InsertFieldMenu({
	target,
	getGroups,
	isOpen,
	onOpenChange,
	onPick,
	triggerRef,
	onPressStart,
	onBlur,
}: {
	/** The label of the input the ref goes into. */
	target: string;
	/** Called only while the menu is open: a big sheet has over a hundred fields. */
	getGroups: () => FieldGroup[];
	isOpen: boolean;
	onOpenChange: (open: boolean) => void;
	onPick: (ref: string) => void;
	triggerRef: Ref<HTMLButtonElement>;
	onPressStart: ButtonProps["onPressStart"];
	onBlur: ButtonProps["onBlur"];
}) {
	return (
		<MenuTrigger isOpen={isOpen} onOpenChange={onOpenChange}>
			<Button
				ref={triggerRef}
				className={styles["insert-button"]}
				aria-label={`Insert field into ${target}`}
				onPressStart={onPressStart}
				onBlur={onBlur}
			>
				Insert field
			</Button>
			<Popover
				className={`react-aria-Popover ${styles["insert-popover"]}`}
				placement="top end"
				maxHeight={384}
			>
				<FieldMenu getGroups={getGroups} onPick={onPick} />
			</Popover>
		</MenuTrigger>
	);
}

function FieldMenu({
	getGroups,
	onPick,
}: {
	getGroups: () => FieldGroup[];
	onPick: (ref: string) => void;
}) {
	const { contains } = useFilter({ sensitivity: "base" });
	return (
		<Autocomplete filter={contains}>
			<SearchField aria-label="Filter fields" name="builder_field_filter" autoFocus>
				<Input placeholder="Filter fields" {...NO_PASSWORD_MANAGER_ATTRS} />
			</SearchField>
			<Menu
				aria-label="Fields"
				onAction={(key) => onPick(String(key))}
				renderEmptyState={() => (
					<p className={styles["insert-empty"]}>No matching fields</p>
				)}
			>
				{getGroups().map((group) => (
					// Prefixed so a field called "sheet" can't share a section's key.
					<MenuSection key={group.id} id={`section:${group.id}`}>
						<Header className={styles["insert-heading"]}>{group.title}</Header>
						{group.fields.map((field) => (
							<MenuItem
								key={field.ref}
								id={field.ref}
								textValue={`${field.ref} ${field.label ?? ""}`}
							>
								<span className={styles["insert-ref"]}>{field.ref}</span>
								{field.label ? (
									<span className={styles["insert-label"]}>{field.label}</span>
								) : null}
							</MenuItem>
						))}
					</MenuSection>
				))}
			</Menu>
		</Autocomplete>
	);
}
