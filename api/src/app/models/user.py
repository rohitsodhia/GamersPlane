from __future__ import annotations

import datetime
from collections.abc import Iterable
from dataclasses import field
from typing import TYPE_CHECKING, ClassVar

import bcrypt
import jwt
from sqlalchemy import DateTime, ForeignKey, String, func
from sqlalchemy.ext.asyncio import AsyncAttrs
from sqlalchemy.orm import Mapped, MappedAsDataclass, mapped_column, relationship

from app.configs import configs
from app.models.base import Base
from app.models.rbac import RolePermission
from app.models.user_meta import UserMeta
from app.schemas import ErrorItem

if TYPE_CHECKING:
    from app.models import Role


def global_permissions_of(roles: Iterable[Role]) -> set[str]:
    """Permission verbs the roles grant at global scope (scope_type IS NULL).

    A global ``deny`` for a verb overrides any global ``allow`` for it. Scoped
    grants (forum/role) are ignored here — those resolve per-resource elsewhere.
    """
    allowed: set[str] = set()
    denied: set[str] = set()
    for role in roles:
        for grant in role.grants:
            if grant.scope_type is not None:
                continue
            verb = grant.permission.value
            if grant.effect is RolePermission.Effects.DENY:
                denied.add(verb)
            else:
                allowed.add(verb)
    return allowed - denied


class User(MappedAsDataclass, AsyncAttrs, Base):
    __tablename__ = "users"

    id: Mapped[int] = mapped_column(primary_key=True, init=False)
    username: Mapped[str] = mapped_column(String(24), unique=True)
    password: Mapped[str] = mapped_column(String(64), init=False)
    email: Mapped[str | None] = mapped_column(String(50), unique=True)
    join_date: Mapped[datetime.datetime] = mapped_column(
        DateTime(timezone=True), insert_default=func.now(), init=False
    )
    activated_on: Mapped[datetime.datetime] = mapped_column(
        DateTime(timezone=True), nullable=True, init=False
    )
    last_activity: Mapped[datetime.datetime] = mapped_column(
        DateTime(timezone=True), nullable=True, init=False
    )
    suspended_until: Mapped[datetime.datetime] = mapped_column(
        DateTime(timezone=True), nullable=True, init=False
    )
    banned: Mapped[datetime.datetime] = mapped_column(
        DateTime(timezone=True), nullable=True, init=False
    )
    banned_by_id: Mapped[int | None] = mapped_column(
        ForeignKey("users.id"), nullable=True, init=False
    )
    roles: Mapped[list[Role]] = relationship(
        secondary="user_roles", back_populates="users", default_factory=list
    )
    meta: Mapped[list[UserMeta]] = relationship(default_factory=list)
    # The implicit system role (Registered) the auth middleware attaches for the
    # request. Implicit membership has no user_roles row, so it isn't in ``roles``.
    implicit_roles: tuple[Role, ...] = field(default=(), init=False)
    # False when the request opted into player mode (no ``X-Moderator-Mode: 1``
    # header): outside-the-game moderation and the admin bypass then don't apply
    # inside game forums. Defaults to full moderation for non-request code.
    moderator_mode: bool = field(default=True, init=False)

    def __post_init__(self):
        # SQLAlchemy 2.1 no longer fills ``default_factory`` collections at
        # construction, so appending after a flush would lazy-load (and fail
        # outside the async greenlet).
        for key in ("roles", "meta"):
            if key not in self.__dict__:
                setattr(self, key, [])

    MIN_PASSWORD_LENGTH: int = 8
    # bcrypt only reads the first 72 bytes of a password.
    MAX_PASSWORD_BYTES: ClassVar[int] = 72
    # Registration only: legacy accounts may have shorter names, so never apply
    # this to existing users or lookups.
    MIN_USERNAME_LENGTH: ClassVar[int] = 4
    MAX_USERNAME_LENGTH: ClassVar[int] = 24
    # User 1 is the main admin account, the default owner for orphaned site roles.
    FALLBACK_OWNER_ID: ClassVar[int] = 1

    # @property
    # def permissions(self) -> list[int]:
    #     with connection.cursor() as cursor:
    #         cursor.execute(
    #             "SELECT DISTINCT permission FROM permissions p INNER JOIN role_permissions rp ON rp.permissionId = p.id INNER JOIN roles r ON r.id = rp.roleId INNER JOIN user_roles ur ON ur.roleId = r.id WHERE ur.userId = %s",
    #             [self.id],
    #         )
    #         permissions = cursor.fetchall()
    #     return list([v[0] for v in permissions])

    @staticmethod
    def validate_password(password: str) -> list[ErrorItem]:
        invalid: list[ErrorItem] = []
        if len(password) < User.MIN_PASSWORD_LENGTH:
            invalid.append(
                ErrorItem(code="pass_too_short", detail="Password too short")
            )
        if len(password.encode("utf-8")) > User.MAX_PASSWORD_BYTES:
            invalid.append(ErrorItem(code="pass_too_long", detail="Password too long"))
        return invalid

    @staticmethod
    def hash_password(password: str) -> str:
        hashed = bcrypt.hashpw(password.encode("utf-8"), bcrypt.gensalt())
        return hashed.decode("utf-8")

    def set_password(self, password: str) -> bool:
        pass_valid = User.validate_password(password)
        if pass_valid == []:
            self.password = self.hash_password(password)
            return True
        return False

    def activate(self) -> None:
        self.activated_on = datetime.datetime.now(datetime.timezone.utc)

    def check_pass(self, password: str) -> bool:
        # bcrypt 4 silently truncated to 72 bytes and bcrypt 5 raises instead;
        # existing and v1-imported hashes of longer passwords were made with the
        # truncation, so truncate to keep verifying them.
        candidate = password.encode("utf-8")[: User.MAX_PASSWORD_BYTES]
        return bcrypt.checkpw(candidate, self.password.encode("utf-8"))

    def login_block(self) -> str | None:
        """Why this user may not hold an authenticated session, or ``None``.

        ``"banned"`` is permanent; ``"suspended"`` lasts until ``suspended_until``
        (a past timestamp no longer blocks). Checked both at ``/auth/login`` and
        on every authenticated request by ``app.middleware.check_authorization``.
        """
        if self.banned is not None:
            return "banned"
        if (
            self.suspended_until is not None
            and self.suspended_until > datetime.datetime.now(datetime.timezone.utc)
        ):
            return "suspended"
        return None

    def generate_jwt(self, exp_len: dict | None = None) -> str:
        if not exp_len:
            exp_len = {"weeks": 2}
        return jwt.encode(
            {
                "user_id": self.id,
                "exp": datetime.datetime.now(datetime.timezone.utc)
                + datetime.timedelta(**exp_len),
            },
            configs.JWT_SECRET_KEY,
            algorithm=configs.JWT_ALGORITHM,
        )

    @property
    def effective_roles(self) -> list[Role]:
        return [*self.roles, *self.implicit_roles]

    @property
    def global_permissions(self) -> set[str]:
        return global_permissions_of(self.effective_roles)

    def has_global_permission(self, *verbs: str) -> bool:
        """Holding the ``admin`` verb satisfies any check, mirroring ``ADMIN_OVERRIDE`` in ``app.middleware``."""
        held = self.global_permissions
        if RolePermission.ValidPermissions.ADMIN.value in held:
            return True
        return not held.isdisjoint(verbs)

    @property
    def avatar(self) -> str:
        for meta in self.meta:
            if meta.key == UserMeta.MetaKeys.AVATAR_EXT.value:
                return f"{self.id}.{meta.value}"
        return "avatar.png"

    @property
    def avatar_url(self) -> str:
        return f"{configs.AVATARS_ROOT}/users/{self.avatar}"
