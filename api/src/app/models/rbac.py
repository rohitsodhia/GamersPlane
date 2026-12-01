from __future__ import annotations

from enum import Enum
from typing import TYPE_CHECKING

from sqlalchemy import (
    CheckConstraint,
    ForeignKey,
    Index,
    String,
    UniqueConstraint,
    text,
)
from sqlalchemy.ext.hybrid import hybrid_property
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.helpers.enums import LabelEnum, LabelEnumType
from app.helpers.functions import pluralize
from app.models.base import Base, SoftDeleteMixin, TimestampMixin

if TYPE_CHECKING:
    from app.models import Game, User


class Effects(str, Enum):
    ALLOW = "allow"
    DENY = "deny"


class ScopeTypes(str, Enum):
    FORUM = "forum"
    ROLE = "role"


class ValidPermissions(LabelEnum):
    # value, label, allowed scope types, api_grantable. Action verbs only — what a
    # grant applies to (a forum, a role) is carried by scope_type / scope_id,
    # never baked into the string.
    #
    # The third field is the single source of truth for verb<->scope legality
    # (``None`` == global/unscoped): enforced by the repository on write and
    # surfaced via GET /rbac/permissions. The DB check only guarantees
    # scope_type/scope_id are both-or-neither set.
    #
    # The fourth field, api_grantable, gates whether the verb can be handed out
    # through the API at all: ``admin`` is seed-only, so it is hidden from GET
    # /rbac/permissions and rejected by create_grant. Defaults to True.
    #
    # Forum verbs are always forum-scoped: there is no global forum grant. To
    # cover every forum, grant against the root forum (id 0); it cascades down.
    ADMIN = "admin", "Administrator", frozenset({None}), False
    MANAGE_USERS = "manage_users", "Manage Users", frozenset({None}), True
    MANAGE_FAQS = "manage_faqs", "Manage FAQs", frozenset({None}), True
    MANAGE_SYSTEMS = "manage_systems", "Manage Systems", frozenset({None}), True
    MANAGE_REPORTS = "manage_reports", "Manage Reports", frozenset({None}), True
    ROLE_ADMIN = "role_admin", "Manage Role", frozenset({ScopeTypes.ROLE}), True
    FORUM_READ = "forum_read", "View Forum", frozenset({ScopeTypes.FORUM}), True
    FORUM_WRITE = "forum_write", "Write Posts", frozenset({ScopeTypes.FORUM}), True
    FORUM_EDIT = "forum_edit", "Edit Posts", frozenset({ScopeTypes.FORUM}), True
    FORUM_DELETE = "forum_delete", "Delete Posts", frozenset({ScopeTypes.FORUM}), True
    FORUM_CREATE_THREAD = (
        "forum_create_thread",
        "Create Thread",
        frozenset({ScopeTypes.FORUM}),
        True,
    )
    FORUM_DELETE_THREAD = (
        "forum_delete_thread",
        "Delete Thread",
        frozenset({ScopeTypes.FORUM}),
        True,
    )
    FORUM_ADD_POLL = "forum_add_poll", "Add Poll", frozenset({ScopeTypes.FORUM}), True
    FORUM_ADD_ROLLS = (
        "forum_add_rolls",
        "Add Rolls",
        frozenset({ScopeTypes.FORUM}),
        True,
    )
    FORUM_ADD_DRAWS = (
        "forum_add_draws",
        "Add Draws",
        frozenset({ScopeTypes.FORUM}),
        True,
    )
    FORUM_MODERATE = (
        "forum_moderate",
        "Moderate Forum",
        frozenset({ScopeTypes.FORUM}),
        True,
    )

    def __init__(self, *args):
        super().__init__(*args)
        self.allowed_scopes = args[2]
        self.api_grantable = args[3] if len(args) > 3 else True

    def scope_allowed(self, scope_type: ScopeTypes | None) -> bool:
        return scope_type in self.allowed_scopes


class Role(Base, TimestampMixin, SoftDeleteMixin):
    # Fixed ids for the seeded system roles. Registered/Guest membership is
    # implicit (every logged-in user holds Registered, every anonymous request
    # holds Guest), so they never have user_roles rows. Moderators is an ordinary
    # role with explicit user_roles membership; its members are the public mod team.
    ADMIN_ID = 1
    MODERATOR_ID = 2
    REGISTERED_ID = 3
    GUEST_ID = 4

    __tablename__ = "roles"
    __table_args__ = (
        # Names are unique among *live* roles only. A soft-deleted role must not
        # block reusing its name, and the IntegrityError in
        # RbacRepository.create_role/update_role should only fire on a real
        # collision with an active role. Site roles share one namespace; each
        # game's roles get their own, so two games can both have a "Scout".
        Index(
            "uq_roles_name_active",
            "name",
            unique=True,
            postgresql_where=text("deleted IS NULL AND game_role IS NULL"),
        ),
        Index(
            "uq_roles_game_name_active",
            "game_role",
            "name",
            unique=True,
            postgresql_where=text("deleted IS NULL AND game_role IS NOT NULL"),
        ),
        Index(
            "uq_roles_plural_active",
            "plural",
            unique=True,
            postgresql_where=text("deleted IS NULL AND game_role IS NULL"),
        ),
        Index(
            "uq_roles_game_plural_active",
            "game_role",
            "plural",
            unique=True,
            postgresql_where=text("deleted IS NULL AND game_role IS NOT NULL"),
        ),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    _name: Mapped[str] = mapped_column("name", String(64))
    _plural: Mapped[str] = mapped_column("plural", String(64))
    owner_id: Mapped[int] = mapped_column(ForeignKey("users.id"))
    owner: Mapped[User] = relationship()
    grants: Mapped[list["RolePermission"]] = relationship(
        back_populates="role", cascade="all, delete-orphan"
    )
    users: Mapped[list["User"]] = relationship(
        secondary="user_roles", back_populates="roles"
    )
    game_role: Mapped[int | None] = mapped_column(ForeignKey("games.id"), nullable=True)
    game: Mapped[Game | None] = relationship(
        foreign_keys=[game_role], back_populates="game_roles"
    )

    def grant(
        self,
        permission: "RolePermission.ValidPermissions",
        *,
        scope_type: "RolePermission.ScopeTypes | None" = None,
        scope_id: int | None = None,
        effect: "RolePermission.Effects | None" = None,
    ) -> "RolePermission":
        """Attach a permission grant to this role.

        Defaults to a global (unscoped) `allow`. Pass ``scope_type``/``scope_id``
        to bind the grant to one resource, and ``effect`` to make it a deny.
        """
        rp = RolePermission(
            permission=permission,
            scope_type=scope_type,
            scope_id=scope_id,
            effect=effect or RolePermission.Effects.ALLOW,
        )
        self.grants.append(rp)
        return rp

    @hybrid_property
    def name(self):
        return self._name

    @name.inplace.setter
    def set_name(self, value):
        self._name = value
        self._plural = pluralize(self._name)

    @hybrid_property
    def plural(self):
        return self._plural


class RolePermission(Base, TimestampMixin, SoftDeleteMixin):
    # Re-exported for callers that reach them as RolePermission.<Enum>.
    Effects = Effects
    ScopeTypes = ScopeTypes
    ValidPermissions = ValidPermissions

    __tablename__ = "role_permissions"
    __table_args__ = (
        # One grant per (role, permission, scoped resource). NULLS NOT DISTINCT so a
        # role can't hold two conflicting global grants for the same permission.
        UniqueConstraint(
            "role_id",
            "permission",
            "scope_type",
            "scope_id",
            name="uq_role_permissions_grant",
            postgresql_nulls_not_distinct=True,
        ),
        # A grant is either global (both NULL) or bound to one resource (both set).
        # This does not check that the scope_type is valid for the permission verb
        # (e.g. manage_faqs must be global) — that stays in the route/repo layer.
        CheckConstraint(
            "(scope_type IS NULL) = (scope_id IS NULL)",
            name="ck_role_permissions_scope_complete",
        ),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    role_id: Mapped[int] = mapped_column(ForeignKey("roles.id"))
    role: Mapped["Role"] = relationship(back_populates="grants")
    permission: Mapped[ValidPermissions] = mapped_column(
        LabelEnumType(ValidPermissions, String(64))
    )
    # scope_type/scope_id bind the grant to one resource (e.g. forum 4). Both NULL
    # means the grant is global (e.g. manage_faqs).
    scope_type: Mapped[ScopeTypes | None] = mapped_column(
        LabelEnumType(ScopeTypes, String(16)), nullable=True
    )
    scope_id: Mapped[int | None] = mapped_column(nullable=True)
    effect: Mapped[Effects] = mapped_column(
        LabelEnumType(Effects, String(8)), default=Effects.ALLOW
    )


class UserRole(Base, TimestampMixin, SoftDeleteMixin):
    __tablename__ = "user_roles"

    user_id: Mapped[int] = mapped_column(ForeignKey("users.id"), primary_key=True)
    role_id: Mapped[int] = mapped_column(ForeignKey("roles.id"), primary_key=True)
