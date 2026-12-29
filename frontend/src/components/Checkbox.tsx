import { Checkbox as RACCheckbox } from "react-aria-components";

export function Checkbox({
	id,
	name,
	checked,
	onChange,
	disabled,
	indeterminate,
	className,
	ariaDescribedBy,
}: {
	ariaDescribedBy?: string;
	id: string;
	name: string;
	checked: boolean;
	onChange: (checked: boolean) => void;
	disabled?: boolean;
	// Shows a dash for a mixed state; clicking it reports `true`.
	indeterminate?: boolean;
	className?: string;
}) {
	return (
		<RACCheckbox
			id={id}
			name={name}
			aria-describedby={ariaDescribedBy}
			isSelected={checked}
			isIndeterminate={indeterminate}
			onChange={onChange}
			isDisabled={disabled}
			// Added to RAC's default class rather than replacing it, which rac.css styles.
			className={className ? `react-aria-Checkbox ${className}` : undefined}
		>
			{({ isIndeterminate }) => (
				<div className="checkbox-box">
					<svg viewBox="0 0 18 18" aria-hidden="true">
						{isIndeterminate ? (
							<line x1="3" y1="9" x2="15" y2="9" />
						) : (
							<polyline points="1 9 7 14 15 4" />
						)}
					</svg>
				</div>
			)}
		</RACCheckbox>
	);
}
