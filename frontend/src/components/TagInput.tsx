import { useState } from "react";
import { Button } from "react-aria-components";
import { Autocomplete } from "./Autocomplete";
import styles from "./TagInput.module.css";

export const MAX_TAG_LENGTH = 50;
export const MAX_TAGS = 20;

// A list of free-text tags: picked from `suggestions` or typed (Enter, or leaving
// the field, adds what's typed). Case-sensitive, so "Town" and "town" are two tags.
export function TagInput({
	id,
	name,
	label,
	value,
	onChange,
	suggestions,
	isDisabled = false,
}: {
	id: string;
	name: string;
	label: string;
	value: string[];
	onChange: (tags: string[]) => void;
	suggestions: readonly string[];
	isDisabled?: boolean;
}) {
	const [text, setText] = useState("");
	const [error, setError] = useState<string | null>(null);

	const add = (raw: string) => {
		const tag = raw.trim();
		if (tag === "") return;
		if (value.includes(tag)) {
			setText("");
			setError(null);
			return;
		}
		if (tag.length > MAX_TAG_LENGTH) {
			setError(`Tags can be at most ${MAX_TAG_LENGTH} characters.`);
			return;
		}
		if (value.length >= MAX_TAGS) {
			setError(`An NPC can have at most ${MAX_TAGS} tags.`);
			return;
		}
		setError(null);
		setText("");
		onChange([...value, tag]);
	};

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
				onBlur={() => add(text)}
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
