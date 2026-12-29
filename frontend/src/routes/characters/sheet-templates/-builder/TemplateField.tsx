import { type ReactNode, useEffect, useRef, useState } from "react";
import styles from "./builder.module.css";
import { InsertFieldMenu } from "./InsertFieldMenu";
import { SyncedInput } from "./SyncedField";

/** A text input that takes field refs, with its "Insert field" menu. */
export function TemplateField({
	id,
	name,
	label,
	ariaLabel,
	value,
	placeholder,
	required,
	error,
	warnings,
	validate,
	onCommit,
	inputRef: outerRef,
	getGroups,
	help,
	writeRef,
	separator,
	emptyValue,
}: {
	id: string;
	name: string;
	label: string;
	/** Tells apart boxes that share a visible label. */
	ariaLabel?: string;
	value: string;
	placeholder?: string;
	required?: boolean;
	error: string | null;
	warnings: string[];
	validate: (raw: string) => string | null;
	/** Saves `raw`, or shows why it can't be saved. */
	onCommit: (raw: string) => void;
	inputRef?: React.RefObject<HTMLInputElement | null>;
	getGroups: React.ComponentProps<typeof InsertFieldMenu>["getGroups"];
	help?: ReactNode;
	/** How a picked ref is written into the text. */
	writeRef: (ref: string) => string;
	/** What goes between `before` and a ref inserted after it. */
	separator?: (before: string) => string;
	/** A stand-in for nothing, which a picked ref replaces rather than joins. */
	emptyValue?: string;
}) {
	const ownRef = useRef<HTMLInputElement>(null);
	const inputRef = outerRef ?? ownRef;
	const triggerRef = useRef<HTMLButtonElement>(null);
	const [open, setOpen] = useState(false);
	// Counts menu closes, so focus returns to the input once the menu is gone.
	const [closes, setCloses] = useState(0);
	const openRef = useRef(false);
	// From the press on "Insert field" until the menu closes, a value that would
	// be rejected (a half-typed `1d20+`) waits instead of erroring.
	const holdRef = useRef(false);
	const pickedRef = useRef(false);
	const caret = useRef<[number, number] | null>(null);

	useEffect(() => {
		const input = inputRef.current;
		if (closes === 0 || !input) return;
		input.focus();
		if (caret.current) input.setSelectionRange(...caret.current);
	}, [closes, inputRef]);

	const insert = (ref: string) => {
		const input = inputRef.current;
		if (!input) return;
		const current = input.value.trim() === emptyValue ? "" : input.value;
		const [start, end] = caret.current ?? [current.length, current.length];
		const from = Math.min(start, current.length);
		const before = current.slice(0, from);
		const token = `${separator?.(before) ?? ""}${writeRef(ref)}`;
		input.value = before + token + current.slice(Math.min(end, current.length));
		caret.current = [from + token.length, from + token.length];
		pickedRef.current = true;
		onCommit(input.value);
	};

	const onOpenChange = (next: boolean) => {
		openRef.current = next;
		setOpen(next);
		if (next) return;
		holdRef.current = false;
		if (!pickedRef.current && inputRef.current) onCommit(inputRef.current.value);
		pickedRef.current = false;
		setCloses((count) => count + 1);
	};

	const errorId = `${id}-error`;
	const warningId = `${id}-warning`;
	const describedBy =
		[error ? errorId : null, warnings.length > 0 ? warningId : null]
			.filter(Boolean)
			.join(" ") || undefined;

	return (
		<div className={styles["roll-template"]}>
			<label htmlFor={id}>{label}</label>
			<div className={styles["roll-input-row"]}>
				<SyncedInput
					ref={inputRef}
					id={id}
					name={name}
					type="text"
					aria-label={ariaLabel}
					value={value}
					placeholder={placeholder}
					required={required}
					autoComplete="off"
					spellCheck={false}
					className={error ? "field-invalid" : undefined}
					aria-invalid={error ? true : undefined}
					aria-describedby={describedBy}
					onBlur={(e) => {
						const input = e.currentTarget;
						caret.current = [
							input.selectionStart ?? input.value.length,
							input.selectionEnd ?? input.value.length,
						];
						const toMenu = holdRef.current || e.relatedTarget === triggerRef.current;
						if (toMenu && validate(input.value)) return;
						onCommit(input.value);
					}}
					onKeyDown={(e) => {
						if (e.key === "Enter") {
							e.preventDefault();
							onCommit(e.currentTarget.value);
						}
					}}
				/>
				<InsertFieldMenu
					target={ariaLabel ?? label}
					getGroups={getGroups}
					isOpen={open}
					onOpenChange={onOpenChange}
					onPick={insert}
					triggerRef={triggerRef}
					onPressStart={() => {
						holdRef.current = true;
					}}
					onBlur={(e) => {
						// Focus left the button without the menu opening.
						if (openRef.current || e.relatedTarget === inputRef.current) return;
						holdRef.current = false;
						if (inputRef.current) onCommit(inputRef.current.value);
					}}
				/>
				{help}
			</div>
			{warnings.length > 0 ? (
				<div id={warningId} className={styles["field-warning"]}>
					{warnings.map((warning) => (
						<p key={warning}>{warning}</p>
					))}
				</div>
			) : null}
			{error ? (
				<div className="error" role="alert" id={errorId}>
					{error}
				</div>
			) : null}
		</div>
	);
}
