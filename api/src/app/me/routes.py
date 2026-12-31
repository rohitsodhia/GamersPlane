from pathlib import Path
from typing import Annotated

from fastapi import APIRouter, File, Query, UploadFile, status

from app.auth.functions import validate_password_change
from app.configs import configs
from app.database import DBSessionDependency
from app.events.functions import build_notifications, count_unread_notifications
from app.exceptions import NotFoundException, ValidationError
from app.forum_subscriptions.functions import build_subscriptions
from app.forum_subscriptions.schemas import GetSubscriptionsResponse
from app.forums.permissions import moderated_roots
from app.helpers.avatars import (
    process_avatar_upload,
    read_avatar_upload,
    save_avatar,
)
from app.helpers.functions import error_response
from app.helpers.remote_image import fetch_remote_image
from app.me import schemas
from app.middleware import Principal
from app.models import Forum, RolePermission, UserMeta
from app.models.user_meta import DEFAULT_FORUM_SUB_TYPE
from app.quick_npcs.functions import (
    build_image_data,
    build_npc_data,
    require_npc_image,
    store_npc_image,
)
from app.quick_npcs.schemas import (
    LinkImageInput,
    NPCData,
    NPCImageData,
    PostedNPCInput,
)
from app.repositories import EventRepository, NPCOwner, QuickNPCRepository
from app.repositories.game_repository import GAMES_ROOT_FORUM_ID
from app.repositories.pm_repository import PMRepository
from app.repositories.rbac_repository import RBACkRepository
from app.repositories.system_repository import SystemRepository
from app.repositories.user_repository import UserRepository
from app.schemas import ErrorItem

me = APIRouter(prefix="/me")

MAX_NOTIFICATIONS_PAGE = 50

_PROFILE_META_KEYS: dict[str, UserMeta.MetaKeys] = {
    "pronouns": UserMeta.MetaKeys.PRONOUNS,
    "birthday": UserMeta.MetaKeys.BIRTHDAY,
    "showAge": UserMeta.MetaKeys.SHOW_AGE,
    "location": UserMeta.MetaKeys.LOCATION,
    "pmMail": UserMeta.MetaKeys.PM_MAIL,
    "newGameMail": UserMeta.MetaKeys.NEW_GAME_MAIL,
    "gmMail": UserMeta.MetaKeys.GM_MAIL,
    "gameMail": UserMeta.MetaKeys.GAME_MAIL,
    "forumSubType": UserMeta.MetaKeys.FORUM_SUB_TYPE,
    "postSide": UserMeta.MetaKeys.POST_SIDE,
    "lookingForAGame": UserMeta.MetaKeys.LOOKING_FOR_A_GAME,
    "gameInterests": UserMeta.MetaKeys.GAME_INTERESTS,
}

# These mail prefs are on unless the user has explicitly opted out, so a missing
# row reads as True (matching how the mailer treats it).
_DEFAULT_ON_META_KEYS = {
    UserMeta.MetaKeys.GM_MAIL,
    UserMeta.MetaKeys.GAME_MAIL,
    UserMeta.MetaKeys.PM_MAIL,
}


@me.get("", response_model=schemas.UserOutput, response_model_exclude_none=True)
async def get_current_user(
    current_user: Principal, db_session: DBSessionDependency, full: bool = False
):
    # The ACP door is derived: forum moderators, role admins, and holders of any
    # global ACP section permission (manage_users/faqs/reports/autocomplete; admin
    # satisfies all).
    roots = await moderated_roots(db_session, current_user)
    forum_moderate = bool(roots)
    # Admins and moderators of a site (non-game) forum can create site roles; a
    # GM who only moderates their game's forums can't.
    site_moderate = current_user.has_global_permission(
        RolePermission.ValidPermissions.ADMIN.value
    ) or any(root.game_id is None for root in roots)
    # Likewise, owning a site role, holding a scoped role_admin grant or being a
    # site moderator opens the Roles page.
    role_admin = (
        site_moderate
        or await RBACkRepository(db_session, principal=current_user).has_role_admin()
    )
    # Whether the player/moderator mode switch applies: admins, and moderators of a
    # site forum that is the games forum or one of its ancestors. Moderating a
    # non-game forum doesn't depend on the mode, so this holds in either mode.
    games_root = await db_session.get(Forum, GAMES_ROOT_FORUM_ID)
    games_root_line = {
        GAMES_ROOT_FORUM_ID,
        *(games_root.heritage if games_root else ()),
    }
    game_moderate = current_user.has_global_permission(
        RolePermission.ValidPermissions.ADMIN.value
    ) or any(root.game_id is None and root.id in games_root_line for root in roots)
    output = {
        "id": current_user.id,
        "username": current_user.username,
        "avatar": current_user.avatar_url,
        "acp": forum_moderate
        or role_admin
        or current_user.has_global_permission(
            RolePermission.ValidPermissions.MANAGE_USERS.value,
            RolePermission.ValidPermissions.MANAGE_FAQS.value,
            RolePermission.ValidPermissions.MANAGE_REPORTS.value,
            RolePermission.ValidPermissions.MANAGE_AUTOCOMPLETE.value,
        ),
        "forumModerate": forum_moderate,
        "siteModerate": site_moderate,
        "gameModerate": game_moderate,
        "roleAdmin": role_admin,
        "permissions": sorted(current_user.global_permissions),
    }
    if full:
        output["joinDate"] = current_user.join_date
        output["email"] = current_user.email
        meta_by_key = {meta.key: meta.value for meta in current_user.meta}
        for field, key in _PROFILE_META_KEYS.items():
            value = meta_by_key.get(key.value)
            if value is None and key in _DEFAULT_ON_META_KEYS:
                value = True
            if value is None and key == UserMeta.MetaKeys.FORUM_SUB_TYPE:
                value = DEFAULT_FORUM_SUB_TYPE
            if value is not None:
                output[field] = value
    return output


@me.post(
    "",
    response_model=schemas.UpdateProfileResponse,
    response_model_exclude_none=True,
)
async def update_current_user(
    profile: schemas.UpdateProfileInput,
    current_user: Principal,
    db_session: DBSessionDependency,
):
    user_repo = UserRepository(db_session)

    updates = {}
    updated_fields = {}
    for field, key in _PROFILE_META_KEYS.items():
        if field not in profile.model_fields_set:
            continue
        value = getattr(profile, field)
        if value is None:
            continue
        updates[key] = value
        updated_fields[field] = value

    await user_repo.update_user_meta(current_user, updates)

    return {"success": True, "updated": updated_fields}


@me.get("/subscriptions", response_model=GetSubscriptionsResponse)
async def get_subscriptions(current_user: Principal, db_session: DBSessionDependency):
    return await build_subscriptions(db_session, current_user)


@me.get("/lfg-systems", response_model=schemas.LFGSystemsResponse)
async def get_lfg_systems(current_user: Principal, db_session: DBSessionDependency):
    systems = await UserRepository(db_session).get_lfg_systems(current_user.id)
    return {"systems": systems}


@me.post("/lfg-systems", response_model=schemas.LFGSystemsResponse)
async def update_lfg_systems(
    data: schemas.UpdateLFGSystemsInput,
    current_user: Principal,
    db_session: DBSessionDependency,
):
    system_ids = list(dict.fromkeys(data.systems))
    found = {
        system.id: system
        for system in await SystemRepository(db_session).get_by_ids(system_ids)
    }
    invalid = [
        system_id
        for system_id in system_ids
        if system_id not in found or not found[system_id].enabled
    ]
    if invalid:
        return error_response(
            status_code=status.HTTP_400_BAD_REQUEST,
            errors=[
                ErrorItem(
                    field="systems",
                    code="invalid_system",
                    detail=f"Unknown or disabled system: {', '.join(invalid)}",
                )
            ],
        )

    user_repo = UserRepository(db_session)
    await user_repo.set_lfg_systems(current_user.id, system_ids)
    return {"systems": await user_repo.get_lfg_systems(current_user.id)}


@me.get("/header", response_model=schemas.GetHeaderResponse)
async def get_header(db_session: DBSessionDependency, principal: Principal):
    pm_repository = PMRepository(db_session, principal=principal)

    return {
        "characters": [],
        "games": [],
        "pmCount": await pm_repository.count_pms(user_id=principal.id, state="unread")
        or 0,
    }


@me.get("/notifications", response_model=schemas.GetNotificationsResponse)
async def get_notifications(
    db_session: DBSessionDependency,
    principal: Principal,
    limit: Annotated[int, Query(ge=1, le=MAX_NOTIFICATIONS_PAGE)] = 20,
    before: Annotated[str | None, Query()] = None,
):
    """The user's notifications, newest first. ``before`` is the ``nextCursor`` of
    the previous page."""
    cursor = None
    if before is not None:
        try:
            cursor = EventRepository.parse_cursor(before)
        except (ValueError, OverflowError):
            raise ValidationError("Invalid cursor") from None
    items, has_more, next_cursor = await build_notifications(
        db_session, principal, limit, cursor
    )
    return {
        "items": items,
        "hasMore": has_more,
        "nextCursor": next_cursor,
        "count": await count_unread_notifications(db_session, principal),
    }


@me.post("/notifications/read-all", status_code=status.HTTP_204_NO_CONTENT)
async def mark_all_notifications_read(
    db_session: DBSessionDependency, principal: Principal
):
    await EventRepository(db_session).mark_all_read(principal.id)


@me.post("/notifications/{event_id}/read", status_code=status.HTTP_204_NO_CONTENT)
async def mark_notification_read(
    event_id: int, db_session: DBSessionDependency, principal: Principal
):
    if not await EventRepository(db_session).mark_read(principal.id, event_id):
        raise NotFoundException("Notification not found")


@me.post("/notifications/{event_id}/dismiss", status_code=status.HTTP_204_NO_CONTENT)
async def dismiss_notification(
    event_id: int, db_session: DBSessionDependency, principal: Principal
):
    """Hide the notification from the user's list for good (reading it too)."""
    if not await EventRepository(db_session).dismiss(principal.id, event_id):
        raise NotFoundException("Notification not found")


@me.post(
    "/avatar",
    response_model=schemas.UpdateAvatarResponse,
)
async def update_current_user_avatar(
    current_user: Principal,
    db_session: DBSessionDependency,
    avatar: UploadFile = File(...),
):
    contents = await read_avatar_upload(avatar)
    image, ext = process_avatar_upload(contents)

    avatars_dir = Path(configs.AVATARS_DIR + "/users")
    old_ext = next(
        (
            meta.value
            for meta in current_user.meta
            if meta.key == UserMeta.MetaKeys.AVATAR_EXT.value
        ),
        None,
    )

    save_avatar(image, avatars_dir / f"{current_user.id}.{ext}")

    if old_ext and old_ext != ext:
        (avatars_dir / f"{current_user.id}.{old_ext}").unlink(missing_ok=True)

    user_repo = UserRepository(db_session)
    await user_repo.update_user_meta(current_user, {UserMeta.MetaKeys.AVATAR_EXT: ext})

    return {
        "success": True,
        "avatar": f"{configs.AVATARS_ROOT}/users/{current_user.id}.{ext}",
    }


@me.delete(
    "/avatar",
    response_model=schemas.DeleteAvatarResponse,
)
async def delete_current_user_avatar(
    current_user: Principal,
    db_session: DBSessionDependency,
):
    user_repo = UserRepository(db_session)

    old_ext = next(
        (
            meta.value
            for meta in current_user.meta
            if meta.key == UserMeta.MetaKeys.AVATAR_EXT.value
        ),
        None,
    )
    if old_ext:
        avatars_dir = Path(configs.AVATARS_DIR + "/users")
        (avatars_dir / f"{current_user.id}.{old_ext}").unlink(missing_ok=True)

    await user_repo.delete_user_meta(current_user, UserMeta.MetaKeys.AVATAR_EXT)
    return {
        "success": True,
    }


@me.get("/images", response_model=list[NPCImageData])
async def get_my_images(db_session: DBSessionDependency, principal: Principal):
    npc_repository = QuickNPCRepository(db_session, principal=principal)
    return [
        build_image_data(image)
        for image in await npc_repository.get_images(NPCOwner.user(principal.id))
    ]


@me.post("/images", response_model=NPCImageData)
async def upload_my_image(
    db_session: DBSessionDependency,
    principal: Principal,
    image: UploadFile = File(...),
):
    return await store_npc_image(
        QuickNPCRepository(db_session, principal=principal),
        NPCOwner.user(principal.id),
        await read_avatar_upload(image),
    )


@me.post("/images/link", response_model=NPCImageData)
async def link_my_image(
    data: LinkImageInput, db_session: DBSessionDependency, principal: Principal
):
    """Download the image at a URL once and keep our own copy of it."""
    contents = await fetch_remote_image(data.url)
    return await store_npc_image(
        QuickNPCRepository(db_session, principal=principal),
        NPCOwner.user(principal.id),
        contents,
    )


@me.get("/npcs", response_model=list[NPCData])
async def get_my_npcs(db_session: DBSessionDependency, principal: Principal):
    npc_repository = QuickNPCRepository(db_session, principal=principal)
    return [
        build_npc_data(npc, principal)
        for npc in await npc_repository.get_npcs(NPCOwner.user(principal.id))
    ]


@me.post("/npcs", response_model=NPCData)
async def create_my_npc(
    data: PostedNPCInput, db_session: DBSessionDependency, principal: Principal
):
    """Add a name + image pair to the principal's NPCs; an existing one is
    returned."""
    owner = NPCOwner.user(principal.id)
    npc_repository = QuickNPCRepository(db_session, principal=principal)
    image = (
        await require_npc_image(npc_repository, owner, data.image_id)
        if data.image_id is not None
        else None
    )
    npc = await npc_repository.get_or_create(owner, data.name, image)
    return build_npc_data(npc, principal)


@me.post(
    "/password",
    response_model=schemas.UpdatePasswordResponse,
)
async def update_current_user_password(
    password_details: schemas.UpdatePasswordInput,
    current_user: Principal,
    db_session: DBSessionDependency,
):
    if not current_user.check_pass(password_details.oldPassword):
        return error_response(
            status_code=status.HTTP_400_BAD_REQUEST,
            errors=[
                ErrorItem(
                    code="invalid_old_password", detail="Old password is incorrect"
                )
            ],
        )

    errors = validate_password_change(
        password_details.password, password_details.confirmPassword
    )
    if errors:
        return error_response(status_code=status.HTTP_400_BAD_REQUEST, errors=errors)

    current_user.set_password(password_details.password)
    db_session.add(current_user)

    return {"success": True}
