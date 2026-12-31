import { useForm } from "@tanstack/react-form";
import { useMutation, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { type CSSProperties, type FormEvent, useState } from "react";
import { ComboBox } from "#/components/ComboBox";
import { ConfirmDialog } from "#/components/ConfirmDialog";
import { requireAcpPermission } from "#/lib/auth-route";
import { pageTitle } from "#/lib/page-title";
import { useHbMargined } from "#/lib/use-hb-margined";
import {
	AUTOCOMPLETE_ACP_KEY,
	autocompleteErrorMessage,
	createTermList,
	deleteListMessage,
	deleteTermList,
	LIST_KEY_MAX,
	LIST_KEY_PATTERN,
	LIST_LABEL_MAX,
	type TermList,
	termListsQueryOptions,
	updateTermList,
} from "#/queries/autocomplete-acp";
import { systemsQueryOptions } from "#/queries/systems";
import styles from "./autocomplete.module.css";

export const Route = createFileRoute("/acp/autocomplete/lists")({
	head: () => pageTitle("ACP: Autocomplete lists"),
	loader: async ({ context }) => {
		await requireAcpPermission("manage_autocomplete")({ context });
		await Promise.all([
			context.queryClient.ensureQueryData(termListsQueryOptions),
			context.queryClient.ensureQueryData(systemsQueryOptions({ basic: true })),
		]);
	},
	component: RouteComponent,
});

const labelError = (label: string) => (label.trim() ? undefined : "Label is required.");

const keyError = (key: string) =>
	LIST_KEY_PATTERN.test(key)
		? undefined
		: `Key must be up to ${LIST_KEY_MAX} lowercase letters, digits, and underscores, starting with a letter.`;

function FieldError({ errors }: { errors: unknown[] }) {
	const message = errors.find((error) => typeof error === "string");
	if (!message) return null;
	return (
		<div className={styles["error"]} role="alert">
			{message as string}
		</div>
	);
}

function CreateList() {
	const queryClient = useQueryClient();
	const { data: allSystems } = useSuspenseQuery(systemsQueryOptions({ basic: true }));
	const systems = allSystems.filter((system) => system.id !== "custom");
	const [apiError, setApiError] = useState<string | null>(null);
	const create = useMutation({ mutationFn: createTermList });

	const form = useForm({
		defaultValues: { system_id: "", key: "", label: "" },
		onSubmit: async ({ value, formApi }) => {
			setApiError(null);
			try {
				await create.mutateAsync({ ...value, label: value.label.trim() });
			} catch (error) {
				setApiError(autocompleteErrorMessage(error));
				return;
			}
			formApi.reset({ system_id: value.system_id, key: "", label: "" });
			await queryClient.invalidateQueries({ queryKey: AUTOCOMPLETE_ACP_KEY });
		},
	});

	return (
		<section className={styles["section"]}>
			<h3>Create a list</h3>
			<form
				className={styles["form"]}
				onSubmit={(e) => {
					e.preventDefault();
					form.handleSubmit();
				}}
			>
				<form.Field
					name="system_id"
					validators={{
						onSubmit: ({ value }) => (value ? undefined : "Choose a system."),
					}}
				>
					{(field) => (
						<div className={styles["field"]}>
							<label htmlFor="list-system">System</label>
							<ComboBox
								id="list-system"
								name="autocomplete_list_system"
								items={systems}
								getId={(system) => system.id}
								getLabel={(system) => system.name}
								selectedId={field.state.value || null}
								onChange={(id) => field.handleChange(id ?? "")}
							/>
							<FieldError errors={field.state.meta.errors} />
						</div>
					)}
				</form.Field>
				<form.Field
					name="key"
					validators={{
						onBlur: ({ value }) => keyError(value),
						onSubmit: ({ value }) => keyError(value),
					}}
				>
					{(field) => (
						<div className={styles["field"]}>
							<label htmlFor="list-key">Key</label>
							<input
								id="list-key"
								type="text"
								name="autocomplete_list_key"
								autoComplete="off"
								maxLength={LIST_KEY_MAX}
								aria-describedby="list-key-hint"
								value={field.state.value}
								onBlur={field.handleBlur}
								onChange={(e) => field.handleChange(e.target.value)}
							/>
							<p id="list-key-hint" className={styles["hint"]}>
								Templates refer to the list by its key, so it can't be changed later.
							</p>
							<FieldError errors={field.state.meta.errors} />
						</div>
					)}
				</form.Field>
				<form.Field
					name="label"
					validators={{
						onBlur: ({ value }) => labelError(value),
						onSubmit: ({ value }) => labelError(value),
					}}
				>
					{(field) => (
						<div className={styles["field"]}>
							<label htmlFor="list-label">Label</label>
							<input
								id="list-label"
								type="text"
								name="autocomplete_list_label"
								autoComplete="off"
								maxLength={LIST_LABEL_MAX}
								value={field.state.value}
								onBlur={field.handleBlur}
								onChange={(e) => field.handleChange(e.target.value)}
							/>
							<FieldError errors={field.state.meta.errors} />
						</div>
					)}
				</form.Field>
				{apiError && (
					<div className={styles["error"]} role="alert">
						{apiError}
					</div>
				)}
				<form.Subscribe selector={(state) => state.isSubmitting}>
					{(isSubmitting) => (
						<button type="submit" className="skew-btn" disabled={isSubmitting}>
							Create list
						</button>
					)}
				</form.Subscribe>
			</form>
		</section>
	);
}

function ListRow({ list }: { list: TermList }) {
	const queryClient = useQueryClient();
	const [editing, setEditing] = useState(false);
	const [label, setLabel] = useState(list.label);
	const [error, setError] = useState<string | null>(null);
	const [confirmingDelete, setConfirmingDelete] = useState(false);

	const refetch = () =>
		queryClient.invalidateQueries({ queryKey: AUTOCOMPLETE_ACP_KEY });

	const update = useMutation({
		mutationFn: updateTermList,
		onSuccess: async () => {
			await refetch();
			setEditing(false);
		},
		onError: (e) => setError(autocompleteErrorMessage(e)),
	});
	const remove = useMutation({
		mutationFn: deleteTermList,
		onSuccess: refetch,
		onError: (e) => setError(autocompleteErrorMessage(e)),
	});

	const submit = (event: FormEvent) => {
		event.preventDefault();
		const problem = labelError(label);
		setError(problem ?? null);
		if (!problem) update.mutate({ id: list.id, label: label.trim() });
	};

	return (
		<li className={styles["row"]}>
			{editing ? (
				<form className={styles["edit-form"]} onSubmit={submit}>
					<input
						type="text"
						name="autocomplete_list_new_label"
						aria-label={`New label for ${list.label}`}
						autoComplete="off"
						maxLength={LIST_LABEL_MAX}
						value={label}
						// biome-ignore lint/a11y/noAutofocus: the Edit button it replaces had focus
						autoFocus
						onChange={(e) => setLabel(e.target.value)}
						onBlur={() => {
							const problem = labelError(label);
							if (problem) setError(problem);
						}}
					/>
					<div className={styles["actions"]}>
						<button type="submit" className="skew-btn" disabled={update.isPending}>
							Save
						</button>
						<button
							type="button"
							className="skew-btn"
							disabled={update.isPending}
							onClick={() => {
								setEditing(false);
								setError(null);
							}}
						>
							Cancel
						</button>
					</div>
				</form>
			) : (
				<>
					<div className={styles["summary"]}>
						<span className={styles["name"]}>{list.label}</span>
						<code>{list.key}</code>
						<span className={styles["meta"]}>
							{list.pending_count} pending, {list.approved_count} approved, and{" "}
							{list.rejected_count} rejected
						</span>
					</div>
					<div className={styles["actions"]}>
						<button
							type="button"
							className="skew-btn"
							onClick={() => {
								setLabel(list.label);
								setError(null);
								setEditing(true);
							}}
						>
							Edit
						</button>
						<button
							type="button"
							className="skew-btn"
							disabled={remove.isPending}
							onClick={() => setConfirmingDelete(true)}
						>
							Delete
						</button>
					</div>
				</>
			)}
			{error && (
				<div className={styles["error"]} role="alert">
					{error}
				</div>
			)}
			<ConfirmDialog
				isOpen={confirmingDelete}
				onOpenChange={setConfirmingDelete}
				message={deleteListMessage(list)}
				onConfirm={() => {
					setError(null);
					remove.mutate(list.id);
				}}
			/>
		</li>
	);
}

function RouteComponent() {
	const hbMargined = useHbMargined<HTMLHeadingElement>();
	const { data: lists } = useSuspenseQuery(termListsQueryOptions);
	const bySystem = new Map<string, TermList[]>();
	for (const list of lists) {
		bySystem.set(list.system_id, [...(bySystem.get(list.system_id) ?? []), list]);
	}

	return (
		<div className={styles["page"]}>
			<h2 className="headerbar" ref={hbMargined.ref}>
				Autocomplete lists
			</h2>
			<div
				className="hb-margined"
				style={{ "--hb-margin": `${hbMargined.margin}px` } as CSSProperties}
			>
				<Link to="/acp/autocomplete" className={styles["page-link"]}>
					Back to terms
				</Link>
				{lists.length === 0 && (
					<p className={styles["empty"]}>
						There are no lists yet. Create one below, then templates for its system can
						use it.
					</p>
				)}
				{[...bySystem].map(([systemId, systemLists]) => (
					<section key={systemId} className={styles["system"]}>
						<h3>{systemLists[0].system_name}</h3>
						<ul className={styles["list"]}>
							{systemLists.map((list) => (
								<ListRow key={list.id} list={list} />
							))}
						</ul>
					</section>
				))}
				<CreateList />
			</div>
		</div>
	);
}
