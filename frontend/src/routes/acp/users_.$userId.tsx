import { useMutation, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { createFileRoute, Link, notFound } from "@tanstack/react-router";
import clsx from "clsx";
import { type CSSProperties, type FormEvent, useState } from "react";
import { DateTime } from "#/components/DateTime";
import { Select } from "#/components/Select";
import { requireAcpPermission } from "#/lib/auth-route";
import { NO_PASSWORD_MANAGER_ATTRS } from "#/lib/constants";
import { notFoundOnMissing, requirePositiveId } from "#/lib/not-found-route";
import { pageTitle } from "#/lib/page-title";
import { useHbMargined } from "#/lib/use-hb-margined";
import {
	addModAction,
	invalidateUserModeration,
	MOD_TEXT_MAX,
	type ModAction,
	type ModActionType,
	modActionErrorMessage,
	toggleUserBan,
	userModerationQueryOptions,
} from "#/queries/users";
import styles from "./users_.$userId.module.css";

export const Route = createFileRoute("/acp/users_/$userId")({
	params: {
		parse: (params) => ({ userId: Number(params.userId) }),
		stringify: ({ userId }) => ({ userId: String(userId) }),
	},
	beforeLoad: ({ params }) => {
		requirePositiveId(params.userId);
		if (params.userId === 1) throw notFound();
	},
	loader: async ({ context, params }) => {
		await requireAcpPermission("manage_users")({ context });
		const { user } = await notFoundOnMissing(
			context.queryClient.ensureQueryData(userModerationQueryOptions(params.userId)),
		);
		return { title: `ACP: Moderation: ${user.username}` };
	},
	head: ({ loaderData }) => pageTitle(loaderData?.title),
	component: RouteComponent,
});

const ENTRY_TYPES: { id: "note" | "warning"; label: string }[] = [
	{ id: "note", label: "Note" },
	{ id: "warning", label: "Warning" },
];

const TYPE_LABELS: Record<ModActionType, string> = {
	note: "Note",
	warning: "Warning",
	ban: "Ban",
	unban: "Unban",
};

function BanPanel({
	userId,
	banned,
	bannedBy,
}: {
	userId: number;
	banned: string | null;
	bannedBy: { id: number; username: string } | null;
}) {
	const queryClient = useQueryClient();
	const [reason, setReason] = useState("");
	const [error, setError] = useState<string | null>(null);

	const toggle = useMutation({
		mutationFn: () => toggleUserBan(userId, banned ? undefined : reason.trim()),
		onSuccess: () => {
			setError(null);
			setReason("");
			return invalidateUserModeration(queryClient, userId);
		},
		onError: (e) => setError(modActionErrorMessage(e)),
	});

	const submit = (event: FormEvent) => {
		event.preventDefault();
		toggle.mutate();
	};

	return (
		<section className={styles["status"]}>
			<h3>Status</h3>
			{banned ? (
				<p>
					<strong className={styles["banned"]}>Banned</strong>{" "}
					<DateTime value={banned} /> by{" "}
					{bannedBy ? (
						<Link to="/user/$userId" params={{ userId: bannedBy.id }}>
							{bannedBy.username}
						</Link>
					) : (
						"Unknown"
					)}
				</p>
			) : (
				<p>
					<strong>Active</strong>
				</p>
			)}
			{/* user 1 is the protected system account and can't be banned */}
			{userId !== 1 && (
				<form className={styles["form"]} onSubmit={submit}>
					{error && (
						<div className="error" role="alert">
							{error}
						</div>
					)}
					{!banned && (
						<>
							<label htmlFor="ban-reason">Reason (optional)</label>
							<textarea
								id="ban-reason"
								name="ban_reason"
								autoComplete="off"
								{...NO_PASSWORD_MANAGER_ATTRS}
								value={reason}
								maxLength={MOD_TEXT_MAX}
								rows={3}
								onChange={(event) => setReason(event.target.value)}
							/>
						</>
					)}
					<div>
						<button type="submit" className="skew-btn" disabled={toggle.isPending}>
							{banned ? "Unban" : "Ban"}
						</button>
					</div>
				</form>
			)}
		</section>
	);
}

function AddEntryForm({ userId }: { userId: number }) {
	const queryClient = useQueryClient();
	const [type, setType] = useState<"note" | "warning">("note");
	const [body, setBody] = useState("");
	const [error, setError] = useState<string | null>(null);

	const add = useMutation({
		mutationFn: addModAction,
		onSuccess: () => {
			setError(null);
			setBody("");
			return invalidateUserModeration(queryClient, userId);
		},
		onError: (e) => setError(modActionErrorMessage(e)),
	});

	const submit = (event: FormEvent) => {
		event.preventDefault();
		const trimmed = body.trim();
		if (!trimmed) {
			setError("Write something for the entry.");
			return;
		}
		add.mutate({ userId, type, body: trimmed });
	};

	return (
		<section>
			<h3>Add entry</h3>
			<form className={styles["form"]} onSubmit={submit}>
				{error && (
					<div className="error" role="alert">
						{error}
					</div>
				)}
				<div id="mod-entry-type-label">Type</div>
				<div>
					<Select
						id="mod-entry-type"
						name="mod_entry_type"
						ariaLabelledBy="mod-entry-type-label"
						items={ENTRY_TYPES}
						getId={(option) => option.id}
						getLabel={(option) => option.label}
						selectedId={type}
						onChange={(id) => setType(id as "note" | "warning")}
					/>
				</div>
				<label htmlFor="mod-entry-body">Entry</label>
				<textarea
					id="mod-entry-body"
					name="mod_entry_body"
					autoComplete="off"
					{...NO_PASSWORD_MANAGER_ATTRS}
					value={body}
					maxLength={MOD_TEXT_MAX}
					rows={3}
					onChange={(event) => setBody(event.target.value)}
				/>
				<div>
					<button type="submit" className="skew-btn" disabled={add.isPending}>
						Add entry
					</button>
				</div>
			</form>
		</section>
	);
}

const URL_PATTERN = /(https?:\/\/[^\s<]+)/g;
const TRAILING_PUNCTUATION = /[.,;:!?)\]'"]+$/;

function Linkified({ text }: { text: string }) {
	return text.split(URL_PATTERN).map((part, index) => {
		if (index % 2 === 0) return part;
		const trailing = part.match(TRAILING_PUNCTUATION)?.[0] ?? "";
		const href = part.slice(0, part.length - trailing.length);
		return (
			// biome-ignore lint/suspicious/noArrayIndexKey: parts are positional and never reorder
			<span key={index}>
				<a href={href} target="_blank" rel="noopener noreferrer">
					{href}
				</a>
				{trailing}
			</span>
		);
	});
}

function Entry({ action }: { action: ModAction }) {
	return (
		<article className={styles["entry"]}>
			<header className={styles["entry-header"]}>
				<span className={clsx(styles["badge"], styles[`badge-${action.type}`])}>
					{TYPE_LABELS[action.type]}
				</span>
				<span>
					by{" "}
					<Link to="/user/$userId" params={{ userId: action.actor.id }}>
						{action.actor.username}
					</Link>
				</span>
				<DateTime value={action.createdAt} />
			</header>
			{action.body && (
				<p className={styles["entry-body"]}>
					<Linkified text={action.body} />
				</p>
			)}
		</article>
	);
}

function RouteComponent() {
	const { userId } = Route.useParams();
	const hbMargined = useHbMargined<HTMLHeadingElement>();
	const { data } = useSuspenseQuery(userModerationQueryOptions(userId));
	const { user, actions } = data;

	return (
		<div>
			<h2 className="headerbar" ref={hbMargined.ref}>
				Moderation: {user.username}
			</h2>
			<div
				className="hb-margined"
				style={{ "--hb-margin": `${hbMargined.margin}px` } as CSSProperties}
			>
				<p>
					<Link to="/acp/users">&laquo; Back to users</Link>
				</p>

				<BanPanel userId={user.id} banned={user.banned} bannedBy={user.bannedBy} />
				<AddEntryForm userId={user.id} />

				<section>
					<h3>Log</h3>
					{actions.length === 0 ? (
						<p className={styles["empty"]}>No entries yet.</p>
					) : (
						actions.map((action) => <Entry key={action.id} action={action} />)
					)}
				</section>
			</div>
		</div>
	);
}
