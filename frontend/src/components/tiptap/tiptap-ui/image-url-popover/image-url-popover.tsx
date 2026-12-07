import type { Editor } from "@tiptap/react";
import { useState } from "react";
import { parseImageUrl } from "#/components/tiptap/tiptap-extension/image-extension";
import { CornerDownLeftIcon } from "#/components/tiptap/tiptap-icons/corner-down-left-icon";
import { ImagePlusIcon } from "#/components/tiptap/tiptap-icons/image-plus-icon";
import { Button } from "#/components/tiptap/tiptap-ui-primitive/button";
import {
	Card,
	CardBody,
	CardItemGroup,
} from "#/components/tiptap/tiptap-ui-primitive/card";
import { Input } from "#/components/tiptap/tiptap-ui-primitive/input";
import {
	Popover,
	PopoverContent,
	PopoverTrigger,
} from "#/components/tiptap/tiptap-ui-primitive/popover";

import "./image-url-popover.scss";

const INVALID_URL_MESSAGE =
	"Enter a full image address starting with http:// or https://";

/** Inserts an image from its web address. */
export function ImageUrlPopover({ editor }: { editor: Editor | null }) {
	const [isOpen, setIsOpen] = useState(false);
	const [url, setUrl] = useState("");
	const [error, setError] = useState<string | null>(null);

	if (!editor) return null;

	const handleOpenChange = (open: boolean) => {
		setIsOpen(open);
		if (open) {
			setUrl("");
			setError(null);
		}
	};

	const apply = () => {
		const src = parseImageUrl(url);
		if (src === null) {
			setError(INVALID_URL_MESSAGE);
			return;
		}
		editor.chain().focus().setImage({ src }).run();
		setUrl("");
		setError(null);
		setIsOpen(false);
	};

	return (
		<Popover open={isOpen} onOpenChange={handleOpenChange}>
			<PopoverTrigger asChild>
				<Button
					type="button"
					variant="ghost"
					tooltip="Image by URL"
					aria-label="Image by URL"
				>
					<ImagePlusIcon className="tiptap-button-icon" />
				</Button>
			</PopoverTrigger>

			<PopoverContent
				collisionPadding={4}
				onCloseAutoFocus={(event) => {
					event.preventDefault();
					editor.commands.focus();
				}}
			>
				<Card>
					<CardBody>
						<CardItemGroup orientation="horizontal">
							<Input
								type="text"
								inputMode="url"
								placeholder="https://..."
								name="image_url"
								aria-label="Image address"
								aria-invalid={error ? true : undefined}
								aria-describedby={error ? "image-url-popover-error" : undefined}
								value={url}
								onChange={(event) => {
									setUrl(event.target.value);
									setError(null);
								}}
								onKeyDown={(event) => {
									if (event.key === "Enter") {
										event.preventDefault();
										apply();
									}
								}}
								autoFocus
								autoComplete="off"
								autoCorrect="off"
								autoCapitalize="off"
								className="tiptap-image-url-input"
							/>
							<Button
								type="button"
								variant="ghost"
								title="Insert image"
								aria-label="Insert image"
								onClick={apply}
							>
								<CornerDownLeftIcon className="tiptap-button-icon" />
							</Button>
						</CardItemGroup>
						{error && (
							<div
								id="image-url-popover-error"
								className="tiptap-image-url-error"
								role="alert"
							>
								{error}
							</div>
						)}
					</CardBody>
				</Card>
			</PopoverContent>
		</Popover>
	);
}
