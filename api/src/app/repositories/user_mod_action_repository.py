from collections.abc import Sequence

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.models import UserModAction

Types = UserModAction.Types


class UserModActionRepository:
    def __init__(self, db_session: AsyncSession):
        self.db_session = db_session

    async def create(
        self, user_id: int, actor_id: int, action_type: Types, body: str | None = None
    ) -> UserModAction:
        action = UserModAction(
            user_id=user_id, actor_id=actor_id, action_type=action_type, body=body
        )
        self.db_session.add(action)
        await self.db_session.flush()
        await self.db_session.refresh(action, ["actor", "created_at"])
        return action

    async def get_for_user(self, user_id: int) -> Sequence[UserModAction]:
        """Newest first. The id breaks ties: rows made in one transaction share a
        created_at."""
        return (
            await self.db_session.scalars(
                select(UserModAction)
                .where(UserModAction.user_id == user_id)
                .order_by(UserModAction.created_at.desc(), UserModAction.id.desc())
                .options(selectinload(UserModAction.actor))
            )
        ).all()
