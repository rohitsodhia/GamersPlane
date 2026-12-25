import re
from typing import Annotated

from pydantic import AfterValidator, EmailStr, Field

from app.models import User
from app.schema_base import SchemaBase


def _validate_password_length(v: str) -> str:
    if len(v) < User.MIN_PASSWORD_LENGTH:
        raise ValueError(
            f"Password must be at least {User.MIN_PASSWORD_LENGTH} characters long"
        )
    return v


Password = Annotated[str, AfterValidator(_validate_password_length)]

# Explicit ASCII classes, so lookalike letters can't be used to impersonate someone
_USERNAME_RE = re.compile(r"[A-Za-z0-9][A-Za-z0-9_.]*")


def _validate_username_characters(v: str) -> str:
    if not _USERNAME_RE.fullmatch(v):
        raise ValueError(
            "Usernames must start with a letter or number, and can only use letters, "
            "numbers, underscores, and periods."
        )
    return v


class UserInput(SchemaBase):
    identifier: str
    password: Password


class RegistrationResponse(SchemaBase):
    registered: bool = True


class AuthResponse(SchemaBase):
    logged_in: bool
    jwt: str
    user: dict


class RegisterInput(SchemaBase):
    email: EmailStr
    username: Annotated[str, AfterValidator(_validate_username_characters)] = Field(
        ...,
        min_length=User.MIN_USERNAME_LENGTH,
        max_length=User.MAX_USERNAME_LENGTH,
    )
    password: Password
    turnstile_token: str | None = None


class PasswordResetResponse(SchemaBase):
    valid_token: bool


class RefreshResponse(SchemaBase):
    jwt: str


class ResetPasswordInput(SchemaBase):
    token: str
    password: Password
    confirm_password: Password
