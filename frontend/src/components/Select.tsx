import clsx from "clsx";
import { type CSSProperties, useId } from "react";
import {
	Button,
	ListBox,
	ListBoxItem,
	Popover,
	Select as RACSelect,
	SelectValue,
} from "react-aria-components";

export function Select<T>({
	id,
	name,
	items,
	getId,
	getLabel,
	selectedId,
	onChange,
	placeholder,
	isDisabled,
	isBusy,
	isInvalid,
	className,
	style,
	ariaLabel,
	ariaLabelledBy,
	ariaDescribedBy,
	dataAttributes,
}: {
	id: string;
	/** Name of the hidden native `<select>` React Aria renders for form submission. */
	name: string;
	items: T[];
	getId: (item: T) => string;
	getLabel: (item: T) => string;
	selectedId: string;
	onChange: (id: string) => void;
	/** Shown while nothing is selected. React Aria's default is "Select an item". */
	placeholder?: string;
	isDisabled?: boolean;
	/** Marks the trigger `aria-busy`. */
	isBusy?: boolean;
	/** Say why with `ariaDescribedBy`. */
	isInvalid?: boolean;
	ariaLabel?: string;
	ariaLabelledBy?: string;
	ariaDescribedBy?: string;
	/** Extra classes on the RAC Select wrapper (the RAC default class is kept). */
	className?: string;
	style?: CSSProperties;
	dataAttributes?: Record<`data-${string}`, string | undefined>;
}) {
	const valueId = useId();
	return (
		<RACSelect
			{...dataAttributes}
			className={clsx("react-aria-Select", className)}
			style={style}
			name={name}
			aria-describedby={ariaDescribedBy}
			selectedKey={selectedId}
			placeholder={placeholder}
			isDisabled={isDisabled}
			isInvalid={isInvalid}
			// The default, "native", would set a custom error on the hidden <select>
			// and block its form from submitting.
			validationBehavior={isInvalid === undefined ? undefined : "aria"}
			onSelectionChange={(key) => onChange(key as string)}
		>
			<Button
				id={id}
				aria-label={ariaLabel}
				// Read as label, then value. Pointing at itself picks up `aria-label` or a
				// `<label for>`, which any `aria-labelledby` would otherwise hide.
				aria-labelledby={`${ariaLabelledBy ?? id} ${valueId}`}
				// `Button` filters out an `aria-busy` prop.
				render={
					isBusy === undefined
						? undefined
						: (props) => (
								<button {...props} type="button" aria-busy={isBusy || undefined} />
							)
				}
			>
				<SelectValue id={valueId} />
				<span aria-hidden="true">▼</span>
			</Button>
			{/* Hidden sizer: mirrors the trigger's box for every option so the trigger
			    column grows to fit the widest label (native `<select>` behaviour).
			    A consumer that sets `--rac-select-width` in its own stylesheet opts
			    back into a fixed width. */}
			<span className="react-aria-Select-sizer" aria-hidden="true">
				{placeholder && (
					<span className="react-aria-Select-sizer-row">
						<span>{placeholder}</span>
						<span>▼</span>
					</span>
				)}
				{items.map((item) => (
					<span key={getId(item)} className="react-aria-Select-sizer-row">
						<span>{getLabel(item)}</span>
						<span>▼</span>
					</span>
				))}
			</span>
			<Popover className="react-aria-Popover react-aria-Select-Popover">
				<ListBox items={items} aria-labelledby={ariaLabelledBy ?? id}>
					{(item) => (
						<ListBoxItem id={getId(item)} textValue={getLabel(item)}>
							{getLabel(item)}
						</ListBoxItem>
					)}
				</ListBox>
			</Popover>
		</RACSelect>
	);
}
