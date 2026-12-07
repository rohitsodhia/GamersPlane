import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { Button } from "react-aria-components";
import {
	dismissNotification,
	markNotificationRead,
	type Notification,
} from "#/queries/me";
import styles from "./NotificationEntry.module.css";
import { notificationPlainText, notificationSegments } from "./notificationText";

/**
 * Render as the only content of the row's `<li>`: a link plus a sibling dismiss
 * button (never inside the `<a>`); the parent's flex styles lay out the row.
 * Marking read runs in the background so a failure never delays navigation (the
 * bell just refetches). Dismissing is permanent, so its failure is shown. The
 * dismiss button carries `data-keep-open` so the bell's popover stays open.
 */
export function NotificationEntry({ item }: { item: Notification }) {
	const queryClient = useQueryClient();
	const invalidate = () =>
		queryClient.invalidateQueries({ queryKey: ["me", "notifications"] });
	const markRead = useMutation({
		mutationFn: markNotificationRead,
		onSettled: invalidate,
	});
	const dismiss = useMutation({
		mutationFn: dismissNotification,
		onSettled: invalidate,
	});

	const className = item.read ? undefined : styles["unread"];
	const onClick = () => {
		if (!item.read) markRead.mutate(item.eventId);
	};
	const content = notificationSegments(item).map((segment, index) => {
		const key = `${index}-${segment.text}`;
		if (segment.style === "strong") return <strong key={key}>{segment.text}</strong>;
		if (segment.style === "em") return <em key={key}>{segment.text}</em>;
		return <span key={key}>{segment.text}</span>;
	});

	return (
		<>
			{item.type === "mention" ? (
				<Link
					to="/forums/thread/$threadId"
					params={{ threadId: item.threadId }}
					search={{ p: item.postId }}
					className={className}
					onClick={onClick}
				>
					{content}
				</Link>
			) : (
				<Link
					to="/games/$gameId"
					params={{ gameId: item.gameId }}
					className={className}
					onClick={onClick}
				>
					{content}
				</Link>
			)}
			<Button
				className={styles["dismiss"]}
				data-keep-open
				aria-label={`Dismiss: ${notificationPlainText(item)}`}
				isDisabled={dismiss.isPending}
				onPress={() => dismiss.mutate(item.eventId)}
			>
				<span aria-hidden="true">×</span>
			</Button>
			{dismiss.isError && (
				<div className={`error ${styles["dismiss-error"]}`} role="alert">
					Couldn't dismiss that notification. Please try again.
				</div>
			)}
		</>
	);
}
