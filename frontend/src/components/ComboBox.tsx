import clsx from "clsx";
import type { CSSProperties } from "react";
import { useLayoutEffect, useRef, useState } from "react";
import {
	Button,
	Input,
	ListBox,
	ListBoxItem,
	Popover,
	ComboBox as RACComboBox,
} from "react-aria-components";

// See Autocomplete.tsx: `size` sets an <input>'s intrinsic width, which beats the
// CSS width in the grid's sizing pass.
const MIN_INPUT_SIZE = 1;

/**
 * A type-or-browse single-value picker: a text input plus a chevron that opens the
 * full list. `onChange` fires with an id only when an option is picked, and with
 * `null` once the text no longer matches the picked option (or is emptied). Typed
 * text that matches nothing is never a selection.
 */
export function ComboBox<T>({
	id,
	name,
	items,
	getId,
	getLabel,
	selectedId,
	onChange,
	clearOnBlur,
	placeholder,
	isDisabled,
	className,
	ariaLabel,
	ariaLabelledBy,
}: {
	id: string;
	name: string;
	items: T[];
	getId: (item: T) => string;
	getLabel: (item: T) => string;
	selectedId: string | null;
	// `clear()` empties the box, for pickers that accumulate a list and want a fresh
	// input per pick: pass `selectedId={null}` and call it after handling the id.
	onChange: (id: string | null, controls: { clear: () => void }) => void;
	// Empties unpicked text on blur, for the accumulate-a-list case where the box
	// holds no value worth keeping.
	clearOnBlur?: boolean;
	placeholder?: string;
	isDisabled?: boolean;
	className?: string;
	ariaLabel?: string;
	ariaLabelledBy?: string;
}) {
	const selectedItem =
		selectedId === null ? undefined : items.find((item) => getId(item) === selectedId);
	const [inputValue, setInputValue] = useState(
		selectedItem ? getLabel(selectedItem) : "",
	);

	const controls = { clear: () => setInputValue("") };

	// A selection changed from outside (e.g. the back button restoring a URL
	// param) must show its label; an edit-away that nulls it leaves the typed text.
	const [prevSelectedId, setPrevSelectedId] = useState(selectedId);
	if (selectedId !== prevSelectedId) {
		setPrevSelectedId(selectedId);
		if (selectedItem && getLabel(selectedItem) !== inputValue) {
			setInputValue(getLabel(selectedItem));
		}
	}

	// Measure the hidden sizer's widest row into a CSS variable, as Autocomplete
	// does. items/placeholder are read back through the DOM, not referenced below.
	const sizerRef = useRef<HTMLSpanElement>(null);
	const [measuredWidth, setMeasuredWidth] = useState<number | null>(null);
	// biome-ignore lint/correctness/useExhaustiveDependencies: see above
	useLayoutEffect(() => {
		const rows = sizerRef.current?.querySelectorAll<HTMLElement>(".combobox-sizer-row");
		if (!rows || rows.length === 0) return;
		const widest = Math.max(
			...[...rows].map((row) => row.getBoundingClientRect().width),
		);
		setMeasuredWidth(Math.ceil(widest));
	}, [items, placeholder]);

	return (
		<RACComboBox
			className={clsx("react-aria-ComboBox", className)}
			style={
				{
					"--combobox-measured-width":
						measuredWidth == null ? undefined : `${measuredWidth}px`,
				} as CSSProperties
			}
			name={name}
			defaultItems={items}
			selectedKey={selectedId}
			inputValue={inputValue}
			isDisabled={isDisabled}
			// Keeps unmatched text in the box on blur instead of snapping back to the
			// picked label; the text is still never reported as a selection.
			allowsCustomValue
			onBlur={() => {
				if (clearOnBlur && selectedId === null) setInputValue("");
			}}
			onInputChange={(value) => {
				setInputValue(value);
				if (selectedItem && value !== getLabel(selectedItem)) onChange(null, controls);
			}}
			onSelectionChange={(key) => {
				if (key === null) return;
				const picked = items.find((item) => getId(item) === String(key));
				if (!picked) return;
				setInputValue(getLabel(picked));
				onChange(getId(picked), controls);
			}}
		>
			<div className="combobox-field">
				<Input
					id={id}
					placeholder={placeholder}
					aria-label={ariaLabel}
					aria-labelledby={ariaLabelledBy}
					size={MIN_INPUT_SIZE}
				/>
				<Button aria-label="Show options">
					<span aria-hidden="true">▼</span>
				</Button>
			</div>
			<span className="combobox-sizer" aria-hidden="true" ref={sizerRef}>
				{placeholder && <span className="combobox-sizer-row">{placeholder}</span>}
				{items.map((item) => (
					<span key={getId(item)} className="combobox-sizer-row">
						{getLabel(item)}
					</span>
				))}
			</span>
			<Popover className="react-aria-Popover react-aria-Select-Popover">
				<ListBox>
					{(item: T) => (
						<ListBoxItem id={getId(item)} textValue={getLabel(item)}>
							{getLabel(item)}
						</ListBoxItem>
					)}
				</ListBox>
			</Popover>
		</RACComboBox>
	);
}
