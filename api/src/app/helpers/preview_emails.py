"""Render or send every outgoing email with sample data, for design review.

The database isn't touched. To write HTML and plain-text files, from `api/`:

    uv run python -m app.helpers.preview_emails [--out-dir DIR]

Open DIR/index.html (default: ./email_previews) in a browser. HOST_NAME and
IMAGES_HOST_NAME come from the environment, else from the nearest .env.

To mail them all to one address, using the EMAIL_* settings of the API
container, from the repo root:

    ./compose.sh -e staging exec api \\
        python -m app.helpers.preview_emails --send-to you@example.com

Add `--only NAME` (such as `activation`) to mail a single one. An unknown name
prints the list.
"""

import argparse
import asyncio
import os
from dataclasses import dataclass
from html import escape
from pathlib import Path
from typing import TYPE_CHECKING

import aiosmtplib
from dotenv import dotenv_values, find_dotenv

if TYPE_CHECKING:
    from app.helpers.email import Unsubscribe


@dataclass(frozen=True)
class PreviewEmail:
    name: str
    subject: str
    template: str
    context: dict
    unsubscribe: "Unsubscribe | None" = None


def _load_local_env() -> None:
    # Must run before app.configs is first imported. Only the URL settings are
    # taken, so the rest of .env (mail credentials included) stays unloaded.
    values = dotenv_values(find_dotenv())
    for key in ("HOST_NAME", "IMAGES_HOST_NAME"):
        if value := values.get(key):
            os.environ.setdefault(key, value)


def build_emails() -> list[PreviewEmail]:
    """Subjects and contexts mirror the send sites in each domain's code."""
    from app.configs import configs
    from app.helpers.email import Unsubscribe

    token = "3f9c2a7e5b1d4c8e9a6f0b2d7c4e1a95"
    reset_link = f"{configs.HOST_NAME}/reset-password?token={token}"
    activation_link = f"{configs.HOST_NAME}/activate?token={token}"

    long_title = (
        "The Sunken Crown of Vael'thar: A Slow-Burn Campaign of Political "
        "Intrigue, Ancient Ruins, and Very Bad Decisions"
    )
    thread_title = "Session 14: Into the Drowned Archive"
    forum_title = "In-Character: The Sunken Crown"

    contact_subject = "I can't get into my old account"
    contact = {
        "name": "Morgan Reyes",
        "email": "morgan.reyes@example.com",
        "subject": contact_subject,
        "message": (
            "Hi there,\n\nI used to play here a few years ago and the password "
            "reset email never arrives. I've checked my spam folder. Could you "
            "take a look?\n\nThanks,\nMorgan"
        ),
    }

    emails = [
        PreviewEmail(
            "activation",
            "Activate your Gamers' Plane account!",
            "auth/templates/activation.html",
            {"username": "DiceGoblin", "activation_link": activation_link},
        ),
        PreviewEmail(
            "password_reset",
            "Password reset for Gamers' Plane",
            "auth/templates/reset_password.html",
            {"reset_link": reset_link},
        ),
        PreviewEmail(
            "contact_logged_in",
            f"Gamers' Plane Contact: {contact_subject}",
            "contact/templates/contact.html",
            {**contact, "user_id": 4821, "username": "DiceGoblin"},
        ),
        PreviewEmail(
            "contact_guest",
            f"Gamers' Plane Contact: {contact_subject}",
            "contact/templates/contact.html",
            {**contact, "user_id": None, "username": "DiceGoblin"},
        ),
    ]

    def notice(
        name: str,
        subject: str,
        *,
        mode: str,
        kind: str,
        trigger: str,
        title: str = thread_title,
    ) -> PreviewEmail:
        return PreviewEmail(
            name,
            subject,
            "forum_subscriptions/templates/subscription_notice.html",
            {
                "mode": mode,
                "kind": kind,
                "trigger": trigger,
                "headline": "Forum Update"
                if mode != "all" and kind == "forum"
                else "Thread Update",
                "actor": "DiceGoblin" if mode == "all" else "",
                "thread_id": 1532,
                "thread_title": title,
                "forum_id": 87,
                "forum_title": forum_title,
                "post_id": 90417,
            },
            Unsubscribe.FORUM,
        )

    emails += [
        notice(
            "subscription_all_new_thread",
            f"New thread in {forum_title}: {long_title}",
            mode="all",
            kind="forum",
            trigger="new_thread",
            title=long_title,
        ),
        notice(
            "subscription_all_reply",
            f'New post in "{thread_title}"',
            mode="all",
            kind="thread",
            trigger="new_post",
        ),
        notice(
            "subscription_all_edit",
            f'Post edited in "{thread_title}"',
            mode="all",
            kind="thread",
            trigger="edit",
        ),
        notice(
            "subscription_summary_thread",
            f'New activity in the thread "{thread_title}"',
            mode="new content",
            kind="thread",
            trigger="new_post",
        ),
        notice(
            "subscription_summary_forum_new_thread",
            f"New activity in the {forum_title} forum",
            mode="new content",
            kind="forum",
            trigger="new_thread",
        ),
        notice(
            "subscription_summary_forum_reply",
            f"New activity in the {forum_title} forum",
            mode="new content",
            kind="forum",
            trigger="new_post",
        ),
    ]

    game = {
        "game_id": 2041,
        "system_id": "dnd5",
        "system_name": "Dungeons & Dragons 5th Edition",
    }
    activity_template = "games/templates/game_activity.html"

    def activity(
        name: str,
        subject: str,
        *,
        title: str,
        message: str,
        preference_label: str,
        unsubscribe: Unsubscribe,
    ) -> PreviewEmail:
        return PreviewEmail(
            name,
            f"[{title}] {subject}",
            activity_template,
            {
                **game,
                "title": title,
                "has_logo": True,
                "headline": subject,
                "message": message,
                "preference_label": preference_label,
                "inviter_username": "",
            },
            unsubscribe,
        )

    emails += [
        activity(
            "game_activity_member",
            "New application",
            title=long_title,
            message="DiceGoblin has applied to join this game.",
            preference_label="Receive GM emails?",
            unsubscribe=Unsubscribe.GM,
        ),
        activity(
            "game_activity_former",
            "You're no longer a GM",
            title="Curse of the Amber Coast",
            message="MorganR removed you as a GM of this game.",
            preference_label="Receive game emails?",
            unsubscribe=Unsubscribe.GAME,
        ),
    ]

    for name, has_logo in (("game_invite_logo", True), ("game_invite_no_logo", False)):
        emails.append(
            PreviewEmail(
                name,
                "[Curse of the Amber Coast] Game invite",
                "games/templates/game_invite.html",
                {
                    **game,
                    "title": "Curse of the Amber Coast",
                    "has_logo": has_logo,
                    "headline": "You're invited!",
                    "message": "",
                    "preference_label": "Receive game emails?",
                    "inviter_username": "MorganR",
                },
                Unsubscribe.GAME,
            )
        )

    for name, has_logo, title in (
        ("new_game_logo", True, long_title),
        ("new_game_no_logo", False, "Curse of the Amber Coast"),
    ):
        emails.append(
            PreviewEmail(
                name,
                f"New {game['system_name']} Game: {title}",
                "games/templates/new_game.html",
                {
                    **game,
                    "title": title,
                    "has_logo": has_logo,
                    "num_players": 5,
                    "gm_id": 312,
                    "gm_username": "MorganR",
                },
                Unsubscribe.NEW_GAME,
            )
        )

    for name, preview in (
        (
            "pm_with_preview",
            "Hey! I looked over your character sheet and the backstory is great. "
            "One question before I approve it: did your ranger leave the Warden "
            "order on good terms, or is someone going to come looking? I'd love "
            "to use that as a hook in the second act if you're up for it…",
        ),
        ("pm_without_preview", ""),
    ):
        emails.append(
            PreviewEmail(
                name,
                "New message from MorganR",
                "pms/templates/pm_received.html",
                {
                    "pm_id": 7730,
                    "sender_username": "MorganR",
                    "title": "About your character application",
                    "preview": preview,
                    "headline": "New message",
                    "preference_label": "Receive PM emails?",
                },
                Unsubscribe.PM,
            )
        )

    return emails


def render_previews(out_dir: Path) -> list[PreviewEmail]:
    from app.helpers.email import get_template
    from app.helpers.html_to_text import html_to_text

    out_dir.mkdir(parents=True, exist_ok=True)
    emails = build_emails()
    rows = []
    for email in emails:
        content = get_template(
            email.template, unsubscribe=email.unsubscribe, **email.context
        )
        (out_dir / f"{email.name}.html").write_text(content, encoding="utf-8")
        (out_dir / f"{email.name}.txt").write_text(
            html_to_text(content), encoding="utf-8"
        )
        rows.append(
            f'<li><a href="{email.name}.html">{email.name}</a> '
            f'(<a href="{email.name}.txt">text</a>): {escape(email.subject)}</li>'
        )
    index = (
        '<!DOCTYPE html>\n<html lang="en">\n<head>\n<meta charset="utf-8">\n'
        "<title>Email previews</title>\n</head>\n<body>\n<h1>Email previews</h1>\n"
        "<ul>\n" + "\n".join(rows) + "\n</ul>\n</body>\n</html>\n"
    )
    (out_dir / "index.html").write_text(index, encoding="utf-8")
    return emails


async def send_previews(to: str, only: str | None = None) -> int:
    """Mail the sample emails to ``to`` and no one else. SMTP errors are raised,
    unlike ``send_email``, which only logs them."""
    from app.configs import configs
    from app.helpers.email import _build_message, get_template, smtp_settings

    if not configs.EMAIL_ENABLED:
        raise SystemExit("EMAIL_ENABLED is off; nothing sent.")

    emails = build_emails()
    if only:
        names = [email.name for email in emails]
        if only not in names:
            raise SystemExit(f"No email named {only!r}. Names: {', '.join(names)}")
        emails = [email for email in emails if email.name == only]
    for email in emails:
        content = get_template(
            email.template, unsubscribe=email.unsubscribe, **email.context
        )
        message = _build_message(
            to,
            email.subject,
            content,
            reply_to=None,
            bcc=None,
            unsubscribe=email.unsubscribe,
        )
        await aiosmtplib.send(message, **smtp_settings())
        print(f"Sent {email.name}: {email.subject}")
        # Mail providers cap the send rate, SES sandbox at one a second
        await asyncio.sleep(1)
    return len(emails)


def main() -> None:
    parser = argparse.ArgumentParser(description="Render or send sample emails.")
    parser.add_argument("--out-dir", type=Path, default=Path("email_previews"))
    parser.add_argument(
        "--send-to", metavar="ADDRESS", help="mail the samples instead of writing files"
    )
    parser.add_argument(
        "--only", metavar="NAME", help="with --send-to, mail just this sample"
    )
    args = parser.parse_args()
    if args.only and not args.send_to:
        parser.error("--only needs --send-to")

    _load_local_env()
    if args.send_to:
        count = asyncio.run(send_previews(args.send_to, args.only))
        print(f"Sent {count} emails to {args.send_to}")
        return
    emails = render_previews(args.out_dir)
    print(f"Rendered {len(emails)} emails to {args.out_dir.resolve() / 'index.html'}")


if __name__ == "__main__":
    main()
