import { useForm } from "@tanstack/react-form";
import { useMutation } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { ApiError } from "#/lib/api";
import { pageTitle } from "#/lib/page-title";
import { useHbMargined } from "#/lib/use-hb-margined";
import { resendActivation } from "#/queries/register";
import styles from "./resend.module.css";

const GENERIC_ERROR_MESSAGE =
	"We couldn't send the activation email. Please try again.";

export const Route = createFileRoute("/register/resend")({
	head: () => pageTitle("Resend Activation Email"),
	component: RouteComponent,
});

function RouteComponent() {
	const mutation = useMutation({ mutationFn: resendActivation });
	const [resendAPISuccess, setResendAPISuccess] = useState<boolean>(false);
	const [error, setError] = useState<string | null>(null);

	const form = useForm({
		defaultValues: {
			email: "",
		},
		onSubmit: async ({ value }) => {
			setResendAPISuccess(false);
			setError(null);
			try {
				await mutation.mutateAsync({
					email: value.email,
				});
				setResendAPISuccess(true);
			} catch (exception) {
				if (exception instanceof ApiError && exception.status === 429) {
					setError(exception.errors[0]?.detail ?? GENERIC_ERROR_MESSAGE);
				} else {
					setError(GENERIC_ERROR_MESSAGE);
				}
			}
		},
	});

	const hbMargined = useHbMargined<HTMLHeadingElement>();

	return (
		<div>
			<h1 className="headerbar" ref={hbMargined.ref}>
				Resend Activation Email
			</h1>
			<div style={{ marginInline: `${hbMargined.margin}px` }}>
				{resendAPISuccess && (
					<p className="banner success-banner">
						An email has been sent to you with a link to activate your account.
					</p>
				)}
				{error && <p className="banner error-banner">{error}</p>}
				<p>
					Please make sure <strong>no-reply@gamersplane.com</strong> is whitelisted on
					your email account. If you do not recieve an email in your inbox, please check
					your spam folder.
				</p>
				<p>
					If you don't recieve an email after trying this form, please{" "}
					<a href="mailto:contact@gamersplane.com">email us</a> and we'll help you out.
					Please try this form at least once.
				</p>
				<form
					className={`auth-form ${styles["resend-activation-form"]}`}
					onSubmit={(e) => {
						e.preventDefault();
						form.handleSubmit();
					}}
				>
					<form.Field
						name="email"
						validators={{
							onBlur: ({ value }) => {
								if (!value) return "Email is required.";
								if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value))
									return "Enter a valid email address.";
								return undefined;
							},
						}}
					>
						{(field) => (
							<>
								<label htmlFor={field.name}>Email</label>
								<div>
									<input
										id={field.name}
										name={field.name}
										type="email"
										value={field.state.value}
										onBlur={field.handleBlur}
										onChange={(e) => field.handleChange(e.target.value)}
										autoComplete="email"
										className={field.state.meta.isValid ? "" : "field-invalid"}
									/>
								</div>
							</>
						)}
					</form.Field>
					<form.Subscribe selector={(state) => state.canSubmit}>
						{(canSubmit) => (
							<div>
								<button type="submit" disabled={!canSubmit} className="skew-btn">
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
