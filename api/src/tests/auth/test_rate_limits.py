import pytest

from app.auth.routes import (
    EMAIL_REQUESTS_MAX_PER_ADDRESS,
    EMAIL_REQUESTS_MAX_PER_IP,
    LOGIN_FAILURES_PER_ACCOUNT,
    LOGIN_FAILURES_PER_IP,
    REGISTER_MAX_PER_IP,
)
from tests.factories import ActivatedUserFactory


def from_ip(ip):
    return {"X-Forwarded-For": ip}


def assert_rate_limited(response):
    assert response.status_code == 429
    assert response.json()["errors"][0]["code"] == "rate_limited"


class TestRegisterRateLimit:
    async def test_limited_ip_gets_429_before_cloudflare_or_any_work(
        self, client, site_root_forum, cloudflare
    ):
        cloudflare.passes("register")
        payload = {
            "email": "newuser@example.com",
            "username": "newuser",
            "password": "ValidPass1!",
            "turnstile_token": "tok",
        }
        for _ in range(REGISTER_MAX_PER_IP):
            await client.post("/auth/register", json=payload)

        response = await client.post("/auth/register", json=payload)

        assert_rate_limited(response)
        assert len(cloudflare.requests) == REGISTER_MAX_PER_IP


EMAIL_REQUEST_PATHS = ["/auth/resendActivation", "/auth/password_reset"]


@pytest.mark.parametrize("path", EMAIL_REQUEST_PATHS)
class TestEmailRequestRateLimits:
    async def test_per_email_limit_trips_across_ips_and_ignores_case(
        self, client, path
    ):
        for n in range(EMAIL_REQUESTS_MAX_PER_ADDRESS):
            response = await client.post(
                path, json={"email": "Pat@Example.com "}, headers=from_ip(f"1.1.1.{n}")
            )
            assert response.status_code == 200

        response = await client.post(
            path, json={"email": "pat@example.com"}, headers=from_ip("2.2.2.2")
        )

        assert_rate_limited(response)

    async def test_per_ip_limit_trips_across_emails(self, client, path):
        for n in range(EMAIL_REQUESTS_MAX_PER_IP):
            response = await client.post(
                path, json={"email": f"user{n}@example.com"}, headers=from_ip("1.1.1.1")
            )
            assert response.status_code == 200

        response = await client.post(
            path, json={"email": "fresh@example.com"}, headers=from_ip("1.1.1.1")
        )

        assert_rate_limited(response)


async def test_limited_response_is_the_same_for_known_and_unknown_emails(
    client, create
):
    path = "/auth/password_reset"
    known = await create(ActivatedUserFactory)
    for _ in range(EMAIL_REQUESTS_MAX_PER_ADDRESS):
        await client.post(path, json={"email": known.email})
        await client.post(path, json={"email": "nobody@example.com"})

    responses = [
        await client.post(path, json={"email": email})
        for email in (known.email, "nobody@example.com")
    ]

    assert responses[0].status_code == responses[1].status_code == 429
    assert responses[0].json() == responses[1].json()


class TestLoginRateLimit:
    PASSWORD = "ValidPass1!"

    async def login(self, client, identifier, password=None, ip="1.1.1.1"):
        return await client.post(
            "/auth/login",
            json={"identifier": identifier, "password": password or self.PASSWORD},
            headers=from_ip(ip),
        )

    async def fail_login(self, client, identifier, count, ip="1.1.1.1"):
        for _ in range(count):
            response = await self.login(client, identifier, "WrongPass1!", ip)
            assert response.status_code == 404

    async def test_account_locks_after_failures_and_skips_the_password_check(
        self, client, create, monkeypatch
    ):
        user = await create(
            ActivatedUserFactory, username="target", password=self.PASSWORD
        )
        await self.fail_login(client, "Target ", LOGIN_FAILURES_PER_ACCOUNT)
        checked = []
        monkeypatch.setattr(
            type(user), "check_pass", lambda self, password: checked.append(1)
        )

        response = await self.login(client, "target", ip="9.9.9.9")

        assert_rate_limited(response)
        assert checked == []

    async def test_success_clears_the_account_counter(self, client, create):
        await create(ActivatedUserFactory, username="target", password=self.PASSWORD)
        await self.fail_login(client, "target", LOGIN_FAILURES_PER_ACCOUNT - 1)
        assert (await self.login(client, "target")).status_code == 200

        await self.fail_login(client, "target", LOGIN_FAILURES_PER_ACCOUNT - 1)

        assert (await self.login(client, "target")).status_code == 200

    async def test_success_does_not_clear_the_ip_counter(self, client, create):
        await create(ActivatedUserFactory, username="target", password=self.PASSWORD)
        for n in range(LOGIN_FAILURES_PER_IP - 1):
            await self.fail_login(client, f"user{n}", 1)
        assert (await self.login(client, "target")).status_code == 200
        await self.fail_login(client, "last", 1)

        assert_rate_limited(await self.login(client, "target"))

    async def test_ip_locks_across_different_usernames(self, client):
        for n in range(LOGIN_FAILURES_PER_IP):
            await self.fail_login(client, f"user{n}", 1)

        assert_rate_limited(await self.login(client, "fresh"))
        assert (await self.login(client, "fresh", ip="2.2.2.2")).status_code == 404
