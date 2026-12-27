import logging
from email.headerregistry import Address
from email.message import EmailMessage
from email.utils import formatdate, make_msgid
from enum import StrEnum
from pathlib import Path

import aiosmtplib
from jinja2 import Environment, FileSystemLoader, select_autoescape

from app.configs import configs
from app.helpers.html_to_text import html_to_text

logger = logging.getLogger(__name__)

_APP_DIR = Path(__file__).parent.parent

_env = Environment(
    loader=FileSystemLoader(searchpath=str(_APP_DIR)),
    autoescape=select_autoescape(["html"]),
)


class Unsubscribe(StrEnum):
    """An email type the recipient can turn off. The values are read by the
    profile page, as ``?unsubscribe=`` and in the setting's anchor id."""

    PM = "pm"
    NEW_GAME = "newGame"
    GM = "gm"
    GAME = "game"
    FORUM = "forum"


def unsubscribe_url(unsubscribe: Unsubscribe) -> str:
    return f"{configs.HOST_NAME}/profile?unsubscribe={unsubscribe}#{unsubscribe}-email"


def get_template(
    template_path: str, *, unsubscribe: Unsubscribe | None = None, **kwargs
) -> str:
    template = _env.get_template(template_path)

    output = template.render(
        site_domain=configs.HOST_NAME,
        logos_root=configs.LOGOS_ROOT,
        unsubscribe_url=unsubscribe_url(unsubscribe) if unsubscribe else None,
        **kwargs,
    )
    return output


# SES caps To+Cc+Bcc recipients per message at 50, and each message also has a To address
BCC_BATCH_SIZE = 49


def smtp_settings() -> dict:
    settings: dict = {
        "hostname": configs.EMAIL_HOST,
        "port": configs.EMAIL_PORT,
        "start_tls": configs.EMAIL_START_TLS,
    }
    if configs.EMAIL_USERNAME:
        settings["username"] = configs.EMAIL_USERNAME
        settings["password"] = configs.EMAIL_PASSWORD
    return settings


def _build_message(
    to: str,
    subject: str,
    content: str,
    reply_to: str | None,
    bcc: list[str] | None,
    unsubscribe: Unsubscribe | None = None,
) -> EmailMessage:
    email = EmailMessage()
    email["From"] = Address(
        display_name="Gamers' Plane",
        username="no-reply",
        domain=configs.EMAIL_DOMAIN,
    )
    email["To"] = to
    if bcc:
        # aiosmtplib adds Bcc addresses to the envelope and strips the header
        email["Bcc"] = ", ".join(bcc)
    email["Subject"] = subject
    if reply_to:
        email["Reply-To"] = reply_to
    if unsubscribe:
        # Past 77 characters Python encodes a URL as =?utf-8?q?...?=, which mail
        # clients can't follow
        email["List-Unsubscribe"] = f"<{unsubscribe_url(unsubscribe)}>"
    email["Date"] = formatdate(localtime=False)
    email["Message-ID"] = make_msgid(domain=configs.EMAIL_DOMAIN)
    email.set_content(html_to_text(content))
    email.add_alternative(content, subtype="html")
    return email


async def send_email(
    to: str,
    subject: str,
    content: str,
    *,
    reply_to: str | None = None,
    bcc: list[str] | None = None,
    mass: bool = False,
    unsubscribe: Unsubscribe | None = None,
) -> None:
    """Send an HTML email. Failures are logged and swallowed, never raised.

    `reply_to` is a ready-made header value (e.g. from `email.utils.formataddr`).
    `bcc` addresses are sent in batches of `BCC_BATCH_SIZE`, one message per
    batch. `mass` messages additionally need `MASS_EMAIL_ENABLED`, so
    non-production data can't mail real users."""
    if mass and not (configs.EMAIL_ENABLED and configs.MASS_EMAIL_ENABLED):
        logger.info(
            "Mass email disabled; not sending to %d recipients: %s",
            len(bcc or []) + 1,
            subject,
        )
        return
    if not configs.EMAIL_ENABLED:
        logger.info("Email disabled; not sending to %s: %s\n%s", to, subject, content)
        return

    batches = (
        [bcc[i : i + BCC_BATCH_SIZE] for i in range(0, len(bcc), BCC_BATCH_SIZE)]
        if bcc
        else [None]
    )
    for batch in batches:
        email = _build_message(to, subject, content, reply_to, batch, unsubscribe)
        try:
            await aiosmtplib.send(email, **smtp_settings())
        except (aiosmtplib.SMTPException, OSError):
            logger.exception("Failed to send email to %s: %s", to, subject)
