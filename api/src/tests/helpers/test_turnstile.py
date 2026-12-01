import httpx
import pytest

from app.configs import configs
from app.helpers.turnstile import verify_turnstile


class TestVerifyTurnstile:
    async def test_success_posts_secret_token_and_ip(self, cloudflare):
        cloudflare.passes("register")

        assert await verify_turnstile("tok", "register", "9.9.9.9") is True

        assert cloudflare.form == {
            "secret": "test-secret",
            "response": "tok",
            "remoteip": "9.9.9.9",
        }

    async def test_remote_ip_is_optional(self, cloudflare):
        cloudflare.passes("register")

        assert await verify_turnstile("tok", "register", None) is True

        assert "remoteip" not in cloudflare.form

    async def test_success_false_is_rejected(self, cloudflare):
        cloudflare.content = {
            "success": False,
            "action": "register",
            "error-codes": ["invalid-input-response"],
        }

        assert await verify_turnstile("tok", "register", None) is False

    async def test_wrong_action_is_rejected(self, cloudflare):
        cloudflare.passes("contact")

        assert await verify_turnstile("tok", "register", None) is False

    @pytest.mark.parametrize(
        "content",
        [
            pytest.param({"success": True}, id="no_action"),
            pytest.param({"success": "true", "action": "register"}, id="truthy_string"),
            pytest.param(["success"], id="not_an_object"),
            pytest.param(b"<html>oops</html>", id="not_json"),
        ],
    )
    async def test_malformed_response_is_rejected(self, cloudflare, content):
        cloudflare.content = content

        assert await verify_turnstile("tok", "register", None) is False

    async def test_non_200_is_rejected_even_with_success_body(self, cloudflare):
        cloudflare.passes("register")
        cloudflare.status_code = 500

        assert await verify_turnstile("tok", "register", None) is False

    @pytest.mark.parametrize(
        "error",
        [
            pytest.param(httpx.ConnectError("down"), id="network"),
            pytest.param(httpx.ReadTimeout("slow"), id="timeout"),
        ],
    )
    async def test_transport_failure_fails_closed(self, cloudflare, error):
        cloudflare.error = error

        assert await verify_turnstile("tok", "register", None) is False

    @pytest.mark.parametrize("token", [None, ""])
    async def test_missing_token_is_rejected_without_calling_cloudflare(
        self, cloudflare, token
    ):
        cloudflare.passes("register")

        assert await verify_turnstile(token, "register", None) is False

        assert cloudflare.requests == []


class TestEmptySecret:
    async def test_skipped_in_dev(self, monkeypatch):
        monkeypatch.setattr(configs, "ENVIRONMENT", "dev")

        assert await verify_turnstile(None, "register", None) is True

    async def test_rejected_outside_dev(self, monkeypatch):
        monkeypatch.setattr(configs, "ENVIRONMENT", "staging")

        assert await verify_turnstile("tok", "register", None) is False
