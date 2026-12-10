from dataclasses import dataclass
from datetime import UTC, datetime
from typing import Self

from sqlalchemy import ColumnElement, delete, exists, func, literal, select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.exceptions import ConflictException, ValidationError
from app.models import NPCImage, NPCTag, QuickNPC, QuickNPCAccess, QuickNPCTag, User

MAX_TAGS_PER_NPC = 20
RESERVED_TAG = "Untagged"


@dataclass(frozen=True)
class NPCOwner:
    """Whose library a quick NPC or image belongs to: a game's (shared by its
    players) or a user's. Exactly one of the two is set."""

    game_id: int | None = None
    user_id: int | None = None

    @classmethod
    def game(cls, game_id: int) -> Self:
        return cls(game_id=game_id)

    @classmethod
    def user(cls, user_id: int) -> Self:
        return cls(user_id=user_id)

    def clause(self, model: type[QuickNPC] | type[NPCImage]) -> ColumnElement[bool]:
        """The ``WHERE`` condition for rows of ``model`` this owner holds."""
        if self.game_id is not None:
            return model.game_id == self.game_id
        return model.user_id == self.user_id

    def owns(self, row: QuickNPC | NPCImage) -> bool:
        return row.game_id == self.game_id and row.user_id == self.user_id


class QuickNPCRepository:
    """A quick NPC image library and its NPCs (name + optional image), for one
    ``NPCOwner`` at a time.

    ``QuickNPC`` has no ``SoftDeleteMixin`` (old posts must still load a deleted
    NPC), so every lookup here filters ``deleted IS NULL`` itself.
    """

    def __init__(self, db_session: AsyncSession, principal: User):
        self.db_session = db_session
        self.principal = principal

    async def get_images(self, owner: NPCOwner) -> list[NPCImage]:
        """The owner's library images, newest first."""
        result = await self.db_session.scalars(
            select(NPCImage)
            .where(owner.clause(NPCImage))
            .order_by(NPCImage.created_at.desc(), NPCImage.id.desc())
        )
        return list(result)

    async def get_image(self, image_id: int) -> NPCImage | None:
        return await self.db_session.get(NPCImage, image_id)

    async def create_image(self, owner: NPCOwner, ext: str) -> NPCImage:
        image = NPCImage(
            game_id=owner.game_id,
            user_id=owner.user_id,
            ext=ext,
            uploaded_by=self.principal.id,
        )
        self.db_session.add(image)
        await self.db_session.flush()
        return image

    async def remove_image(self, image: NPCImage) -> None:
        """Delete a library image. NPCs using it lose their image; one that would
        then duplicate a live NPC with the same name and no image is deleted."""
        using = await self.db_session.scalars(
            select(QuickNPC).where(
                QuickNPC.image_id == image.id, QuickNPC.deleted.is_(None)
            )
        )
        for npc in list(using):
            owner = NPCOwner(game_id=npc.game_id, user_id=npc.user_id)
            if await self.find_live(owner, npc.name, None) is not None:
                await self.delete_many([npc])
            npc.image = None
            await self.db_session.flush()
        await self.db_session.delete(image)
        await self.db_session.flush()

    async def get_npcs(
        self, owner: NPCOwner, accessible_to: int | None = None
    ) -> list[QuickNPC]:
        """The owner's live NPCs, most recently used first, then by name. With
        ``accessible_to``, only those that user has an access row for."""
        query = (
            select(QuickNPC)
            .where(owner.clause(QuickNPC), QuickNPC.deleted.is_(None))
            .order_by(
                QuickNPC.last_used_at.desc().nulls_last(),
                QuickNPC.name,
                QuickNPC.id,
            )
        )
        if accessible_to is not None:
            query = query.where(self._has_access(accessible_to))
        return list(await self.db_session.scalars(query))

    @staticmethod
    def _has_access(user_id: int) -> ColumnElement[bool]:
        return exists().where(
            QuickNPCAccess.npc_id == QuickNPC.id, QuickNPCAccess.user_id == user_id
        )

    async def get_npc(self, npc_id: int) -> QuickNPC | None:
        """A live NPC by id."""
        return await self.db_session.scalar(
            select(QuickNPC).where(QuickNPC.id == npc_id, QuickNPC.deleted.is_(None))
        )

    async def get_many(self, npc_ids: list[int]) -> list[QuickNPC]:
        """The NPCs with these ids, deleted ones included (old posts still show
        their speakers)."""
        if not npc_ids:
            return []
        result = await self.db_session.scalars(
            select(QuickNPC).where(QuickNPC.id.in_(npc_ids))
        )
        return list(result)

    async def live_ids(
        self,
        owner: NPCOwner,
        npc_ids: list[int],
        accessible_to: int | None = None,
    ) -> set[int]:
        """Which of ``npc_ids`` are live NPCs in the owner's library (and, with
        ``accessible_to``, that user has an access row for)."""
        if not npc_ids:
            return set()
        query = select(QuickNPC.id).where(
            owner.clause(QuickNPC),
            QuickNPC.id.in_(npc_ids),
            QuickNPC.deleted.is_(None),
        )
        if accessible_to is not None:
            query = query.where(self._has_access(accessible_to))
        return set(await self.db_session.scalars(query))

    async def get_live_many(
        self,
        owner: NPCOwner,
        npc_ids: list[int],
        accessible_to: int | None = None,
    ) -> list[QuickNPC]:
        """The live NPCs among ``npc_ids`` in the owner's library (and, with
        ``accessible_to``, that user has an access row for)."""
        if not npc_ids:
            return []
        query = select(QuickNPC).where(
            owner.clause(QuickNPC),
            QuickNPC.id.in_(npc_ids),
            QuickNPC.deleted.is_(None),
        )
        if accessible_to is not None:
            query = query.where(self._has_access(accessible_to))
        return list(await self.db_session.scalars(query))

    async def find_live(
        self, owner: NPCOwner, name: str, image_id: int | None
    ) -> QuickNPC | None:
        """The owner's live NPC with exactly this name and image (``None`` matches
        no image)."""
        return await self.db_session.scalar(
            select(QuickNPC).where(
                owner.clause(QuickNPC),
                QuickNPC.name == name,
                QuickNPC.image_id.is_not_distinct_from(image_id),
                QuickNPC.deleted.is_(None),
            )
        )

    async def get_or_create(
        self, owner: NPCOwner, name: str, image: NPCImage | None
    ) -> QuickNPC:
        """The live NPC for this name + image, made if there isn't one yet."""
        image_id = image.id if image is not None else None
        existing = await self.find_live(owner, name, image_id)
        if existing is not None:
            return existing

        npc = QuickNPC(
            game_id=owner.game_id,
            user_id=owner.user_id,
            name=name,
            image=image,
            created_by=self.principal.id,
        )
        try:
            # A savepoint, so losing a race to the unique index doesn't poison the
            # request's transaction.
            async with self.db_session.begin_nested():
                self.db_session.add(npc)
                await self.db_session.flush()
        except IntegrityError:
            existing = await self.find_live(owner, name, image_id)
            if existing is None:
                raise
            return existing
        await self.db_session.refresh(npc, ["tags"])
        return npc

    async def update(
        self,
        npc: QuickNPC,
        name: str,
        image: NPCImage | None,
    ) -> QuickNPC:
        """Rename and/or re-image the NPC. Raises ``ConflictException`` if another
        live NPC already has the resulting pair."""
        image_id = image.id if image is not None else None
        owner = NPCOwner(game_id=npc.game_id, user_id=npc.user_id)
        clash = await self.find_live(owner, name, image_id)
        if clash is not None and clash.id != npc.id:
            raise ConflictException("An NPC with that name and image already exists")

        npc.name = name
        npc.image = image
        await self.db_session.flush()
        return npc

    async def mark_used(self, npc: QuickNPC) -> None:
        npc.last_used_at = datetime.now(UTC)
        await self.db_session.flush()

    async def delete(self, npc: QuickNPC) -> None:
        await self.delete_many([npc])

    async def delete_many(self, npcs: list[QuickNPC]) -> None:
        """Soft delete NPCs, dropping their tag links and any tag left unused."""
        if not npcs:
            return
        now = datetime.now(UTC)
        for npc in npcs:
            npc.deleted = now
        ids = [npc.id for npc in npcs]
        await self.db_session.execute(
            delete(QuickNPCTag).where(QuickNPCTag.npc_id.in_(ids))
        )
        await self.db_session.flush()
        await self._delete_orphan_tags({npc.game_id for npc in npcs if npc.game_id})
        for npc in npcs:
            await self.db_session.refresh(npc, ["tags"])

    @staticmethod
    def clean_tag_names(names: list[str]) -> list[str]:
        """Trimmed, de-duplicated (case-sensitively), in the given order."""
        cleaned = list(dict.fromkeys(name.strip() for name in names))
        if RESERVED_TAG in cleaned:
            raise ValidationError(f'"{RESERVED_TAG}" is reserved and can\'t be a tag')
        return cleaned

    async def _get_or_create_tags(self, game_id: int, names: list[str]) -> list[NPCTag]:
        names = self.clean_tag_names(names)
        if not names:
            return []
        await self.db_session.execute(
            insert(NPCTag)
            .values([{"game_id": game_id, "name": name} for name in names])
            .on_conflict_do_nothing(index_elements=[NPCTag.game_id, NPCTag.name])
        )
        result = await self.db_session.scalars(
            select(NPCTag).where(NPCTag.game_id == game_id, NPCTag.name.in_(names))
        )
        return list(result)

    async def _delete_orphan_tags(self, game_ids: set[int]) -> None:
        if not game_ids:
            return
        await self.db_session.execute(
            delete(NPCTag).where(
                NPCTag.game_id.in_(game_ids),
                ~exists().where(QuickNPCTag.tag_id == NPCTag.id),
            )
        )

    async def _require_tag_cap(self, npc_ids: list[int]) -> None:
        over = await self.db_session.scalar(
            select(QuickNPCTag.npc_id)
            .where(QuickNPCTag.npc_id.in_(npc_ids))
            .group_by(QuickNPCTag.npc_id)
            .having(func.count() > MAX_TAGS_PER_NPC)
            .limit(1)
        )
        if over is not None:
            raise ValidationError(f"An NPC can have at most {MAX_TAGS_PER_NPC} tags")

    async def set_tags(self, npc: QuickNPC, names: list[str]) -> None:
        """Make ``names`` the NPC's exact set of tags."""
        tags = await self._get_or_create_tags(npc.game_id, names)
        if len(tags) > MAX_TAGS_PER_NPC:
            raise ValidationError(f"An NPC can have at most {MAX_TAGS_PER_NPC} tags")
        await self.db_session.execute(
            delete(QuickNPCTag).where(
                QuickNPCTag.npc_id == npc.id,
                QuickNPCTag.tag_id.not_in([tag.id for tag in tags]),
            )
        )
        await self._link_tags([npc.id], tags)
        await self._delete_orphan_tags({npc.game_id})
        await self.db_session.flush()
        await self.db_session.refresh(npc, ["tags"])

    async def change_tags(
        self,
        game_id: int,
        npcs: list[QuickNPC],
        add: list[str],
        remove: list[str],
    ) -> None:
        """Add and remove tags (by name) across several NPCs of one game."""
        ids = [npc.id for npc in npcs]
        if remove:
            doomed = select(NPCTag.id).where(
                NPCTag.game_id == game_id, NPCTag.name.in_(remove)
            )
            await self.db_session.execute(
                delete(QuickNPCTag).where(
                    QuickNPCTag.npc_id.in_(ids), QuickNPCTag.tag_id.in_(doomed)
                )
            )
        tags = await self._get_or_create_tags(game_id, add)
        await self._link_tags(ids, tags)
        await self.db_session.flush()
        await self._require_tag_cap(ids)
        await self._delete_orphan_tags({game_id})
        await self.db_session.flush()
        for npc in npcs:
            await self.db_session.refresh(npc, ["tags"])

    async def _link_tags(self, npc_ids: list[int], tags: list[NPCTag]) -> None:
        rows = [{"npc_id": n, "tag_id": t.id} for n in npc_ids for t in tags]
        if rows:
            await self.db_session.execute(
                insert(QuickNPCTag).values(rows).on_conflict_do_nothing()
            )

    async def get_tag_names(
        self, game_id: int, accessible_to: int | None = None
    ) -> list[str]:
        """Names of the tags on the game's live NPCs (only those ``accessible_to``
        the user, when given), sorted."""
        query = (
            select(NPCTag.name)
            .join(QuickNPCTag, QuickNPCTag.tag_id == NPCTag.id)
            .join(QuickNPC, QuickNPC.id == QuickNPCTag.npc_id)
            .where(NPCTag.game_id == game_id, QuickNPC.deleted.is_(None))
            .distinct()
            .order_by(NPCTag.name)
        )
        if accessible_to is not None:
            query = query.where(self._has_access(accessible_to))
        return list(await self.db_session.scalars(query))

    async def get_access(self, npc_ids: list[int]) -> dict[int, list[int]]:
        """User ids holding an access row, by NPC id (every id is a key)."""
        access: dict[int, list[int]] = {npc_id: [] for npc_id in npc_ids}
        if not npc_ids:
            return access
        rows = await self.db_session.execute(
            select(QuickNPCAccess.npc_id, QuickNPCAccess.user_id)
            .where(QuickNPCAccess.npc_id.in_(npc_ids))
            .order_by(QuickNPCAccess.user_id)
        )
        for npc_id, user_id in rows:
            access[npc_id].append(user_id)
        return access

    async def grant(self, npc_ids: list[int], user_ids: list[int]) -> None:
        rows = [{"npc_id": n, "user_id": u} for n in npc_ids for u in user_ids]
        if rows:
            await self.db_session.execute(
                insert(QuickNPCAccess).values(rows).on_conflict_do_nothing()
            )

    async def revoke(self, npc_ids: list[int], user_ids: list[int]) -> None:
        if npc_ids and user_ids:
            await self.db_session.execute(
                delete(QuickNPCAccess).where(
                    QuickNPCAccess.npc_id.in_(npc_ids),
                    QuickNPCAccess.user_id.in_(user_ids),
                )
            )

    async def set_access(self, npc: QuickNPC, user_ids: list[int]) -> None:
        """Make ``user_ids`` the NPC's exact set of users with an access row."""
        await self.db_session.execute(
            delete(QuickNPCAccess).where(
                QuickNPCAccess.npc_id == npc.id,
                QuickNPCAccess.user_id.not_in(user_ids),
            )
        )
        await self.grant([npc.id], user_ids)
        await self.db_session.flush()

    async def grant_user_all(self, game_id: int, user_id: int) -> None:
        """Give the user access to every live NPC of the game."""
        await self.db_session.execute(
            insert(QuickNPCAccess)
            .from_select(
                ["npc_id", "user_id"],
                select(QuickNPC.id, literal(user_id)).where(
                    QuickNPC.game_id == game_id, QuickNPC.deleted.is_(None)
                ),
            )
            .on_conflict_do_nothing()
        )

    async def revoke_user_all(self, game_id: int, user_id: int) -> None:
        """Take away the user's access to every NPC of the game."""
        await self.db_session.execute(
            delete(QuickNPCAccess).where(
                QuickNPCAccess.user_id == user_id,
                QuickNPCAccess.npc_id.in_(
                    select(QuickNPC.id).where(QuickNPC.game_id == game_id)
                ),
            )
        )
