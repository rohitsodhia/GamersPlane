import logging
import re

import aiosmtplib
import pytest
from aiosmtplib.email import flatten_message

from app.configs import configs
from app.helpers import email as email_module
from app.helpers.email import Unsubscribe, get_template, send_email


@pytest.fixture(autouse=True)
def _enable_email_logger(monkeypatch):
    # Alembic's fileConfig (run by the test DB setup) disables loggers that
    # already existed at import time, which would hide our log records.
    monkeypatch.setattr(email_module.logger, "disabled", False)


@pytest.fixture
def smtp_calls(monkeypatch):
    calls = []

    async def fake_send(message, **kwargs):
        calls.append((message, kwargs))

    monkeypatch.setattr(email_module.aiosmtplib, "send", fake_send)
    return calls


class TestSendEmail:
    async def test_disabled_logs_and_does_not_send(
        self, monkeypatch, smtp_calls, caplog
    ):
        monkeypatch.setattr(configs, "EMAIL_ENABLED", False)

        with caplog.at_level(logging.INFO, logger=email_module.logger.name):
            await send_email("a@example.com", "Hello subj", "<p>body text</p>")

        assert smtp_calls == []
        assert "a@example.com" in caplog.text
        assert "Hello subj" in caplog.text
        assert "<p>body text</p>" in caplog.text

    async def test_enabled_sends_well_formed_message(self, monkeypatch, smtp_calls):
        monkeypatch.setattr(configs, "EMAIL_ENABLED", True)
        monkeypatch.setattr(configs, "EMAIL_HOST", "mailhost")
        monkeypatch.setattr(configs, "EMAIL_PORT", 2525)
        monkeypatch.setattr(configs, "EMAIL_DOMAIN", "example.test")

        await send_email("a@example.com", "Hello subj", "<p>body</p>")

        assert len(smtp_calls) == 1
        message, _ = smtp_calls[0]
        assert message["To"] == "a@example.com"
        assert message["Subject"] == "Hello subj"
        assert message["From"].addresses[0].addr_spec == "no-reply@example.test"
        assert message["From"].addresses[0].display_name == "Gamers' Plane"
        assert message["Date"]
        assert message["Message-ID"].endswith("@example.test>")
        assert message.get_content_type() == "multipart/alternative"
        text, html = message.iter_parts()
        assert text.get_content_type() == "text/plain"
        assert text.get_content() == "body\n"
        assert html.get_content_type() == "text/html"
        assert html.get_content() == "<p>body</p>\n"
        assert message["Reply-To"] is None
        assert message["List-Unsubscribe"] is None

    async def test_unsubscribe_header_survives_serializing(
        self, monkeypatch, smtp_calls
    ):
        monkeypatch.setattr(configs, "EMAIL_ENABLED", True)
        monkeypatch.setattr(configs, "HOST_NAME", "https://v2.gamersplane.com")

        await send_email(
            "a@example.com",
            "Hello subj",
            "<p>body</p>",
            unsubscribe=Unsubscribe.NEW_GAME,
        )

        raw = flatten_message(smtp_calls[0][0])
        headers = raw.split(b"\r\n\r\n")[0]
        # The URL may move to a continuation line, but must not be split or encoded
        assert re.search(
            rb"^List-Unsubscribe:\s+<https://v2\.gamersplane\.com/profile"
            rb"\?unsubscribe=newGame#newGame-email>\r$",
            headers,
            re.MULTILINE,
        )

    async def test_passes_smtp_settings_with_credentials(self, monkeypatch, smtp_calls):
        monkeypatch.setattr(configs, "EMAIL_ENABLED", True)
        monkeypatch.setattr(configs, "EMAIL_HOST", "smtp.example.test")
        monkeypatch.setattr(configs, "EMAIL_PORT", 587)
        monkeypatch.setattr(configs, "EMAIL_START_TLS", True)
        monkeypatch.setattr(configs, "EMAIL_USERNAME", "smtp-user")
        monkeypatch.setattr(configs, "EMAIL_PASSWORD", "smtp-pass")

        await send_email("a@example.com", "Hello subj", "<p>body</p>")

        assert smtp_calls[0][1] == {
            "hostname": "smtp.example.test",
            "port": 587,
            "start_tls": True,
            "username": "smtp-user",
            "password": "smtp-pass",
        }

    async def test_omits_credentials_when_unset(self, monkeypatch, smtp_calls):
        monkeypatch.setattr(configs, "EMAIL_ENABLED", True)
        monkeypatch.setattr(configs, "EMAIL_HOST", "localhost")
        monkeypatch.setattr(configs, "EMAIL_PORT", 1025)
        monkeypatch.setattr(configs, "EMAIL_START_TLS", False)
        monkeypatch.setattr(configs, "EMAIL_USERNAME", None)
        monkeypatch.setattr(configs, "EMAIL_PASSWORD", None)

        await send_email("a@example.com", "Hello subj", "<p>body</p>")

        assert smtp_calls[0][1] == {
            "hostname": "localhost",
            "port": 1025,
            "start_tls": False,
        }

    async def test_reply_to_sets_header(self, monkeypatch, smtp_calls):
        monkeypatch.setattr(configs, "EMAIL_ENABLED", True)

        await send_email(
            "a@example.com",
            "Hello subj",
            "<p>body</p>",
            reply_to='"Visitor, Jr." <visitor@example.org>',
        )

        message, _ = smtp_calls[0]
        reply_to = message["Reply-To"].addresses[0]
        assert reply_to.addr_spec == "visitor@example.org"
        assert reply_to.display_name == "Visitor, Jr."

    @pytest.mark.parametrize(
        "error",
        [aiosmtplib.SMTPException("boom"), ConnectionRefusedError("refused")],
    )
    async def test_send_failure_is_logged_and_swallowed(
        self, monkeypatch, caplog, error
    ):
        monkeypatch.setattr(configs, "EMAIL_ENABLED", True)

        async def failing_send(message, **kwargs):
            raise error

        monkeypatch.setattr(email_module.aiosmtplib, "send", failing_send)

        with caplog.at_level(logging.ERROR, logger=email_module.logger.name):
            await send_email("a@example.com", "Hello subj", "<p>body</p>")

        assert "Failed to send email to a@example.com" in caplog.text

    @pytest.mark.parametrize(
        ("email_enabled", "mass_enabled", "sends"),
        [(False, True, 0), (True, False, 0), (True, True, 1)],
    )
    async def test_mass_requires_both_flags(
        self, monkeypatch, smtp_calls, caplog, email_enabled, mass_enabled, sends
    ):
        monkeypatch.setattr(configs, "EMAIL_ENABLED", email_enabled)
        monkeypatch.setattr(configs, "MASS_EMAIL_ENABLED", mass_enabled)

        with caplog.at_level(logging.INFO, logger=email_module.logger.name):
            await send_email(
                "a@example.com",
                "Mass subj",
                "<p>secret body</p>",
                bcc=["b@example.com"],
                mass=True,
            )

        assert len(smtp_calls) == sends
        if not sends:
            assert "Mass subj" in caplog.text
            assert "secret body" not in caplog.text
            assert "b@example.com" not in caplog.text

    async def test_non_mass_ignores_mass_flag(self, monkeypatch, smtp_calls):
        monkeypatch.setattr(configs, "EMAIL_ENABLED", True)
        monkeypatch.setattr(configs, "MASS_EMAIL_ENABLED", False)

        await send_email("a@example.com", "Hello subj", "<p>body</p>")

        assert len(smtp_calls) == 1

    async def test_bcc_is_sent_in_batches_of_bcc_batch_size(
        self, monkeypatch, smtp_calls
    ):
        monkeypatch.setattr(configs, "EMAIL_ENABLED", True)
        size = email_module.BCC_BATCH_SIZE
        recipients = [f"user{n}@example.com" for n in range(size * 2 + size // 2)]

        await send_email("a@example.com", "Hello subj", "<p>body</p>", bcc=recipients)

        messages = [message for message, _ in smtp_calls]
        batches = [message["Bcc"].split(", ") for message in messages]
        assert [len(batch) for batch in batches] == [size, size, size // 2]
        assert [address for batch in batches for address in batch] == recipients
        assert {message["To"] for message in messages} == {"a@example.com"}
        assert len({message["Message-ID"] for message in messages}) == 3

    async def test_failing_batch_does_not_stop_later_batches(self, monkeypatch, caplog):
        monkeypatch.setattr(configs, "EMAIL_ENABLED", True)
        attempts = []

        async def flaky_send(message, **kwargs):
            attempts.append(message)
            if len(attempts) == 1:
                raise aiosmtplib.SMTPException("boom")

        monkeypatch.setattr(email_module.aiosmtplib, "send", flaky_send)
        recipients = [
            f"user{n}@example.com" for n in range(email_module.BCC_BATCH_SIZE + 1)
        ]

        with caplog.at_level(logging.ERROR, logger=email_module.logger.name):
            await send_email(
                "a@example.com", "Hello subj", "<p>body</p>", bcc=recipients
            )

        assert len(attempts) == 2
        assert "Failed to send email" in caplog.text


class TestGetTemplate:
    def test_autoescapes_injected_values(self):
        output = get_template(
            "auth/templates/activation.html",
            activation_link="http://x/?a=1&b=<script>alert(1)</script>",
        )

        assert "<script>alert(1)</script>" not in output
        assert "&lt;script&gt;" in output
