import json
from datetime import UTC, datetime

from sqlalchemy import and_, delete, func, or_, select, update
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload, undefer

from app.character_sheets.character_values import (
    character_name,
    set_live_value,
    validate_character_values,
)
from app.characters.schemas import MAX_VALUES_SIZE
from app.configs import configs
from app.exceptions import ValidationError
from app.models import (
    Character,
    CharacterAvatar,
    CharacterFavorite,
    CharacterSheet,
    CharacterSheetVersion,
    System,
    User,
)


class CharacterRepository:
    def __init__(self, db_session: AsyncSession, principal: User):
        self.db_session = db_session
        self.principal = principal

    async def create(
        self,
        character_sheet_id: int,
        character_sheet_version_id: int,
        label: str,
        type: Character.Type = Character.Type.PC,
    ) -> Character:
        character = Character(
            user_id=self.principal.id,
            character_sheet_id=character_sheet_id,
            character_sheet_version_id=character_sheet_version_id,
            label=label,
            type=type,
        )
        self.db_session.add(character)
        await self.db_session.flush()

        return character

    async def update(
        self,
        character: Character,
        label: str | None = None,
        type: Character.Type | None = None,
        values: dict | None = None,
    ) -> Character:
        if label is not None:
            character.label = label
        if type is not None:
            character.type = type
        if values is not None:
            validate_character_values(
                values, character.character_sheet_version.layout, character.values
            )
            character.values = values
            character.name = character_name(
                values, character.character_sheet_version.layout
            )
        await self.db_session.flush()

        return character

    async def set_live_value(
        self, character: Character, path: list[str | int], value: object
    ) -> Character:
        """Write one `live: true` field's value, leaving the rest of the
        character's values as they are. Raises ``ValidationError`` unless `path`
        names a live field of the pinned layout (see ``set_live_value`` in
        ``character_values``)."""
        layout = character.character_sheet_version.layout
        values = set_live_value(character.values, layout, path, value)
        if len(json.dumps(values)) > MAX_VALUES_SIZE:
            raise ValidationError(
                f"Character values can't exceed {MAX_VALUES_SIZE // 1024} KB"
            )
        # A new dict, so SQLAlchemy sees the JSON column change.
        character.values = values
        character.name = character_name(values, layout)
        await self.db_session.flush()

        return character

    async def move_sheet(
        self,
        character: Character,
        char_sheet: CharacterSheet,
        version: CharacterSheetVersion,
    ) -> Character:
        """Pin the character to `version` of `char_sheet`. Values are kept as
        they are: ones for fields the new version doesn't have stay stored as
        orphans."""
        character.character_sheet = char_sheet
        character.character_sheet_version = version
        # Another sheet's `name` field has a different id.
        character.name = character_name(character.values, version.layout)
        await self.db_session.flush()

        return character

    async def submit_to_game(
        self, character: Character, game_id: int, *, approved: bool = False
    ) -> None:
        """Attach the character to the game, pending the GM's approval unless
        ``approved`` (a GM's own submission needs no approval)."""
        character.game_id = game_id
        character.approved = approved
        await self.db_session.flush()

    async def approve(self, character: Character) -> None:
        character.approved = True
        await self.db_session.flush()

    async def remove_from_game(self, character: Character) -> None:
        """Detach the character from its game, whether pending or approved."""
        character.game_id = None
        character.approved = False
        await self.db_session.flush()

    async def remove_user_characters_from_game(
        self, game_id: int, user_id: int
    ) -> None:
        """Detach every character the user has in the game, e.g. when they leave."""
        await self.db_session.execute(
            update(Character)
            .where(Character.game_id == game_id)
            .where(Character.user_id == user_id)
            .values(game_id=None, approved=False)
            .execution_options(synchronize_session="fetch")
        )
        await self.db_session.flush()

    async def count_approved_in_game(self, game_id: int) -> int:
        """How many of the principal's characters the game's GM has approved."""
        query = (
            select(func.count(Character.id))
            .where(Character.user_id == self.principal.id)
            .where(Character.game_id == game_id)
            .where(Character.approved.is_(True))
        )
        return await self.db_session.scalar(query) or 0

    async def get_in_game(self, game_id: int) -> list[Character]:
        """Every character submitted to the game, pending or approved, by label."""
        query = (
            select(Character)
            .where(Character.game_id == game_id)
            .order_by(Character.label.asc())
        )
        return list(await self.db_session.scalars(query))

    async def get_approved_in_game(self, game_id: int) -> list[Character]:
        """Every approved character in the game, with their owner and avatars.
        Posting as one is narrowed further by the caller."""
        query = (
            select(Character)
            .where(Character.game_id == game_id)
            .where(Character.approved.is_(True))
            .options(selectinload(Character.user), selectinload(Character.avatars))
        )
        return list(await self.db_session.scalars(query))

    async def get_with_avatars(self, id: int) -> Character | None:
        """A live character with its avatars loaded, wherever it sits."""
        query = (
            select(Character)
            .where(Character.id == id)
            .options(selectinload(Character.avatars))
        )
        return await self.db_session.scalar(query)

    async def toggle_library(self, character: Character) -> None:
        character.in_library = not character.in_library
        await self.db_session.flush()

    async def toggle_favorite(self, character: Character) -> bool:
        existing = await self.db_session.get(
            CharacterFavorite, (self.principal.id, character.id)
        )
        if existing:
            await self.db_session.delete(existing)
            await self.db_session.flush()
            return False

        self.db_session.add(
            CharacterFavorite(user_id=self.principal.id, character_id=character.id)
        )
        await self.db_session.flush()
        return True

    async def delete(self, character: Character) -> None:
        character.deleted = datetime.now(UTC)
        character.in_library = False
        await self.db_session.execute(
            delete(CharacterFavorite).where(
                CharacterFavorite.character_id == character.id
            )
        )
        await self.db_session.flush()

    async def get(self, id: int) -> Character | None:
        query = (
            select(Character)
            .where(Character.id == id)
            # The sheet loads even once it's deleted (see `_list_query`).
            .where(Character.deleted.is_(None))
            .execution_options(skip_filter=True)
            .options(
                selectinload(Character.character_sheet).options(
                    # `meta` backs the creator's avatar.
                    selectinload(CharacterSheet.creator).selectinload(User.meta),
                    selectinload(CharacterSheet.system),
                ),
                selectinload(Character.character_sheet_version).options(
                    undefer(CharacterSheetVersion.layout)
                ),
                selectinload(Character.avatars),
            )
        )
        return await self.db_session.scalar(query)

    async def has_character_on_sheet(self, char_sheet_id: int) -> bool:
        """Whether the principal has a character using the sheet, whichever
        version it's pinned to."""
        query = (
            select(Character.id)
            .where(Character.user_id == self.principal.id)
            .where(Character.character_sheet_id == char_sheet_id)
            .limit(1)
        )
        return await self.db_session.scalar(query) is not None

    async def get_on_version(self, version_id: int) -> list[Character]:
        """The principal's characters pinned to a sheet version, by label."""
        query = (
            select(Character)
            .where(Character.user_id == self.principal.id)
            .where(Character.character_sheet_version_id == version_id)
            .order_by(Character.label.asc())
        )
        return list(await self.db_session.scalars(query))

    async def get_many(self, ids: list[int]) -> list[Character]:
        """Like :meth:`get` for several characters at once; missing or deleted
        ones are left out."""
        query = (
            select(Character)
            .where(Character.id.in_(ids))
            .where(Character.deleted.is_(None))
            .execution_options(skip_filter=True)
            .options(
                selectinload(Character.character_sheet),
                selectinload(Character.character_sheet_version),
            )
        )
        return list(await self.db_session.scalars(query))

    def _list_query(
        self,
        search: str | None = None,
        type: Character.Type | None = None,
        system_ids: list[str] | None = None,
        in_game: bool | None = None,
        include_favorited: bool = False,
    ):
        ownership = Character.user_id == self.principal.id
        if include_favorited:
            favorited_in_library = and_(
                Character.in_library.is_(True),
                Character.id.in_(
                    select(CharacterFavorite.character_id).where(
                        CharacterFavorite.user_id == self.principal.id
                    )
                ),
            )
            ownership = or_(ownership, favorited_in_library)
        # A deleted sheet still describes its characters (they keep its system),
        # so the soft-delete filter is skipped (`skip_filter` at execution) and
        # deleted characters are filtered here instead.
        query = (
            select(Character)
            .where(ownership)
            .where(Character.deleted.is_(None))
            .join(Character.character_sheet)
        )
        if search:
            query = query.where(Character.label.ilike(f"%{search}%"))
        if type:
            query = query.where(Character.type == type)
        if system_ids:
            query = query.where(CharacterSheet.system_id.in_(system_ids))
        if in_game is not None:
            query = query.where(
                Character.game_id.is_not(None)
                if in_game
                else Character.game_id.is_(None)
            )
        return query

    async def get_all(
        self,
        search: str | None = None,
        type: Character.Type | None = None,
        system_ids: list[str] | None = None,
        in_game: bool | None = None,
        page: int = 1,
        limit: int = configs.PAGINATE_PER_PAGE,
        include_favorited: bool = False,
    ) -> list[tuple[Character, bool]]:
        favorited = CharacterFavorite.user_id.is_not(None)
        query = (
            self._list_query(search, type, system_ids, in_game, include_favorited)
            .add_columns(favorited.label("favorited"))
            .outerjoin(
                CharacterFavorite,
                and_(
                    CharacterFavorite.character_id == Character.id,
                    CharacterFavorite.user_id == self.principal.id,
                ),
            )
            .join(CharacterSheet.system)
            .order_by(favorited.desc(), System.sort_name.asc(), Character.label.asc())
            .options(
                selectinload(Character.character_sheet).selectinload(
                    CharacterSheet.system
                ),
                selectinload(Character.user),
            )
            .limit(limit)
            .offset((page - 1) * limit)
            .execution_options(skip_filter=True)
        )
        result = await self.db_session.execute(query)
        return [(character, favorited) for character, favorited in result]

    async def count_all(
        self,
        search: str | None = None,
        type: Character.Type | None = None,
        system_ids: list[str] | None = None,
        in_game: bool | None = None,
        include_favorited: bool = False,
    ) -> int:
        query = self._list_query(search, type, system_ids, in_game, include_favorited)
        return (
            await self.db_session.scalar(
                select(func.count())
                .select_from(query.subquery())
                .execution_options(skip_filter=True)
            )
            or 0
        )

    def _library_query(
        self,
        search: str | None = None,
        type: Character.Type | None = None,
        system_ids: list[str] | None = None,
    ):
        query = (
            select(Character)
            .where(Character.in_library.is_(True))
            .where(Character.user_id != self.principal.id)
            .join(Character.character_sheet)
        )
        if search:
            query = query.where(Character.label.ilike(f"%{search}%"))
        if type:
            query = query.where(Character.type == type)
        if system_ids:
            query = query.where(CharacterSheet.system_id.in_(system_ids))
        return query

    async def get_library(
        self,
        search: str | None = None,
        type: Character.Type | None = None,
        system_ids: list[str] | None = None,
        page: int = 1,
        limit: int = configs.PAGINATE_PER_PAGE,
    ) -> list[tuple[Character, bool]]:
        query = (
            self._library_query(search, type, system_ids)
            .add_columns(CharacterFavorite.user_id.is_not(None).label("favorited"))
            .outerjoin(
                CharacterFavorite,
                and_(
                    CharacterFavorite.character_id == Character.id,
                    CharacterFavorite.user_id == self.principal.id,
                ),
            )
            .join(CharacterSheet.system)
            .order_by(System.sort_name.asc(), Character.label.asc())
            .options(
                selectinload(Character.user),
                selectinload(Character.character_sheet).selectinload(
                    CharacterSheet.system
                ),
            )
            .limit(limit)
            .offset((page - 1) * limit)
        )
        result = await self.db_session.execute(query)
        return [(character, favorited) for character, favorited in result]

    async def count_library(
        self,
        search: str | None = None,
        type: Character.Type | None = None,
        system_ids: list[str] | None = None,
    ) -> int:
        query = self._library_query(search, type, system_ids)
        return (
            await self.db_session.scalar(
                select(func.count()).select_from(query.subquery())
            )
            or 0
        )

    async def add_avatar(self, character: Character, ext: str) -> CharacterAvatar:
        avatar = CharacterAvatar(
            character_id=character.id,
            ext=ext,
            is_primary=not character.avatars,
        )
        self.db_session.add(avatar)
        character.avatars.append(avatar)
        await self.db_session.flush()

        return avatar

    async def delete_avatar(
        self, character: Character, avatar_id: int
    ) -> CharacterAvatar | None:
        avatar = next((a for a in character.avatars if a.id == avatar_id), None)
        if avatar is None:
            return None

        character.avatars.remove(avatar)
        await self.db_session.delete(avatar)
        await self.db_session.flush()

        if avatar.is_primary and character.avatars:
            character.avatars[0].is_primary = True
            await self.db_session.flush()

        return avatar

    async def get_avatar(self, avatar_id: int) -> CharacterAvatar | None:
        """An avatar of a live character, whoever owns it."""
        return await self.db_session.scalar(
            select(CharacterAvatar)
            .join(CharacterAvatar.character)
            .where(CharacterAvatar.id == avatar_id)
        )

    async def delete_avatar_by_id(self, avatar_id: int) -> CharacterAvatar | None:
        """Delete any live character's avatar (for staff; ``delete_avatar`` needs
        the owner's character loaded), promoting another to primary if needed."""
        avatar = await self.get_avatar(avatar_id)
        if avatar is None:
            return None
        character = await self.get_with_avatars(avatar.character_id)
        return await self.delete_avatar(character, avatar_id)

    async def set_primary_avatar(
        self, character: Character, avatar_id: int
    ) -> CharacterAvatar | None:
        target = next((a for a in character.avatars if a.id == avatar_id), None)
        if target is None:
            return None

        for avatar in character.avatars:
            avatar.is_primary = avatar.id == avatar_id

        await self.db_session.flush()

        return target
