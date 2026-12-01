from email.utils import formataddr

from fastapi import APIRouter, Request

from app.configs import configs
from app.contact.schemas import ContactInput
from app.helpers.decorators import public
from app.helpers.email import get_template, send_email
from app.helpers.rate_limit import client_ip, hit, rate_limited_response
from app.helpers.turnstile import captcha_failed_response, verify_turnstile

CONTACT_MAX_PER_IP = 5
CONTACT_WINDOW_SECONDS = 60 * 60

contact = APIRouter(prefix="/contact")


@contact.post("")
@public
async def send_contact(request: Request, data: ContactInput):
    # Bots that fill the hidden field get a normal-looking success and nothing sent
    if data.website:
        return {"success": True}

    ip = client_ip(request)
    if not hit("contact", ip, CONTACT_MAX_PER_IP, CONTACT_WINDOW_SECONDS):
        return rate_limited_response(
            "You've sent several messages recently. Please try again later."
        )

    if not await verify_turnstile(data.turnstile_token, "contact", ip):
        return captcha_failed_response()

    user = request.scope.get("user")
    content = get_template(
        "contact/templates/contact.html",
        name=data.name,
        email=data.email,
        user_id=user.id if user else None,
        # A logged-in user's own username replaces whatever was submitted
        username=user.username if user else data.username,
        subject=data.subject,
        message=data.message,
    )
    await send_email(
        configs.CONTACT_EMAIL,
        f"Gamers' Plane Contact: {data.subject}",
        content,
        reply_to=formataddr((data.name, data.email)),
    )

    return {"success": True}
