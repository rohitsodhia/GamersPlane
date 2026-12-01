import logging

import httpx
from fastapi import status

from app.configs import configs
from app.helpers.functions import error_response
from app.schemas import ErrorItem

logger = logging.getLogger(__name__)

SITEVERIFY_URL = "https://challenges.cloudflare.com/turnstile/v0/siteverify"
SITEVERIFY_TIMEOUT_SECONDS = 10


async def verify_turnstile(
    token: str | None, action: str, remote_ip: str | None
) -> bool:
    """Check a Turnstile token with Cloudflare. Fails closed on any error.

    An empty secret skips the check only in dev, so a missing key in staging or
    prod rejects everything instead of silently disabling the captcha.
    """
    if not configs.TURNSTILE_SECRET_KEY:
        if configs.ENVIRONMENT == "dev":
            return True
        logger.error("TURNSTILE_SECRET_KEY is not set; rejecting %s submission", action)
        return False

    if not token:
        return False

    data = {"secret": configs.TURNSTILE_SECRET_KEY, "response": token}
    if remote_ip:
        data["remoteip"] = remote_ip

    try:
        async with httpx.AsyncClient(timeout=SITEVERIFY_TIMEOUT_SECONDS) as client:
            response = await client.post(SITEVERIFY_URL, data=data)
        if response.status_code != status.HTTP_200_OK:
            return False
        result = response.json()
    except (httpx.HTTPError, ValueError):
        return False

    if not isinstance(result, dict):
        return False
    return result.get("success") is True and result.get("action") == action


def captcha_failed_response():
    return error_response(
        status_code=status.HTTP_400_BAD_REQUEST,
        errors=[
            ErrorItem(
                code="captcha_failed",
                detail="Please complete the verification and try again.",
            )
        ],
    )
