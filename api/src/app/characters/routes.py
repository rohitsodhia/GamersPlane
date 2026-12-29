from pathlib import Path

from fastapi import APIRouter, File, HTTPException, Query, UploadFile, status

from app.characters import schemas
from app.characters.functions import can_edit_live_fields, can_view_character
from app.configs import configs
from app.database import DBSessionDependency
from app.exceptions import (
    ConflictException,
    ForbiddenException,
    NotFoundException,
    ValidationError,
)
from app.helpers.avatars import (
    process_avatar_upload,
    read_avatar_upload,
    save_avatar,
)
from app.middleware import Principal
from app.models import Character, SheetTemplate, SheetTemplateVersion
from app.repositories import (
    CharacterRepository,
    PlayerRepository,
    SheetTemplateRepository,
)
from app.sheet_templates.character_values import hidden_values

characters = APIRouter(prefix="/characters")

AVATAR_MAX_COUNT = 5


@characters.post("/", response_model=schemas.CreateCharacterResponse)
async def create_character(
    db_session: DBSessionDependency,
    principal: Principal,
    data: schemas.CreateCharacterInput,
):
    template_repository = SheetTemplateRepository(db_session, principal)
    template = await template_repository.get(data.sheet_template_id)
    if template is None:
        raise NotFoundException("Template not found")
    if not template.is_public and template.creator_id != principal.id:
        raise ForbiddenException("Template not available")

    version = await template_repository.get_latest_published(template.id)
    if version is None:
        raise ConflictException("Template has not been published")

    character_repository = CharacterRepository(db_session, principal)
    character = await character_repository.create(
        sheet_template_id=data.sheet_template_id,
        sheet_template_version_id=version.id,
        label=data.label,
        type=data.type,
    )

    return schemas.CreateCharacterResponse(id=character.id)


@characters.get("", response_model=schemas.GetCharactersResponse)
async def get_characters(
    db_session: DBSessionDependency,
    principal: Principal,
    search: str | None = None,
    type: Character.Type | None = None,
    systems: list[str] = Query([]),
    in_game: bool | None = None,
    page: int = 1,
):
    if page < 1:
        page = 1

    character_repository = CharacterRepository(db_session, principal)
    characters = await character_repository.get_all(
        search=search,
        type=type,
        system_ids=systems,
        in_game=in_game,
        page=page,
        include_favorited=True,
    )
    total = await character_repository.count_all(
        search=search,
        type=type,
        system_ids=systems,
        in_game=in_game,
        include_favorited=True,
    )

    return schemas.GetCharactersResponse(
        characters=[
            schemas.CharacterListItem(
                id=character.id,
                label=character.label,
                name=character.name,
                type=character.type,
                in_library=character.in_library,
                user=schemas.LibraryUserData(
                    id=character.user.id, username=character.user.username
                ),
                sheet_template_id=character.sheet_template_id,
                sheet_template=schemas.CharacterListTemplateData(
                    id=character.sheet_template.id,
                    name=character.sheet_template.name,
                    system=schemas.SystemData(
                        id=character.sheet_template.system.id,
                        name=character.sheet_template.system.name,
                        has_logo=character.sheet_template.system.has_logo,
                    ),
                ),
                template_deleted=character.sheet_template.deleted is not None,
                favorited=favorited,
            )
            for character, favorited in characters
        ],
        total=total,
        page=page,
    )


@characters.get("/library", response_model=schemas.GetLibraryResponse)
async def get_library(
    db_session: DBSessionDependency,
    principal: Principal,
    search: str | None = None,
    type: Character.Type | None = None,
    systems: list[str] = Query([]),
    page: int = 1,
):
    if page < 1:
        page = 1

    character_repository = CharacterRepository(db_session, principal)
    characters = await character_repository.get_library(
        search=search, type=type, system_ids=systems, page=page
    )
    total = await character_repository.count_library(
        search=search, type=type, system_ids=systems
    )

    return schemas.GetLibraryResponse(
        characters=[
            schemas.LibraryCharacterData(
                id=character.id,
                label=character.label,
                system=schemas.SystemData(
                    id=character.sheet_template.system.id,
                    name=character.sheet_template.system.name,
                    has_logo=character.sheet_template.system.has_logo,
                ),
                user=schemas.LibraryUserData(
                    id=character.user.id, username=character.user.username
                ),
                favorited=favorited,
            )
            for character, favorited in characters
        ],
        total=total,
        page=page,
    )


@characters.post("/template_moves", status_code=status.HTTP_204_NO_CONTENT)
async def move_characters_template(
    db_session: DBSessionDependency,
    principal: Principal,
    data: schemas.MoveTemplateInput,
):
    """Move characters to another template version: upgrading (a newer version of
    the same template) or changing (a version of a copy of it). All of them move,
    or none do."""
    character_repository = CharacterRepository(db_session, principal)
    template_repository = SheetTemplateRepository(db_session, principal)

    character_ids = set(data.character_ids)
    moving = await character_repository.get_many(list(character_ids))
    if len(moving) != len(character_ids):
        raise NotFoundException("Character not found")
    for character in moving:
        if character.user_id != principal.id:
            raise ForbiddenException("Character not available")

    targets = [
        await _move_target(
            template_repository, character, data.sheet_template_id, data.version
        )
        for character in moving
    ]
    for character, (sheet_template, version) in zip(moving, targets, strict=True):
        await character_repository.move_template(character, sheet_template, version)


@characters.get("/{character_id}", response_model=schemas.GetCharacterResponse)
async def get_character(
    character_id: int,
    db_session: DBSessionDependency,
    principal: Principal,
):
    character_repository = CharacterRepository(db_session, principal)
    character = await character_repository.get(character_id)
    if character is None:
        raise NotFoundException("Character not found")
    is_game_gm = (
        character.game_id is not None
        and not character.in_library
        and character.user_id != principal.id
        and await PlayerRepository(db_session, principal).is_gm(
            character.game_id, principal.id
        )
    )
    if not can_view_character(character, principal, is_game_gm):
        raise ForbiddenException("Character not available")

    return _character_response(
        character, can_edit_live=await _can_edit_live(db_session, character, principal)
    )


@characters.patch("/{character_id}", response_model=schemas.GetCharacterResponse)
async def update_character(
    character_id: int,
    db_session: DBSessionDependency,
    principal: Principal,
    data: schemas.UpdateCharacterInput,
):
    character_repository = CharacterRepository(db_session, principal)
    character = await _get_owned_character(
        character_repository, character_id, principal
    )

    await character_repository.update(
        character, label=data.label, type=data.type, values=data.values
    )

    return _character_response(character, can_edit_live=True)


@characters.patch(
    "/{character_id}/live_values", response_model=schemas.GetCharacterResponse
)
async def update_character_live_value(
    character_id: int,
    db_session: DBSessionDependency,
    principal: Principal,
    data: schemas.LiveValueInput,
):
    """Change one `live: true` field. Open to the owner and the GMs of the game
    the character is approved in, not just the owner like a full save."""
    character_repository = CharacterRepository(db_session, principal)
    character = await character_repository.get_for_update(character_id)
    if character is None:
        raise NotFoundException("Character not found")
    if not await _can_edit_live(db_session, character, principal):
        raise ForbiddenException("Character not available")

    await character_repository.set_live_value(character, data.path, data.value)

    return _character_response(character, can_edit_live=True)


@characters.get(
    "/{character_id}/template_moves", response_model=schemas.GetTemplateMovesResponse
)
async def get_character_template_moves(
    character_id: int,
    db_session: DBSessionDependency,
    principal: Principal,
):
    """Where the character can move: newer versions of its template (upgrades)
    and copies of its template (changes)."""
    character_repository = CharacterRepository(db_session, principal)
    character = await _get_owned_character(
        character_repository, character_id, principal
    )

    template_repository = SheetTemplateRepository(db_session, principal)
    current_template = character.sheet_template
    versions = []
    if current_template.deleted is None and (
        current_template.is_public or current_template.creator_id == principal.id
    ):
        versions = await template_repository.get_published_versions(
            current_template.id, newer_than=character.sheet_template_version.number
        )
    copies = await template_repository.get_copies(current_template.id)

    return schemas.GetTemplateMovesResponse(
        versions=[
            schemas.TemplateMoveVersionData(
                number=version.number,
                published_at=version.published_at,
                changelog=version.changelog,
            )
            for version in versions
        ],
        copies=[
            schemas.TemplateMoveCopyData(
                id=sheet_template.id,
                name=sheet_template.name,
                creator=schemas.LibraryUserData(
                    id=sheet_template.creator.id,
                    username=sheet_template.creator.username,
                ),
                latest_version_number=latest_number,
            )
            for sheet_template, latest_number in copies
        ],
    )


@characters.get(
    "/{character_id}/template_moves/preview",
    response_model=schemas.GetTemplateMovePreviewResponse,
)
async def preview_character_template_move(
    character_id: int,
    db_session: DBSessionDependency,
    principal: Principal,
    sheet_template_id: int,
    version: int,
):
    """The layout the character would move to, and which of its values that
    layout won't show."""
    character_repository = CharacterRepository(db_session, principal)
    character = await _get_owned_character(
        character_repository, character_id, principal
    )

    template_repository = SheetTemplateRepository(db_session, principal)
    sheet_template, target = await _move_target(
        template_repository, character, sheet_template_id, version
    )

    return schemas.GetTemplateMovePreviewResponse(
        name=sheet_template.name,
        layout=target.layout,
        hidden_values=[
            schemas.HiddenValueData(id=field_id, label=label)
            for field_id, label in hidden_values(
                character.values,
                character.sheet_template_version.layout,
                target.layout,
            )
        ],
    )


@characters.delete("/{character_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_character(
    character_id: int,
    db_session: DBSessionDependency,
    principal: Principal,
):
    character_repository = CharacterRepository(db_session, principal)
    character = await _get_owned_character(
        character_repository, character_id, principal
    )

    await character_repository.delete(character)


@characters.patch(
    "/{character_id}/toggle_library", status_code=status.HTTP_204_NO_CONTENT
)
async def toggle_character_library(
    character_id: int,
    db_session: DBSessionDependency,
    principal: Principal,
):
    character_repository = CharacterRepository(db_session, principal)
    character = await _get_owned_character(
        character_repository, character_id, principal
    )

    await character_repository.toggle_library(character)


@characters.patch(
    "/{character_id}/toggle_favorite",
    response_model=schemas.ToggleCharacterFavoriteResponse,
)
async def toggle_character_favorite(
    character_id: int,
    db_session: DBSessionDependency,
    principal: Principal,
):
    character_repository = CharacterRepository(db_session, principal)
    character = await character_repository.get(character_id)
    if character is None:
        raise NotFoundException("Character not found")
    if not character.in_library and character.user_id != principal.id:
        raise ForbiddenException("Character not available")

    favorited = await character_repository.toggle_favorite(character)

    return schemas.ToggleCharacterFavoriteResponse(favorited=favorited)


@characters.post(
    "/{character_id}/avatar",
    response_model=schemas.UpdateCharacterAvatarResponse,
)
async def add_character_avatar(
    character_id: int,
    db_session: DBSessionDependency,
    principal: Principal,
    avatar: UploadFile = File(...),
):
    character_repository = CharacterRepository(db_session, principal)
    character = await _get_owned_character(
        character_repository, character_id, principal
    )
    if len(character.avatars) >= AVATAR_MAX_COUNT:
        raise HTTPException(
            status.HTTP_400_BAD_REQUEST,
            f"A character can have at most {AVATAR_MAX_COUNT} avatars",
        )

    contents = await read_avatar_upload(avatar)
    image, ext = process_avatar_upload(contents)

    new_avatar = await character_repository.add_avatar(character, ext)

    avatars_dir = Path(configs.AVATARS_DIR + "/characters")
    save_avatar(image, avatars_dir / f"{new_avatar.id}.{ext}")

    return {"success": True, "avatar": _avatar_data(new_avatar)}


@characters.delete(
    "/{character_id}/avatar/{avatar_id}",
    response_model=schemas.DeleteCharacterAvatarResponse,
)
async def delete_character_avatar(
    character_id: int,
    avatar_id: int,
    db_session: DBSessionDependency,
    principal: Principal,
):
    character_repository = CharacterRepository(db_session, principal)
    character = await _get_owned_character(
        character_repository, character_id, principal
    )

    deleted_avatar = await character_repository.delete_avatar(character, avatar_id)
    if deleted_avatar is None:
        raise NotFoundException("Avatar not found")

    avatars_dir = Path(configs.AVATARS_DIR + "/characters")
    (avatars_dir / f"{deleted_avatar.id}.{deleted_avatar.ext}").unlink(missing_ok=True)

    return {"success": True}


@characters.patch(
    "/{character_id}/avatar/{avatar_id}",
    response_model=schemas.SetPrimaryCharacterAvatarResponse,
)
async def set_primary_character_avatar(
    character_id: int,
    avatar_id: int,
    db_session: DBSessionDependency,
    principal: Principal,
):
    character_repository = CharacterRepository(db_session, principal)
    character = await _get_owned_character(
        character_repository, character_id, principal
    )

    avatar = await character_repository.set_primary_avatar(character, avatar_id)
    if avatar is None:
        raise NotFoundException("Avatar not found")

    return {"success": True, "avatar": _avatar_data(avatar)}


async def _can_edit_live(
    db_session: DBSessionDependency, character: Character, principal: Principal
) -> bool:
    is_game_gm = (
        character.game_id is not None
        and character.approved
        and character.user_id != principal.id
        and await PlayerRepository(db_session, principal).is_gm(
            character.game_id, principal.id
        )
    )
    return can_edit_live_fields(character, principal, is_game_gm)


async def _get_owned_character(
    character_repository: CharacterRepository,
    character_id: int,
    principal: Principal,
) -> Character:
    character = await character_repository.get(character_id)
    if character is None:
        raise NotFoundException("Character not found")
    if character.user_id != principal.id:
        raise ForbiddenException("Character not available")

    return character


async def _move_target(
    template_repository: SheetTemplateRepository,
    character: Character,
    template_id: int,
    version_number: int,
) -> tuple[SheetTemplate, SheetTemplateVersion]:
    """The template and version `character` would move to. Moves only go forward:
    to a newer version of the character's own template, or to any version of a
    copy of it. Deleted templates are never a target."""
    sheet_template = await template_repository.get(template_id)
    if sheet_template is None:
        raise NotFoundException("Template not found")
    if (
        not sheet_template.is_public
        and sheet_template.creator_id != template_repository.principal.id
    ):
        raise ForbiddenException("Template not available")

    if sheet_template.id == character.sheet_template_id:
        if version_number <= character.sheet_template_version.number:
            raise ValidationError(
                f"'{character.label}' can only upgrade to a newer version"
            )
    elif not await template_repository.is_copy_of(
        sheet_template.id, character.sheet_template_id
    ):
        raise ValidationError(
            f"'{character.label}' can only change to a copy of its template"
        )

    version = await template_repository.get_published(sheet_template.id, version_number)
    if version is None:
        raise NotFoundException("Template version not found")

    return sheet_template, version


def _avatar_data(avatar) -> schemas.CharacterAvatarData:
    return schemas.CharacterAvatarData(
        id=avatar.id,
        url=f"{configs.AVATARS_ROOT}/characters/{avatar.id}.{avatar.ext}",
        is_primary=avatar.is_primary,
    )


def _character_response(
    character, *, can_edit_live: bool
) -> schemas.GetCharacterResponse:
    template = character.sheet_template

    return schemas.GetCharacterResponse(
        id=character.id,
        user_id=character.user_id,
        label=character.label,
        name=character.name,
        type=character.type,
        values=character.values,
        in_library=character.in_library,
        game_id=character.game_id,
        sheet_template_id=character.sheet_template_id,
        sheet_template=schemas.SheetTemplateData(
            id=template.id,
            name=template.name,
            creator=schemas.UserData(
                id=template.creator.id,
                username=template.creator.username,
                avatar=template.creator.avatar,
            ),
            system=schemas.SystemData(
                id=template.system.id,
                name=template.system.name,
                has_logo=template.system.has_logo,
            ),
        ),
        template_deleted=template.deleted is not None,
        version_id=character.sheet_template_version.id,
        version_number=character.sheet_template_version.number,
        layout=character.sheet_template_version.layout,
        avatars=[_avatar_data(avatar) for avatar in character.avatars],
        can_edit_live=can_edit_live,
    )
