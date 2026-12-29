import { useForm, useStore } from "@tanstack/react-form";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import type { JSONContent } from "@tiptap/core";
import clsx from "clsx";
import { useState } from "react";
import Editor, { emptyContent, isContentEmpty } from "#/components/Editor";
import { UserAutocomplete } from "#/components/UserAutocomplete";
import { ApiError } from "#/lib/api";
import { TITLE_MAX_LENGTH, titleError } from "#/lib/titles";
import { useHbMargined } from "#/lib/use-hb-margined";
import { useUnsavedChangesWarning } from "#/lib/use-unsaved-changes-warning";
import type { PM } from "#/queries/pms";
import { sendPM } from "#/queries/pms";
import { searchUserByUsername } from "#/queries/users";
import styles from "./-pm-form.module.css";

function FieldError({ message }: { message: string | undefined }) {
	if (!message) return null;
	return <>{message}</>;
}

export function PmForm({
	title,
	defaultUsername = "",
	defaultTitle = "",
	defaultMessage = emptyContent,
	replyToId,
	// Not rendered yet: the reply's history view is a follow-up.
	history: _history,
}: {
	title: string;
	defaultUsername?: string;
	defaultTitle?: string;
	defaultMessage?: JSONContent;
	replyToId?: number;
	history?: PM[];
}) {
	const navigate = useNavigate();
	const queryClient = useQueryClient();
	const mutation = useMutation({
		mutationFn: sendPM,
		onSuccess: () => {
			queryClient.invalidateQueries({ queryKey: ["pms"] });
		},
	});
	const [apiErrors, setApiErrors] = useState<string[]>([]);

	const form = useForm({
		defaultValues: {
			username: defaultUsername,
			title: defaultTitle,
			message: defaultMessage,
		},
		onSubmit: async ({ value }) => {
			setApiErrors([]);
			try {
				await mutation.mutateAsync({ ...value, reply_to_id: replyToId });
				allowLeave();
				navigate({ to: "/pms" });
			} catch (exception) {
				if (exception instanceof ApiError) {
					setApiErrors(exception.errors.map((e) => e.detail));
				}
			}
		},
	});
	const dirty = useStore(form.store, (state) => !state.isDefaultValue);
	const { allowLeave, modal } = useUnsavedChangesWarning(dirty);

	const hbMargined = useHbMargined<HTMLHeadingElement>();

	return (
		<div>
			{modal}
			<h1 className="headerbar" ref={hbMargined.ref}>
				{title}
			</h1>
			<div style={{ marginInline: `${hbMargined.margin}px` }}>
				{apiErrors.length > 0 && (
					<div className="banner error-banner">
						<ul>
							{apiErrors.map((error) => (
								<li key={error}>{error}</li>
							))}
						</ul>
					</div>
				)}
				<form
					onSubmit={(e) => {
						e.preventDefault();
						form.handleSubmit();
					}}
					className={`grid-layout ${styles["send-pm-form"]}`}
				>
					<form.Field
						name="username"
						validators={{
							onBlur: ({ value }) => (!value ? "Username is required." : undefined),
							onBlurAsync: async ({ value }) => {
								if (!value) return undefined;
								const user = await searchUserByUsername(value);
								return user ? undefined : "Invalid user";
							},
						}}
					>
						{(field) => (
							<UserAutocomplete
								id="pm-recipient"
								name="pm_recipient"
								label="Username:"
								labelClassName="center-vertically"
								defaultUsername={defaultUsername}
								onChange={(user) => field.handleChange(user.username)}
								onBlur={field.handleBlur}
								error={field.state.meta.errors[0]}
							/>
						)}
					</form.Field>

					<form.Field
						name="title"
						validators={{
							onBlur: ({ value }) => titleError(value, TITLE_MAX_LENGTH),
						}}
					>
						{(field) => (
							<div>
								<label htmlFor={field.name} className="center-vertically">
									Title:
								</label>
								<div>
									<input
										id={field.name}
										name={field.name}
										type="text"
										maxLength={TITLE_MAX_LENGTH}
										value={field.state.value}
										onBlur={field.handleBlur}
										onChange={(e) => field.handleChange(e.target.value)}
										className={clsx(
											styles["input-field"],
											field.state.meta.isValid ? "" : "field-invalid",
										)}
									/>
									{field.state.meta.errors[0] && (
										<div className="error" role="alert">
											<FieldError message={field.state.meta.errors[0]} />
										</div>
									)}
								</div>
							</div>
						)}
					</form.Field>

					<form.Field name="message">
						{(field) => (
							<div>
								<label htmlFor={field.name} className="center-vertically">
									Message:
								</label>
								<div>
									<Editor
										id={field.name}
										value={field.state.value}
										onBlur={field.handleBlur}
										onChange={(value) => field.handleChange(value)}
									/>
								</div>
							</div>
						)}
					</form.Field>

					<form.Subscribe
						selector={(state) =>
							state.canSubmit && !isContentEmpty(state.values.message)
						}
					>
						{(canSubmit) => (
							<div className="is-container">
								<button
									type="submit"
									name="send"
									className="skew-btn"
									disabled={!canSubmit || mutation.isPending}
								>
									Send
								</button>
							</div>
						)}
					</form.Subscribe>
				</form>
			</div>
		</div>
	);
}
