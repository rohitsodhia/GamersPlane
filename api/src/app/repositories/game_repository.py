import uuid
from dataclasses import dataclass
from datetime import datetime, timezone
from typing import Literal

from sqlalchemy import func, select, update
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.configs import configs
from app.models import (
    FavoriteGame,
    Forum,
    Game,
    Player,
    Role,
    RolePermission,
    System,
    Thread,
    User,
    UserRole,
)
from app.repositories.forum_repository import ForumRepository
from app.repositories.player_repository import PlayerRepository

GAMES_ROOT_FORUM_ID = 2

Verbs = RolePermission.ValidPermissions

# Granted on the game's root forum, so they cascade to all its subforums.
GM_FORUM_VERBS = (Verbs.FORUM_MODERATE,)
PLAYER_FORUM_VERBS = (
    Verbs.FORUM_READ,
    Verbs.FORUM_WRITE,
    Verbs.FORUM_EDIT,
    Verbs.FORUM_CREATE_THREAD,
    Verbs.FORUM_DELETE,
    Verbs.FORUM_ADD_ROLLS,
    Verbs.FORUM_ADD_DRAWS,
)


@dataclass
class BrowseFilters:
    search: str | None = None
    system_ids: list[str] | None = None
    status: Game.Statuses | None = None
    freq_op: Literal["gte", "lte", "eq"] | None = None
    posts_per_week: int | None = None


class GameRepository:
    def __init__(self, db_session: AsyncSession, principal: User):
        self.db_session = db_session
        self.principal = principal

    async def get(self, game_id: int) -> Game | None:
        return await self.db_session.scalar(
            select(Game)
            .where(Game.id == game_id)
            .options(
                selectinload(Game.gm),
                selectinload(Game.system),
                selectinload(Game.allowed_char_sheets),
            )
        )

    async def get_player_games(self, user_id: int) -> list[Game]:
        query = (
            select(Game)
            .join(
                Player,
                (Player.game_id == Game.id)
                & (Player.user_id == user_id)
                & (Player.state == Player.States.ACCEPTED),
            )
            .options(selectinload(Game.gm), selectinload(Game.system))
            .order_by(Game.title.asc())
        )
        return list(await self.db_session.scalars(query))

    async def get_forum_listed_game_ids(self, user_id: int) -> set[int]:
        """Games whose forums show in the forum index for this user.

        The games forum holds every game's forum, far too many to list, so the
        index only shows unretired games the user plays in or has favorited.
        """
        played = select(Player.game_id).where(
            Player.user_id == user_id, Player.state == Player.States.ACCEPTED
        )
        favorited = select(FavoriteGame.game_id).where(FavoriteGame.user_id == user_id)
        rows = await self.db_session.scalars(
            select(Game.id).where(
                Game.retired.is_(None),
                Game.id.in_(played) | Game.id.in_(favorited),
            )
        )
        return set(rows)

    def _browse_query(self, filters: BrowseFilters):
        query = select(Game).order_by(Game.title.asc())
        if self.principal is not None:
            query = query.where(
                ~select(Player.game_id)
                .where(
                    Player.game_id == Game.id,
                    Player.user_id == self.principal.id,
                    Player.state == Player.States.ACCEPTED,
                )
                .exists()
            )
        if filters.system_ids:
            query = query.where(Game.system_id.in_(filters.system_ids))
        if filters.search:
            query = query.where(Game.title.ilike(f"%{filters.search}%"))
        if filters.status is not None:
            query = query.where(Game.status == filters.status)
        if filters.freq_op is not None and filters.posts_per_week is not None:
            compare = {
                "gte": Game.posts_per_week >= filters.posts_per_week,
                "lte": Game.posts_per_week <= filters.posts_per_week,
                "eq": Game.posts_per_week == filters.posts_per_week,
            }[filters.freq_op]
            query = query.where(compare)
        return query

    async def get_browse(
        self,
        filters: BrowseFilters,
        page: int = 1,
        limit: int = configs.PAGINATE_PER_PAGE,
    ) -> list[Game]:
        query = (
            self._browse_query(filters)
            .options(selectinload(Game.gm), selectinload(Game.system))
            .limit(limit)
            .offset((page - 1) * limit)
        )
        return list(await self.db_session.scalars(query))

    async def count_browse(self, filters: BrowseFilters) -> int:
        query = self._browse_query(filters)
        return (
            await self.db_session.scalar(
                select(func.count()).select_from(query.subquery())
            )
            or 0
        )

    async def get_latest(
        self, system_id: str | None, limit: int, exclude_user_id: int | None = None
    ) -> list[Game]:
        """The newest unretired games. ``exclude_user_id`` leaves out games that
        user has a player row in, whatever its state (invited, applied, accepted)."""
        query = (
            select(Game)
            .where(Game.retired.is_(None))
            .options(selectinload(Game.gm), selectinload(Game.system))
            .order_by(Game.created.desc(), Game.id.desc())
            .limit(limit)
        )
        if system_id:
            query = query.where(Game.system_id == system_id)
        if exclude_user_id is not None:
            query = query.where(
                ~select(Player.game_id)
                .where(Player.game_id == Game.id, Player.user_id == exclude_user_id)
                .exists()
            )
        return list(await self.db_session.scalars(query))

    async def get_game_forum_ids(self, game_ids: list[int]) -> set[int]:
        """Every live forum of the given games: their root forums and subforums."""
        if not game_ids:
            return set()
        return set(
            await self.db_session.scalars(
                select(Forum.id).where(
                    Forum.game_id.in_(game_ids), Forum.deleted.is_(None)
                )
            )
        )

    async def get_last_activity(self, game_ids: list[int]) -> dict[int, datetime]:
        """When each game last had a post, across its forum and subforums. Games
        without posts are left out."""
        if not game_ids:
            return {}
        rows = await self.db_session.execute(
            select(Forum.game_id, func.max(Thread.last_post_at))
            .join(Thread, Thread.forum_id == Forum.id)
            .where(
                Forum.game_id.in_(game_ids),
                Forum.deleted.is_(None),
                Thread.deleted.is_(None),
                Thread.last_post_at.is_not(None),
            )
            .group_by(Forum.game_id)
        )
        return dict(rows.all())

    async def get_player_counts(self, game_ids: list[int]) -> dict[int, int]:
        if not game_ids:
            return {}
        rows = await self.db_session.execute(
            select(Player.game_id, func.count())
            .where(
                Player.game_id.in_(game_ids),
                Player.state == Player.States.ACCEPTED,
                Player.is_gm.is_(False),
            )
            .group_by(Player.game_id)
        )
        return dict(rows.all())

    async def get_principal_gm_game_ids(self, game_ids: list[int]) -> set[int]:
        if self.principal is None or not game_ids:
            return set()
        rows = await self.db_session.scalars(
            select(Player.game_id).where(
                Player.game_id.in_(game_ids),
                Player.user_id == self.principal.id,
                Player.is_gm.is_(True),
            )
        )
        return set(rows)

    async def exists(self, game_id: int) -> bool:
        return (
            await self.db_session.scalar(select(Game.id).where(Game.id == game_id))
        ) is not None

    async def create(
        self,
        title: str,
        system_id: str,
        allowed_char_sheets: list[str],
        gm_id: int,
        post_frequency: str,
        num_players: int,
        chars_per_player: int,
        description: dict | None,
        char_gen_info: dict | None,
        public: bool,
        recruitment_thread_id: int | None,
        advanced_options: dict | None,
    ) -> Game:
        char_sheets = await self.db_session.scalars(
            select(System).where(System.id.in_(allowed_char_sheets))
        )

        forum_repository = ForumRepository(self.db_session, principal=self.principal)
        root_forum = await forum_repository.add(
            title=title,
            forum_type=Forum.ForumTypes.FORUM,
            parent_id=GAMES_ROOT_FORUM_ID,
        )

        # Role names are created from the game's id, which doesn't exist until the
        # game row is flushed, so start with placeholders and rename them after.
        # Grants are attached before the roles' first flush, while `grants` can
        # still be appended to without a lazy load.
        gm_role = Role(name=f"pending-role-{uuid.uuid4()}", owner_id=gm_id)
        player_role = Role(name=f"pending-role-{uuid.uuid4()}", owner_id=gm_id)
        for role, verbs in (
            (gm_role, GM_FORUM_VERBS),
            (player_role, PLAYER_FORUM_VERBS),
        ):
            for verb in verbs:
                role.grant(
                    verb,
                    scope_type=RolePermission.ScopeTypes.FORUM,
                    scope_id=root_forum.id,
                )
        self.db_session.add_all([gm_role, player_role])
        await self.db_session.flush()
        self.db_session.add(UserRole(user_id=gm_id, role_id=gm_role.id))

        game = Game(
            title=title,
            system_id=system_id,
            allowed_char_sheets=list(char_sheets),
            gm_id=gm_id,
            num_players=num_players,
            chars_per_player=chars_per_player,
            description=description,
            char_gen_info=char_gen_info,
            root_forum_id=root_forum.id,
            gm_role_id=gm_role.id,
            player_role_id=player_role.id,
            public=public,
            recruitment_thread_id=recruitment_thread_id,
            advanced_options=advanced_options,
        )
        game.post_frequency = post_frequency
        self.db_session.add(game)
        await self.db_session.flush()

        gm_role.name = f"GM Role - Game #{game.id}"
        player_role.name = f"Player Role - Game #{game.id}"
        gm_role.game_role = game.id
        player_role.game_role = game.id
        root_forum.game_id = game.id
        await self.db_session.flush()

        player_repository = PlayerRepository(self.db_session, principal=self.principal)
        await player_repository.attach_player_to_game(
            game.id, gm_id, is_gm=True, state=Player.States.ACCEPTED
        )

        return game

    async def update(self, game: Game, **kwargs) -> Game:
        for key, value in kwargs.items():
            setattr(game, key, value)
        # The game's forum is named after it and can't be renamed on its own.
        if "title" in kwargs:
            root_forum = await self.db_session.get(Forum, game.root_forum_id)
            root_forum.title = game.title
        await self.db_session.flush()
        return game

    async def transfer_primary_gm(self, game: Game, new_gm_id: int) -> None:
        game.gm_id = new_gm_id
        await self.db_session.execute(
            update(Role).where(Role.game_role == game.id).values(owner_id=new_gm_id)
        )
        await self.db_session.flush()
        self.db_session.expire(game, ["gm"])

    async def toggle_retire(self, game: Game) -> None:
        if game.retired:
            game.retired = None
        else:
            game.status = Game.Statuses.CLOSED
            game.retired = datetime.now(timezone.utc)

        await self.db_session.flush()
