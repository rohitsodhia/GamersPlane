import { type ComponentProps, type Ref, useEffect, useRef } from "react";

// Uncontrolled, so typing never round-trips through the document, but a value
// the document changes under it (a trim, an undo) is written in. Keying the
// element on its value instead would remount it and drop focus after a commit.
function useSyncedValue<T extends HTMLInputElement | HTMLTextAreaElement>(
	value: string,
	outerRef: Ref<T> | undefined,
) {
	const innerRef = useRef<T | null>(null);
	useEffect(() => {
		const el = innerRef.current;
		if (el && el.value !== value) el.value = value;
	}, [value]);
	return (el: T | null) => {
		innerRef.current = el;
		if (typeof outerRef === "function") outerRef(el);
		else if (outerRef) outerRef.current = el;
	};
}

export function SyncedInput({
	value,
	ref,
	...rest
}: Omit<ComponentProps<"input">, "value" | "defaultValue"> & { value: string }) {
	const setRef = useSyncedValue<HTMLInputElement>(value, ref);
	return <input {...rest} ref={setRef} defaultValue={value} />;
}

export function SyncedTextarea({
	value,
	ref,
	...rest
}: Omit<ComponentProps<"textarea">, "value" | "defaultValue"> & { value: string }) {
	const setRef = useSyncedValue<HTMLTextAreaElement>(value, ref);
	return <textarea {...rest} ref={setRef} defaultValue={value} />;
}
