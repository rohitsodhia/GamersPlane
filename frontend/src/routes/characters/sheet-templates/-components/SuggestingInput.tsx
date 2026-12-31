// An `input` with `autocomplete`. The shared `Autocomplete` wraps its input in its
// own boxes and lays the menu inline, so it can't look like a plain sheet input
// (whose layout rules target the input itself) or escape a scrolling container.
// This keeps the bare input and puts the menu in a portalled popover.

import { useQuery } from "@tanstack/react-query";
import {
	type InputHTMLAttributes,
	type KeyboardEvent,
	useContext,
	useEffect,
	useRef,
	useState,
} from "react";
import {
	FieldInputContext,
	Menu,
	MenuItem,
	Popover,
	Autocomplete as RACAutocomplete,
} from "react-aria-components";
import { DEBOUNCE_MS } from "#/lib/constants";
import { SEARCH_MAX, termSearchQueryOptions } from "#/queries/autocomplete";
import styles from "./char-sheet.module.css";

const MIN_SEARCH_CHARS = 2;

interface SuggestingInputProps {
	systemId: string;
	listKey: string;
	/** Everything the plain input would have; `value` is the field's text. */
	inputProps: InputHTMLAttributes<HTMLInputElement> & { value: string };
	onPick: (term: string) => void;
}

export function SuggestingInput(props: SuggestingInputProps) {
	return (
		// Nothing is highlighted until the player moves to it, so Enter keeps
		// what they typed.
		<RACAutocomplete inputValue={props.inputProps.value} disableAutoFocusFirst>
			<Field {...props} />
		</RACAutocomplete>
	);
}

function Field({ systemId, listKey, inputProps, onPick }: SuggestingInputProps) {
	const inputRef = useRef<HTMLInputElement>(null);
	const popoverRef = useRef<HTMLElement>(null);
	// How `Autocomplete` hands its keyboard and ARIA wiring to an input.
	const wiring = useContext(FieldInputContext) as
		| (InputHTMLAttributes<HTMLInputElement> & {
				ref: { current: HTMLInputElement | null };
				onChange: (value: string) => void;
		  })
		| null;
	// Only after the player types, so focusing a filled field asks for nothing.
	const [typing, setTyping] = useState(false);

	const { value: text, maxLength } = inputProps;
	const trimmed = text.trim();
	const search =
		typing &&
		trimmed.replace(/\s/g, "").length >= MIN_SEARCH_CHARS &&
		trimmed.length <= SEARCH_MAX
			? trimmed
			: "";
	const [debounced, setDebounced] = useState("");
	useEffect(() => {
		const timer = setTimeout(() => setDebounced(search), DEBOUNCE_MS);
		return () => clearTimeout(timer);
	}, [search]);
	const current = search !== "" && debounced === search;
	const { data } = useQuery({
		...termSearchQueryOptions(systemId, listKey, debounced),
		enabled: current,
	});
	const terms = current
		? (data ?? []).filter((term) => maxLength === undefined || term.length <= maxLength)
		: [];
	const open = terms.length > 0 && !(terms.length === 1 && terms[0] === text);

	const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
		if (open && !e.nativeEvent.isComposing) {
			if (e.key === "Escape") {
				e.preventDefault();
				e.stopPropagation();
				setTyping(false);
				return;
			}
			const activeId = wiring?.["aria-activedescendant"];
			const highlighted = !!activeId && document.getElementById(activeId) !== null;
			// Home and the like stay with the text until the menu is in use.
			if (highlighted || e.key === "ArrowUp" || e.key === "ArrowDown") {
				wiring?.onKeyDown?.(e);
				if (highlighted && e.key === "Enter") e.preventDefault();
				return;
			}
		}
		if (e.key === "Enter") setTyping(false);
		inputProps.onKeyDown?.(e);
	};

	return (
		<>
			<input
				{...inputProps}
				ref={(node) => {
					inputRef.current = node;
					if (wiring) wiring.ref.current = node;
				}}
				autoComplete="off"
				aria-autocomplete="list"
				aria-controls={open ? wiring?.["aria-controls"] : undefined}
				aria-activedescendant={open ? wiring?.["aria-activedescendant"] : undefined}
				onChange={(e) => {
					setTyping(true);
					inputProps.onChange?.(e);
					wiring?.onChange(e.target.value);
				}}
				onKeyDown={onKeyDown}
				onPointerDown={wiring?.onPointerDown}
				onFocus={wiring?.onFocus}
				onBlur={(e) => {
					// Focus moving into the menu is part of picking: saving now would
					// save the half-typed text.
					if (popoverRef.current?.contains(e.relatedTarget)) return;
					wiring?.onBlur?.(e);
					setTyping(false);
					inputProps.onBlur?.(e);
				}}
			/>
			{open ? (
				<Popover
					ref={popoverRef}
					className={`react-aria-Popover ${styles["suggestions"]}`}
					triggerRef={inputRef}
					placement="bottom start"
					offset={4}
					isNonModal
					isOpen
					onOpenChange={(next) => {
						if (!next) setTyping(false);
					}}
				>
					{/* Keeps focus, and so the typed text, in the input while the menu is pressed. */}
					{/* biome-ignore lint/a11y/noStaticElementInteractions: only stops the press moving focus */}
					<div onMouseDown={(e) => e.preventDefault()}>
						<Menu
							onAction={(key) => {
								setTyping(false);
								onPick(String(key));
							}}
						>
							{terms.map((term) => (
								<MenuItem key={term} id={term}>
									{term}
								</MenuItem>
							))}
						</Menu>
					</div>
				</Popover>
			) : null}
		</>
	);
}
