from pathlib import Path

from sqlalchemy.ext.asyncio import AsyncSession

from app.configs import configs
from app.exceptions import (
    ConflictException,
    ForbiddenException,
    NotFoundException,
    ValidationError,
)
from app.helpers.avatars import process_avatar_upload, save_avatar
from app.models import Game, NPCImage, QuickNPC, User
from app.quick_npcs.schemas import (
    BulkNPCUpdateInput,
    NPCData,
    NPCImageData,
    PostedNPCInput,
    UpdateNPCInput,
)
from app.repositories import NPCOwner, PlayerRepository, QuickNPCRepository


def npc_image_url(image: NPCImage) -> str:
    return f"{configs.AVATARS_ROOT}/npcs/{image.id}.{image.ext}"


def build_image_data(image: NPCImage) -> NPCImageData:
    return NPCImageData(id=image.id, url=npc_image_url(image))


def can_edit_npc(npc: QuickNPC, principal: User, is_gm: bool) -> bool:
    """Personal NPCs can't be edited by anyone (there is no management UI for the
    personal library); a game's pairs are for its GMs and whoever made them."""
    if npc.user_id is not None:
        return False
    return is_gm or npc.created_by == principal.id


def build_npc_data(
    npc: QuickNPC,
    principal: User,
    is_gm: bool = False,
    access: dict[int, list[int]] | None = None,
) -> NPCData:
    """``access`` (from ``get_access``) is only passed for the primary GM, who is
    the only one shown who has access."""
    return NPCData(
        id=npc.id,
        name=npc.name,
        image=build_image_data(npc.image) if npc.image is not None else None,
        last_used_at=npc.last_used_at,
        can_edit=can_edit_npc(npc, principal, is_gm),
        tags=[tag.name for tag in npc.tags],
        access_user_ids=access.get(npc.id, []) if access is not None else None,
    )


def access_scope(game: Game, principal: User) -> int | None:
    """The user id to filter a game's NPCs by, or ``None`` for the primary GM, who
    can use every NPC without an access row."""
    return None if principal.id == game.gm_id else principal.id


async def build_game_npcs(
    npc_repository: QuickNPCRepository,
    game: Game,
    principal: User,
    is_gm: bool,
    npcs: list[QuickNPC],
) -> list[NPCData]:
    access = (
        await npc_repository.get_access([npc.id for npc in npcs])
        if principal.id == game.gm_id
        else None
    )
    return [build_npc_data(npc, principal, is_gm, access) for npc in npcs]


async def get_npc_or_404(
    npc_repository: QuickNPCRepository,
    owner: NPCOwner,
    npc_id: int,
    accessible_to: int | None = None,
) -> QuickNPC:
    npc = await npc_repository.get_npc(npc_id)
    if not npc or not owner.owns(npc):
        raise NotFoundException("NPC not found")
    if accessible_to is not None and not await npc_repository.live_ids(
        owner, [npc_id], accessible_to
    ):
        raise NotFoundException("NPC not found")
    return npc


async def require_grantable_users(
    db_session: AsyncSession, game: Game, principal: User, user_ids: list[int]
) -> list[int]:
    """``user_ids`` without the primary GM (who needs no row), once checked to be
    accepted players of the game."""
    ids = set(user_ids) - {game.gm_id}
    accepted = await PlayerRepository(db_session, principal=principal).get_accepted_ids(
        game.id, ids
    )
    if ids - accepted:
        raise ValidationError("Only players of this game can be given access to NPCs")
    return sorted(ids)


async def create_game_npc(
    db_session: AsyncSession,
    npc_repository: QuickNPCRepository,
    game: Game,
    principal: User,
    data: PostedNPCInput,
    image: NPCImage | None,
) -> QuickNPC:
    """The game's NPC for this name + image, made if need be. An existing one is
    returned as it is (``data``'s tags and access are not merged into it), but only
    to someone who can already use it. A new one is open to its creator, plus
    ``access_user_ids`` when the primary GM sends them."""
    is_primary = principal.id == game.gm_id
    if data.access_user_ids is not None and not is_primary:
        raise ForbiddenException("Only the primary GM can choose who can use an NPC")
    grantees = (
        await require_grantable_users(db_session, game, principal, data.access_user_ids)
        if data.access_user_ids is not None
        else []
    )
    npc_repository.clean_tag_names(data.tags)

    owner = NPCOwner.game(game.id)
    existing = await npc_repository.find_live(
        owner, data.name, image.id if image is not None else None
    )
    if existing is not None:
        if not is_primary and not await npc_repository.live_ids(
            owner, [existing.id], principal.id
        ):
            raise ConflictException("An NPC with that name and image already exists")
        return existing

    npc = await npc_repository.get_or_create(owner, data.name, image)
    if data.tags:
        await npc_repository.set_tags(npc, data.tags)
    await npc_repository.grant([npc.id], grantees if is_primary else [principal.id])
    return npc


async def load_game_npcs_for_bulk(
    npc_repository: QuickNPCRepository, game: Game, principal: User, npc_ids: list[int]
) -> list[QuickNPC]:
    """The live NPCs for ``npc_ids`` in request order; 404 unless every one is a
    live NPC of the game the principal can use."""
    found = {
        npc.id: npc
        for npc in await npc_repository.get_live_many(
            NPCOwner.game(game.id), npc_ids, access_scope(game, principal)
        )
    }
    if len(found) != len(npc_ids):
        raise NotFoundException("NPC not found")
    return [found[npc_id] for npc_id in npc_ids]


def require_can_edit_all(
    npcs: list[QuickNPC], principal: User, is_gm: bool, action: str
) -> None:
    if not all(can_edit_npc(npc, principal, is_gm) for npc in npcs):
        raise ForbiddenException(
            f"Only game masters or its creator can {action} an NPC"
        )


async def update_game_npc_fields(
    db_session: AsyncSession,
    npc_repository: QuickNPCRepository,
    game: Game,
    principal: User,
    npc: QuickNPC,
    data: UpdateNPCInput,
) -> QuickNPC:
    """A PATCH of a game NPC: name and image, then tags and access when sent."""
    if data.access_user_ids is not None and principal.id != game.gm_id:
        raise ForbiddenException("Only the primary GM can choose who can use an NPC")
    grantees = (
        await require_grantable_users(db_session, game, principal, data.access_user_ids)
        if data.access_user_ids is not None
        else None
    )
    if data.tags is not None:
        npc_repository.clean_tag_names(data.tags)

    npc = await update_npc(npc_repository, NPCOwner.game(game.id), npc, data)
    if data.tags is not None:
        await npc_repository.set_tags(npc, data.tags)
    if grantees is not None:
        await npc_repository.set_access(npc, grantees)
    return npc


async def bulk_update_game_npcs(
    db_session: AsyncSession,
    npc_repository: QuickNPCRepository,
    game: Game,
    principal: User,
    is_gm: bool,
    data: BulkNPCUpdateInput,
) -> list[QuickNPC]:
    """Apply a bulk edit all-or-nothing: tags to anyone who can edit every NPC,
    access to the primary GM only."""
    npcs = await load_game_npcs_for_bulk(npc_repository, game, principal, data.npc_ids)
    changes_access = bool(data.grant_user_ids or data.revoke_user_ids)
    if changes_access and principal.id != game.gm_id:
        raise ForbiddenException("Only the primary GM can choose who can use an NPC")
    changes_tags = bool(data.add_tags or data.remove_tags)
    if changes_tags:
        require_can_edit_all(npcs, principal, is_gm, "edit")
    grantees = await require_grantable_users(
        db_session, game, principal, data.grant_user_ids
    )
    npc_repository.clean_tag_names(data.add_tags)

    ids = [npc.id for npc in npcs]
    if changes_tags:
        await npc_repository.change_tags(game.id, npcs, data.add_tags, data.remove_tags)
    await npc_repository.grant(ids, grantees)
    await npc_repository.revoke(
        ids, [u for u in data.revoke_user_ids if u != game.gm_id]
    )
    return npcs


async def bulk_delete_game_npcs(
    npc_repository: QuickNPCRepository,
    game: Game,
    principal: User,
    is_gm: bool,
    npc_ids: list[int],
) -> None:
    npcs = await load_game_npcs_for_bulk(npc_repository, game, principal, npc_ids)
    require_can_edit_all(npcs, principal, is_gm, "delete")
    await npc_repository.delete_many(npcs)


async def give_npc_access_to_all(
    db_session: AsyncSession, principal: User, game_id: int, user_id: int
) -> None:
    """A user who becomes a GM, or the old primary GM, can use every NPC."""
    await QuickNPCRepository(db_session, principal=principal).grant_user_all(
        game_id, user_id
    )


async def drop_npc_access(
    db_session: AsyncSession, principal: User, game_id: int, user_id: int
) -> None:
    """A user who stops being a GM or a member keeps no NPC access."""
    await QuickNPCRepository(db_session, principal=principal).revoke_user_all(
        game_id, user_id
    )


async def require_npc_image(
    npc_repository: QuickNPCRepository, owner: NPCOwner, image_id: int
) -> NPCImage:
    """An image from the owner's library, as named in a request body."""
    image = await npc_repository.get_image(image_id)
    if not image or not owner.owns(image):
        raise ValidationError(
            "That image isn't in this game's library"
            if owner.game_id is not None
            else "That image isn't in your library"
        )
    return image


async def store_npc_image(
    npc_repository: QuickNPCRepository, owner: NPCOwner, contents: bytes
) -> NPCImageData:
    image, ext = process_avatar_upload(contents)
    npc_image = await npc_repository.create_image(owner, ext)
    save_avatar(image, Path(configs.AVATARS_DIR + "/npcs") / f"{npc_image.id}.{ext}")
    return build_image_data(npc_image)


async def update_npc(
    npc_repository: QuickNPCRepository,
    owner: NPCOwner,
    npc: QuickNPC,
    data: UpdateNPCInput,
) -> QuickNPC:
    """Apply a PATCH: an absent field is left alone, a null ``image_id`` drops
    the image."""
    if "name" in data.model_fields_set and data.name is None:
        raise ValidationError("An NPC needs a name")
    name = data.name if data.name is not None else npc.name
    image = npc.image
    if "image_id" in data.model_fields_set:
        image = (
            await require_npc_image(npc_repository, owner, data.image_id)
            if data.image_id is not None
            else None
        )
    return await npc_repository.update(npc, name, image)
