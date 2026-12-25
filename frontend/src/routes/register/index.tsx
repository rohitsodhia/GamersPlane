import { useForm } from "@tanstack/react-form";
import { useMutation } from "@tanstack/react-query";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import clsx from "clsx";
import { type CSSProperties, useRef, useState } from "react";
import {
	TURNSTILE_ENABLED,
	Turnstile,
	type TurnstileHandle,
} from "#/components/Turnstile";
import { ApiError } from "#/lib/api";
import { pageTitle } from "#/lib/page-title";
import { useHbMargined } from "#/lib/use-hb-margined";
import { register } from "#/queries/register";
import styles from "./index.module.css";

export const Route = createFileRoute("/register/")({
	head: () => pageTitle("Create an Account"),
	component: Register,
});

const USERNAME_MIN = 4;
const USERNAME_MAX = 24;

function validateUsername(value: string) {
	if (value.length < USERNAME_MIN)
		return `Username must be at least ${USERNAME_MIN} characters.`;
	if (value.length > USERNAME_MAX)
		return `Username must be ${USERNAME_MAX} characters or fewer.`;
	// Mirrors the API's rule in auth/schemas.py
	if (!/^[A-Za-z0-9][A-Za-z0-9_.]*$/.test(value))
		return "Usernames must start with a letter or number, and can only use letters, numbers, underscores, and periods.";
	return undefined;
}

function FieldError({ message }: { message: string | undefined }) {
	if (!message) return null;
	return <>{message}</>;
}

function Register() {
	const navigate = useNavigate();
	const mutation = useMutation({ mutationFn: register });
	const [registrationAPIErrors, setRegistrationAPIErrors] = useState<string[]>([]);
	const [turnstileToken, setTurnstileToken] = useState<string | null>(null);
	const turnstileRef = useRef<TurnstileHandle>(null);

	const form = useForm({
		defaultValues: {
			username: "",
			email: "",
			password: "",
			confirmPassword: "",
		},
		onSubmit: async ({ value }) => {
			setRegistrationAPIErrors([]);
			try {
				const data = await mutation.mutateAsync({
					username: value.username,
					email: value.email,
					password: value.password,
					turnstile_token: turnstileToken,
				});

				if (data.registered) {
					navigate({ to: "/register/success" });
				}
			} catch (exception) {
				turnstileRef.current?.reset();
				if (exception instanceof ApiError) {
					setRegistrationAPIErrors(exception.errors.map((e) => e.detail));
				}
			}
		},
	});

	const hbMargined = useHbMargined<HTMLHeadingElement>();

	return (
		<div>
			<h1 className="headerbar" ref={hbMargined.ref}>
				Create an Account
			</h1>
			<div
				className="hb-margined"
				style={{ "--hb-margin": `${hbMargined.margin}px` } as CSSProperties}
			>
				{registrationAPIErrors.length > 0 && (
					<div className="banner error-banner">
						<ul>
							{registrationAPIErrors.map((error) => (
								<li key={error}>{error}</li>
							))}
						</ul>
					</div>
				)}
				<p>
					If you've previously registered but never received your activation mail, try{" "}
					<Link to="/register/resend">resending your activation email</Link>.
				</p>
			</div>
			<form
				className={`auth-form ${styles["register-form"]}`}
				onSubmit={(e) => {
					e.preventDefault();
					form.handleSubmit();
				}}
			>
				<form.Field
					name="username"
					validators={{
						onBlur: ({ value }) => validateUsername(value),
						onSubmit: ({ value }) => validateUsername(value),
					}}
				>
					{(field) => (
						<>
							<label htmlFor={field.name}>Username</label>
							<div>
								<input
									id={field.name}
									name={field.name}
									type="text"
									maxLength={USERNAME_MAX}
									value={field.state.value}
									onBlur={field.handleBlur}
									onChange={(e) => field.handleChange(e.target.value)}
									autoComplete="username"
									className={field.state.meta.isValid ? "" : "field-invalid"}
								/>
								{field.state.meta.errors.length ? (
									<p
										className={clsx(styles["field-message"], styles["field-error"])}
										role="alert"
									>
										{field.state.meta.errors[0]}
									</p>
								) : (
									<p className={styles["field-message"]}>
										{USERNAME_MIN} to {USERNAME_MAX} letters, numbers, underscores, or
										periods, starting with a letter or number.
									</p>
								)}
							</div>
						</>
					)}
				</form.Field>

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
								<p className={styles["field-message"]}>
									<FieldError message={field.state.meta.errors[0]} />
								</p>
							</div>
						</>
					)}
				</form.Field>

				<form.Field
					name="password"
					validators={{
						onBlur: ({ value }) => {
							if (value.length < 8) return "Password must be at least 8 characters.";
							return undefined;
						},
					}}
				>
					{(field) => (
						<>
							<label htmlFor={field.name}>Password</label>
							<div>
								<input
									id={field.name}
									name={field.name}
									type="password"
									value={field.state.value}
									onBlur={field.handleBlur}
									onChange={(e) => field.handleChange(e.target.value)}
									autoComplete="new-password"
									className={field.state.meta.isValid ? "" : "field-invalid"}
								/>
								<p
									className={clsx(
										styles["field-message"],
										field.state.meta.errors.length ? styles["field-error"] : "",
									)}
								>
									Password must be at least 8 characters.
								</p>
							</div>
						</>
					)}
				</form.Field>

				<form.Field
					name="confirmPassword"
					validators={{
						onBlur: ({ value, fieldApi }) => {
							const password = fieldApi.form.getFieldValue("password");
							if (value && password && value !== password)
								return "Passwords do not match.";
							return undefined;
						},
					}}
				>
					{(field) => (
						<>
							<label htmlFor={field.name}>Confirm Password</label>
							<div>
								<input
									id={field.name}
									name={field.name}
									type="password"
									value={field.state.value}
									onBlur={field.handleBlur}
									onChange={(e) => field.handleChange(e.target.value)}
									autoComplete="new-password"
									className={field.state.meta.isValid ? "" : "field-invalid"}
								/>
								<p className={styles["field-message"]}>
									<FieldError message={field.state.meta.errors[0]} />
								</p>
							</div>
						</>
					)}
				</form.Field>

				<div className={styles["captcha-wrapper"]}>
					<Turnstile action="register" onToken={setTurnstileToken} ref={turnstileRef} />
				</div>

				<form.Subscribe selector={(state) => state.canSubmit}>
					{(canSubmit) => (
						<div>
							<button
								type="submit"
								disabled={!canSubmit || (TURNSTILE_ENABLED && !turnstileToken)}
								className="skew-btn"
							>
								Register
							</button>
						</div>
					)}
				</form.Subscribe>
			</form>
		</div>
	);
}
