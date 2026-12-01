from datetime import date

from fastapi import APIRouter, status

from app.configs import configs
from app.database import DBSessionDependency
from app.helpers.decorators import public, requires
from app.helpers.functions import error_response
from app.middleware import Principal
from app.models import Role, RolePermission, UserMeta, UserModAction
from app.repositories import PostRepository, UserModActionRepository, UserRepository
from app.schemas import ErrorItem
from app.users import schemas
from app.users.functions import calculate_age

users = APIRouter(prefix="/users")


@users.get(
    "/search",
    response_model=schemas.SearchUserResponse,
)
async def search_user(
    db_session: DBSessionDependency,
    username: str | None = None,
    id: int | None = None,
):
    user_repository = UserRepository(db_session)

    if id is not None:
        user = await user_repository.get_user_by_id(id)
    elif username is not None:
        user = await user_repository.get_user_by_username(username)
    else:
        return error_response(
            status_code=status.HTTP_400_BAD_REQUEST,
            errors=[
                ErrorItem(
                    code="missing_query",
                    detail="Either username or id must be provided",
                )
            ],
        )
    if not user:
        return error_response(
            status_code=status.HTTP_404_NOT_FOUND,
            errors=[ErrorItem(code="user_not_found", detail="User not found")],
        )
    response = {
        "user": {
            "id": user.id,
            "username": user.username,
        }
    }
    return response


@users.get(
    "/autocomplete",
    response_model=schemas.SearchUsersResponse,
)
async def autocomplete_users(
    db_session: DBSessionDependency,
    principal: Principal,
    username: str,
    limit: int = 10,
):
    user_repository = UserRepository(db_session)
    # The searcher never gets themselves back.
    users = await user_repository.search_users_by_username_prefix(
        username, limit=min(limit, 25), exclude_user_id=principal.id
    )
    return {"users": [{"id": user.id, "username": user.username} for user in users]}


# Declared before "/{id}" so the literal path wins.
@users.get(
    "/moderators",
    response_model=schemas.ModeratorsResponse,
)
@public
async def get_moderators(db_session: DBSessionDependency):
    user_repository = UserRepository(db_session)
    moderators = await user_repository.get_role_members(Role.MODERATOR_ID)
    return {
        "moderators": [
            {"id": user.id, "username": user.username} for user in moderators
        ]
    }


@users.get(
    "",
    response_model=schemas.GetUsersResponse,
    response_model_exclude_none=True,
)
@requires("manage_users")
async def get_users(
    db_session: DBSessionDependency,
    principal: Principal,
    prefix: str | None = None,
    banned: bool | None = None,
    page: int = 1,
    full: bool = False,
):
    if page < 1:
        page = 1
    # `full` data is admin-only; downgrade rather than reject so a plain
    # manage_users holder still gets the lightweight list.
    if full and not principal.has_global_permission(
        RolePermission.ValidPermissions.ADMIN.value
    ):
        full = False

    user_repository = UserRepository(db_session)
    found_users = await user_repository.get_users(
        prefix=prefix,
        banned=banned,
        page=page,
        limit=configs.PAGINATE_PER_PAGE,
    )
    count = await user_repository.count_users(prefix=prefix, banned=banned)

    users_data: list[dict] = []
    for user in found_users:
        user_data = {
            "id": user.id,
            "username": user.username,
            "avatar": user.avatar_url,
            "joinDate": user.join_date,
            "lastActivity": user.last_activity,
            "activated": user.activated_on is not None,
            "banned": user.banned,
        }
        if full:
            meta_by_key = {meta.key: meta.value for meta in user.meta}
            show_age = bool(meta_by_key.get(UserMeta.MetaKeys.SHOW_AGE.value))
            birthday = meta_by_key.get(UserMeta.MetaKeys.BIRTHDAY.value)
            user_data.update(
                {
                    "pronouns": meta_by_key.get(UserMeta.MetaKeys.PRONOUNS.value),
                    "showAge": show_age,
                    "age": (
                        str(calculate_age(date.fromisoformat(str(birthday))))
                        if show_age and birthday
                        else None
                    ),
                    "location": meta_by_key.get(UserMeta.MetaKeys.LOCATION.value),
                }
            )
        users_data.append(user_data)

    return {"users": users_data, "count": count, "page": page}


@users.patch(
    "/{id}/ban",
    response_model=schemas.BanUserResponse,
)
@requires("manage_users")
async def ban_user(
    id: int,
    db_session: DBSessionDependency,
    principal: Principal,
    data: schemas.BanUserInput | None = None,
):
    if id == 1:
        return error_response(
            status_code=status.HTTP_403_FORBIDDEN,
            errors=[
                ErrorItem(
                    code="user_not_bannable",
                    detail="This user cannot be banned",
                )
            ],
        )

    user_repository = UserRepository(db_session)
    user = await user_repository.get_user(id)
    if not user:
        return error_response(
            status_code=status.HTTP_404_NOT_FOUND,
            errors=[ErrorItem(code="user_not_found", detail="User not found")],
        )

    banned = await user_repository.toggle_ban(user, principal.id)
    await UserModActionRepository(db_session).create(
        user.id,
        principal.id,
        UserModAction.Types.BAN if banned else UserModAction.Types.UNBAN,
        data.reason if data else None,
    )
    return {
        "banned": banned,
        "bannedBy": user_ref(principal) if banned else None,
    }


@users.get(
    "/{id}/moderation",
    response_model=schemas.GetModerationResponse,
)
@requires("manage_users")
async def get_moderation(id: int, db_session: DBSessionDependency):
    if id == 1:
        return not_moderatable()

    user_repository = UserRepository(db_session)
    user = await user_repository.get_user(id)
    if not user:
        return user_not_found()

    banned_by = None
    if user.banned_by_id is not None:
        usernames = await user_repository.get_usernames([user.banned_by_id])
        banned_by = {
            "id": user.banned_by_id,
            "username": usernames.get(user.banned_by_id, "Unknown"),
        }
    actions = await UserModActionRepository(db_session).get_for_user(user.id)
    return {
        "user": {
            "id": user.id,
            "username": user.username,
            "banned": user.banned,
            "bannedBy": banned_by,
            "activated": user.activated_on is not None,
        },
        "actions": [mod_action_data(action) for action in actions],
    }


@users.post(
    "/{id}/mod-actions",
    response_model=schemas.ModActionData,
    status_code=status.HTTP_201_CREATED,
)
@requires("manage_users")
async def create_mod_action(
    id: int,
    data: schemas.ModActionInput,
    db_session: DBSessionDependency,
    principal: Principal,
):
    if id == 1:
        return not_moderatable()

    if not await UserRepository(db_session).get_user(id):
        return user_not_found()

    action = await UserModActionRepository(db_session).create(
        id, principal.id, UserModAction.Types(data.type), data.body
    )
    return mod_action_data(action)


@users.get(
    "/{id}",
    response_model=schemas.GetUserResponse,
)
@public
async def get_user(id: int, db_session: DBSessionDependency, principal: Principal):
    user_repository = UserRepository(db_session)

    user = await user_repository.get_user_by_id(id, include_meta=True)
    if not user:
        return error_response(
            status_code=status.HTTP_404_NOT_FOUND,
            errors=[ErrorItem(code="user_not_found", detail="User not found")],
        )

    meta_by_key = {meta.key: meta.value for meta in user.meta}
    show_age = bool(meta_by_key.get(UserMeta.MetaKeys.SHOW_AGE.value))
    birthday = meta_by_key.get(UserMeta.MetaKeys.BIRTHDAY.value)
    age = (
        str(calculate_age(date.fromisoformat(str(birthday))))
        if show_age and birthday
        else None
    )

    post_repository = PostRepository(db_session, principal=principal)
    game_post_count, community_post_count = await post_repository.count_by_author(
        user.id
    )

    response = {
        "user": {
            "id": user.id,
            "username": user.username,
            "avatar": user.avatar_url,
            "joinDate": user.join_date,
            "lastActivity": user.last_activity,
            "banned": user.banned,
            "pronouns": meta_by_key.get(UserMeta.MetaKeys.PRONOUNS.value),
            "showAge": show_age,
            "age": age,
            "location": meta_by_key.get(UserMeta.MetaKeys.LOCATION.value),
            "lookingForAGame": bool(
                meta_by_key.get(UserMeta.MetaKeys.LOOKING_FOR_A_GAME.value)
            ),
            "gameInterests": meta_by_key.get(UserMeta.MetaKeys.GAME_INTERESTS.value),
            "postCount": game_post_count + community_post_count,
            "communityPostCount": community_post_count,
            "gamePostCount": game_post_count,
            "activeGames": await user_repository.get_active_games(user.id),
            "characters": system_counts(
                await user_repository.get_character_system_counts(user.id)
            ),
            "gmStats": system_counts(
                await user_repository.get_gm_system_counts(user.id)
            ),
        }
    }
    return response


def user_not_found():
    return error_response(
        status_code=status.HTTP_404_NOT_FOUND,
        errors=[ErrorItem(code="user_not_found", detail="User not found")],
    )


def not_moderatable():
    return error_response(
        status_code=status.HTTP_403_FORBIDDEN,
        errors=[
            ErrorItem(
                code="user_not_moderatable",
                detail="This user has no moderation log",
            )
        ],
    )


def user_ref(user) -> dict:
    return {"id": user.id, "username": user.username}


def mod_action_data(action: UserModAction) -> dict:
    return {
        "id": action.id,
        "type": action.action_type,
        "body": action.body,
        "createdAt": action.created_at,
        "actor": user_ref(action.actor),
    }


def system_counts(rows: list[tuple[str, str, bool, int]]) -> dict:
    return {
        "count": sum(count for *_, count in rows),
        "systems": [
            {
                "system": {"id": system_id, "name": name, "has_logo": has_logo},
                "count": count,
            }
            for system_id, name, has_logo, count in rows
        ],
    }
