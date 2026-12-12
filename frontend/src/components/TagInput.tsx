import { useState } from "react";
import { Button } from "react-aria-components";
import { Autocomplete } from "./Autocomplete";
import styles from "./TagInput.module.css";

export const MAX_TAG_LENGTH = 50;
export const MAX_TAGS = 20;

// State lives in the parent so a form submit can commit text still in the field.
// `add` and `commitPending` return the resulting tag list, or null after setting an
// error, because the parent's `value` is stale until the next render.
export function useTagInput(value: string[], onChange: (tags: string[]) => void) {
	const [text, setText] = useState("");
	const [error, setError] = useState<string | null>(null);

	const add = (raw: string): string[] | null => {
		const tag = raw.trim();
		if (tag === "") return value;
		if (value.includes(tag)) {
			setText("");
			setError(null);
			return value;
		}
		if (tag.length > MAX_TAG_LENGTH) {
			setError(`Tags can be at most ${MAX_TAG_LENGTH} characters.`);
			return null;
		}
		if (value.length >= MAX_TAGS) {
			setError(`An NPC can have at most ${MAX_TAGS} tags.`);
			return null;
		}
		const next = [...value, tag];
		setError(null);
		setText("");
		onChange(next);
		return next;
	};

	return { text, setText, error, setError, add, commitPending: () => add(text) };
}

// A list of free-text tags: picked from `suggestions` or typed (Enter adds what's
// typed; the parent's save commits it). Leaving the field leaves the text alone.
// Case-sensitive, so "Town" and "town" are two tags.
export function TagInput({
	id,
	name,
	label,
	value,
	onChange,
	field,
	suggestions,
	isDisabled = false,
}: {
	id: string;
	name: string;
	label: string;
	value: string[];
	onChange: (tags: string[]) => void;
	field: ReturnType<typeof useTagInput>;
	suggestions: readonly string[];
	isDisabled?: boolean;
}) {
	const { text, setText, error, setError, add } = field;

	const needle = text.trim().toLocaleLowerCase();
	const items = suggestions.filter(
		(tag) => !value.includes(tag) && tag.toLocaleLowerCase().includes(needle),
	);

	return (
		<div className={styles["tag-input"]}>
			<label htmlFor={id}>{label}</label>
			{value.length > 0 && (
				<ul className={styles["tags"]}>
					{value.map((tag) => (
						<li key={tag} className={styles["tag"]}>
							<span>{tag}</span>
							<Button
								className={styles["remove"]}
								aria-label={`Remove tag ${tag}`}
								isDisabled={isDisabled}
								onPress={() => onChange(value.filter((existing) => existing !== tag))}
							>
								<span aria-hidden="true">×</span>
							</Button>
						</li>
					))}
				</ul>
			)}
			<Autocomplete
				id={id}
				name={name}
				items={items}
				getId={(tag) => tag}
				getLabel={(tag) => tag}
				placeholder="Add a tag"
				inputValue={text}
				onInputChange={(next) => {
					setText(next);
					setError(null);
				}}
				onAction={(tag) => add(tag)}
				onSubmit={add}
				className={styles["field"]}
			/>
			<div className={styles["hint"]}>Tags are case-sensitive.</div>
			{error && (
				<div className="error" role="alert">
					{error}
				</div>
			)}
		</div>
	);
}
