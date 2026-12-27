import copy
from datetime import UTC, datetime

from sqlalchemy import and_, delete, func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload, undefer

from app.configs import configs
from app.exceptions import ConflictException, NotFoundException
from app.models import (
    SheetTemplate,
    SheetTemplateFavorite,
    SheetTemplateVersion,
    System,
    User,
)
from app.sheet_templates.defaults import default_template_layout
from app.sheet_templates.layout_ids import IdDiff, mint_ids, validate_publish_ids
from app.sheet_templates.layout_refs import validate_layout_refs
from app.sheet_templates.layout_validation import (
    SCHEMA_VERSION,
    validate_publishable_layout,
)


def _minted(layout: dict) -> dict:
    """A copy of `layout` with its field ids minted, so the caller's dict is
    never mutated."""
    return mint_ids(copy.deepcopy(layout))


class SheetTemplateRepository:
    def __init__(self, db_session: AsyncSession, principal: User):
        self.db_session = db_session
        self.principal = principal

    async def create(
        self, name: str, system_id: str, layout: dict | None = None
    ) -> SheetTemplate:
        """Create a template with its initial draft version, minting field ids on
        `layout` (or the default layout when none is given)."""
        sheet_template = SheetTemplate(
            creator_id=self.principal.id,
            name=name,
            system_id=system_id,
        )
        self.db_session.add(sheet_template)
        await self.db_session.flush()

        self.db_session.add(
            SheetTemplateVersion(
                sheet_template_id=sheet_template.id,
                schema_version=SCHEMA_VERSION,
                layout=_minted(
                    layout if layout is not None else default_template_layout()
                ),
            )
        )
        await self.db_session.flush()

        return sheet_template

    async def create_copy(
        self,
        sheet_template: SheetTemplate,
        version: SheetTemplateVersion,
        publish: bool = False,
    ) -> SheetTemplate:
        """Copy `version` of `sheet_template` into a new private template owned by the
        principal. Field ids are kept, so a character can move to the copy
        without losing its values.

        The copy starts as a draft, since copying is usually done to edit.
        `publish` publishes it as v1 straight away instead, so characters can
        move to it; its layout was already published once, so it isn't
        re-validated."""
        copied = await self.create(
            name=f"{sheet_template.name} (Copy)",
            system_id=sheet_template.system_id,
            layout=version.layout,
        )
        copied.forked_from_id = sheet_template.id
        copied.description = copy.deepcopy(sheet_template.description)
        await self.db_session.flush()

        if publish:
            draft = await self.get_draft(copied.id)
            await self.publish(draft)

        return copied

    def _copy_ids(self, template_id: int):
        """A recursive CTE of every template copied from `template_id`, at any
        depth. Deleted copies are walked through, so a live copy of a deleted
        copy still counts; the statement using it needs `skip_filter`."""
        copies = (
            select(SheetTemplate.id)
            .where(SheetTemplate.forked_from_id == template_id)
            .cte("copies", recursive=True)
        )
        return copies.union_all(
            select(SheetTemplate.id).where(SheetTemplate.forked_from_id == copies.c.id)
        )

    async def get_copies(self, template_id: int) -> list[tuple[SheetTemplate, int]]:
        """The copies of `template_id`, at any depth, that a character could
        move to: not deleted, visible to the principal, and published. Each
        comes with its latest version number; ordered by name."""
        copies = self._copy_ids(template_id)
        latest_number = (
            select(func.max(SheetTemplateVersion.number))
            .where(SheetTemplateVersion.sheet_template_id == SheetTemplate.id)
            .scalar_subquery()
        )
        query = (
            select(SheetTemplate, latest_number)
            .where(SheetTemplate.id.in_(select(copies.c.id)))
            .where(SheetTemplate.deleted.is_(None))
            .where(
                or_(
                    SheetTemplate.status.in_(
                        (SheetTemplate.Status.PUBLIC, SheetTemplate.Status.OFFICIAL)
                    ),
                    SheetTemplate.creator_id == self.principal.id,
                )
            )
            .where(latest_number.is_not(None))
            .order_by(SheetTemplate.name.asc(), SheetTemplate.id.asc())
            .options(
                selectinload(SheetTemplate.creator),
                selectinload(SheetTemplate.system),
            )
            .execution_options(skip_filter=True)
        )
        result = await self.db_session.execute(query)
        return [(sheet_template, number) for sheet_template, number in result]

    async def is_copy_of(self, template_id: int, original_id: int) -> bool:
        """Whether `template_id` was copied from `original_id`, at any depth."""
        copies = self._copy_ids(original_id)
        query = (
            select(copies.c.id)
            .where(copies.c.id == template_id)
            .execution_options(skip_filter=True)
        )
        return await self.db_session.scalar(query) is not None

    async def get_draft(self, template_id: int) -> SheetTemplateVersion | None:
        query = (
            select(SheetTemplateVersion)
            .where(SheetTemplateVersion.sheet_template_id == template_id)
            .where(SheetTemplateVersion.published_at.is_(None))
            .options(undefer(SheetTemplateVersion.layout))
        )
        return await self.db_session.scalar(query)

    async def get_latest_published(
        self, template_id: int
    ) -> SheetTemplateVersion | None:
        query = (
            select(SheetTemplateVersion)
            .where(SheetTemplateVersion.sheet_template_id == template_id)
            .where(SheetTemplateVersion.published_at.is_not(None))
            .order_by(SheetTemplateVersion.number.desc())
            .limit(1)
            .options(undefer(SheetTemplateVersion.layout))
        )
        return await self.db_session.scalar(query)

    async def get_published(
        self, template_id: int, number: int
    ) -> SheetTemplateVersion | None:
        """Fetch a template's published version by its per-template `number`."""
        query = (
            select(SheetTemplateVersion)
            .where(SheetTemplateVersion.sheet_template_id == template_id)
            .where(SheetTemplateVersion.number == number)
            .options(undefer(SheetTemplateVersion.layout))
        )
        return await self.db_session.scalar(query)

    async def get_published_versions(
        self, template_id: int, newer_than: int | None = None
    ) -> list[SheetTemplateVersion]:
        """A template's published versions, newest first, optionally only those
        numbered above `newer_than`. Layouts stay deferred."""
        query = (
            select(SheetTemplateVersion)
            .where(SheetTemplateVersion.sheet_template_id == template_id)
            .where(SheetTemplateVersion.published_at.is_not(None))
            .order_by(SheetTemplateVersion.number.desc())
        )
        if newer_than is not None:
            query = query.where(SheetTemplateVersion.number > newer_than)
        return list(await self.db_session.scalars(query))

    async def get_latest_published_number(self, template_id: int) -> int | None:
        return await self.db_session.scalar(
            select(func.max(SheetTemplateVersion.number)).where(
                SheetTemplateVersion.sheet_template_id == template_id
            )
        )

    async def get_version(self, version_id: int) -> SheetTemplateVersion | None:
        """Fetch a version by id, regardless of whether its template was deleted."""
        query = (
            select(SheetTemplateVersion)
            .where(SheetTemplateVersion.id == version_id)
            .options(undefer(SheetTemplateVersion.layout))
        )
        return await self.db_session.scalar(query)

    async def update_draft(
        self,
        version: SheetTemplateVersion,
        *,
        layout: dict,
        changelog: dict | None = None,
    ) -> SheetTemplateVersion:
        if not version.is_draft:
            raise ValueError("Published versions are immutable")

        version.layout = _minted(layout)
        version.schema_version = SCHEMA_VERSION
        version.changelog = changelog
        await self.db_session.flush()

        return version

    async def save_draft(
        self,
        sheet_template: SheetTemplate,
        *,
        layout: dict,
        changelog: dict | None = None,
    ) -> SheetTemplateVersion:
        """Save `layout` and `changelog` as the template's draft and return the
        version now holding it.

        A save that doesn't change the layout is a no-op: with no draft open
        and `layout` identical to the latest published version, no draft is
        started (so `changelog` is dropped) and that published version is
        returned instead.
        """
        draft = await self.get_draft(sheet_template.id)
        if draft is not None:
            return await self.update_draft(draft, layout=layout, changelog=changelog)

        layout = _minted(layout)
        latest = await self.get_latest_published(sheet_template.id)
        if latest is not None and latest.layout == layout:
            return latest

        draft = SheetTemplateVersion(
            sheet_template_id=sheet_template.id,
            schema_version=SCHEMA_VERSION,
            layout=layout,
            changelog=changelog,
        )
        self.db_session.add(draft)
        await self.db_session.flush()

        return draft

    async def update_details(
        self, sheet_template: SheetTemplate, *, name: str, description: dict | None
    ) -> SheetTemplate:
        """Update the sheet-level (not versioned) name and description."""
        sheet_template.name = name
        sheet_template.description = description
        await self.db_session.flush()

        return sheet_template

    async def publish(self, version: SheetTemplateVersion) -> SheetTemplateVersion:
        """Freeze a draft, with its changelog, as the template's next numbered
        version."""
        if not version.is_draft:
            raise ValueError("Version is already published")

        latest_number = await self.get_latest_published_number(
            version.sheet_template_id
        )
        version.number = (latest_number or 0) + 1
        version.published_at = datetime.now(UTC)
        await self.db_session.flush()

        return version

    async def publish_draft(
        self, sheet_template: SheetTemplate
    ) -> tuple[SheetTemplateVersion, IdDiff]:
        """Validate the template's draft and publish it as the next version.

        The gated counterpart to :meth:`publish` -- the path the API and CLI
        use. Returns the new version plus the field ids it added/removed
        relative to the previously published one.

        A draft identical to the latest published version (e.g. edits that
        were reverted) publishes nothing: the draft is discarded and the
        latest published version is returned with an empty diff.
        """
        draft = await self.get_draft(sheet_template.id)
        if draft is None:
            raise ConflictException("There are no unpublished changes to publish")

        previous = await self.get_latest_published(sheet_template.id)
        if previous is not None and draft.layout == previous.layout:
            await self.db_session.delete(draft)
            await self.db_session.flush()
            return previous, IdDiff(added=[], removed=[])

        validate_publishable_layout(draft.layout)
        validate_layout_refs(draft.layout)
        id_diff = validate_publish_ids(
            previous.layout if previous is not None else None, draft.layout
        )

        return await self.publish(draft), id_diff

    async def discard_draft(
        self, sheet_template: SheetTemplate
    ) -> SheetTemplateVersion:
        """Delete the template's draft and return the latest published version,
        which is what the template falls back to.

        A template that was never published has only its draft, so it can't be
        discarded: that would leave the template with no version at all.
        """
        draft = await self.get_draft(sheet_template.id)
        if draft is None:
            raise NotFoundException("Template has no draft")

        latest = await self.get_latest_published(sheet_template.id)
        if latest is None:
            raise ConflictException(
                "A template that has never been published can't discard its draft"
            )

        await self.db_session.delete(draft)
        await self.db_session.flush()

        return latest

    def _list_query(
        self,
        search: str | None = None,
        system_id: str | None = None,
        include_favorited: bool = False,
        published_only: bool = False,
    ):
        ownership = SheetTemplate.creator_id == self.principal.id
        if include_favorited:
            favorited_public = and_(
                SheetTemplate.status.in_(
                    (SheetTemplate.Status.PUBLIC, SheetTemplate.Status.OFFICIAL)
                ),
                SheetTemplate.id.in_(
                    select(SheetTemplateFavorite.sheet_template_id).where(
                        SheetTemplateFavorite.user_id == self.principal.id
                    )
                ),
            )
            ownership = or_(ownership, favorited_public)
        query = select(SheetTemplate).where(ownership)
        if search:
            query = query.where(SheetTemplate.name.ilike(f"%{search}%"))
        if system_id:
            query = query.where(SheetTemplate.system_id == system_id)
        if published_only:
            query = query.where(
                select(SheetTemplateVersion.id)
                .where(SheetTemplateVersion.sheet_template_id == SheetTemplate.id)
                .where(SheetTemplateVersion.published_at.is_not(None))
                .exists()
            )
        return query

    async def get_all(
        self,
        search: str | None = None,
        system_id: str | None = None,
        page: int = 1,
        # `None` returns every match, ignoring `page`.
        limit: int | None = configs.PAGINATE_PER_PAGE,
        include_favorited: bool = False,
        published_only: bool = False,
    ) -> list[tuple[SheetTemplate, bool]]:
        favorited = SheetTemplateFavorite.user_id.is_not(None)
        query = (
            self._list_query(search, system_id, include_favorited, published_only)
            .add_columns(favorited.label("favorited"))
            .outerjoin(
                SheetTemplateFavorite,
                and_(
                    SheetTemplateFavorite.sheet_template_id == SheetTemplate.id,
                    SheetTemplateFavorite.user_id == self.principal.id,
                ),
            )
            .join(SheetTemplate.system)
            .order_by(
                favorited.desc(), System.sort_name.asc(), SheetTemplate.name.asc()
            )
            .options(
                selectinload(SheetTemplate.creator),
                selectinload(SheetTemplate.system),
            )
        )
        if limit is not None:
            query = query.limit(limit).offset((page - 1) * limit)
        result = await self.db_session.execute(query)
        return [(sheet_template, favorited) for sheet_template, favorited in result]

    async def get_systems(
        self, include_favorited: bool = False, published_only: bool = False
    ) -> list[System]:
        """The distinct systems of the templates :meth:`get_all` would list, by
        sort name."""
        template_systems = self._list_query(
            include_favorited=include_favorited, published_only=published_only
        ).with_only_columns(SheetTemplate.system_id)
        query = (
            select(System)
            .where(System.id.in_(template_systems))
            .order_by(System.sort_name.asc())
        )
        return list(await self.db_session.scalars(query))

    async def count_all(
        self,
        search: str | None = None,
        system_id: str | None = None,
        include_favorited: bool = False,
        published_only: bool = False,
    ) -> int:
        query = self._list_query(search, system_id, include_favorited, published_only)
        return (
            await self.db_session.scalar(
                select(func.count()).select_from(query.subquery())
            )
            or 0
        )

    def _library_query(
        self,
        search: str | None = None,
        system_ids: list[str] | None = None,
    ):
        query = (
            select(SheetTemplate)
            .where(
                SheetTemplate.status.in_(
                    (SheetTemplate.Status.PUBLIC, SheetTemplate.Status.OFFICIAL)
                )
            )
            .where(SheetTemplate.creator_id != self.principal.id)
        )
        if search:
            query = query.where(SheetTemplate.name.ilike(f"%{search}%"))
        if system_ids:
            query = query.where(SheetTemplate.system_id.in_(system_ids))
        return query

    async def get_library(
        self,
        search: str | None = None,
        system_ids: list[str] | None = None,
        page: int = 1,
        limit: int = configs.PAGINATE_PER_PAGE,
    ) -> list[tuple[SheetTemplate, bool]]:
        query = (
            self._library_query(search, system_ids)
            .add_columns(SheetTemplateFavorite.user_id.is_not(None).label("favorited"))
            .outerjoin(
                SheetTemplateFavorite,
                and_(
                    SheetTemplateFavorite.sheet_template_id == SheetTemplate.id,
                    SheetTemplateFavorite.user_id == self.principal.id,
                ),
            )
            .join(SheetTemplate.system)
            .order_by(System.sort_name.asc(), SheetTemplate.name.asc())
            .options(
                selectinload(SheetTemplate.creator),
                selectinload(SheetTemplate.system),
            )
            .limit(limit)
            .offset((page - 1) * limit)
        )
        result = await self.db_session.execute(query)
        return [(sheet_template, favorited) for sheet_template, favorited in result]

    async def count_library(
        self,
        search: str | None = None,
        system_ids: list[str] | None = None,
    ) -> int:
        query = self._library_query(search, system_ids)
        return (
            await self.db_session.scalar(
                select(func.count()).select_from(query.subquery())
            )
            or 0
        )

    async def is_favorited(self, sheet_template: SheetTemplate) -> bool:
        favorite = await self.db_session.get(
            SheetTemplateFavorite, (self.principal.id, sheet_template.id)
        )
        return favorite is not None

    async def toggle_favorite(self, sheet_template: SheetTemplate) -> bool:
        existing = await self.db_session.get(
            SheetTemplateFavorite, (self.principal.id, sheet_template.id)
        )
        if existing:
            await self.db_session.delete(existing)
            await self.db_session.flush()
            return False

        self.db_session.add(
            SheetTemplateFavorite(
                user_id=self.principal.id, sheet_template_id=sheet_template.id
            )
        )
        await self.db_session.flush()
        return True

    async def set_status(
        self, sheet_template: SheetTemplate, status: SheetTemplate.Status
    ) -> SheetTemplate:
        sheet_template.status = status
        await self.db_session.flush()
        return sheet_template

    async def delete(self, sheet_template: SheetTemplate) -> None:
        sheet_template.deleted = datetime.now(UTC)
        await self.db_session.execute(
            delete(SheetTemplateFavorite).where(
                SheetTemplateFavorite.sheet_template_id == sheet_template.id
            )
        )
        await self.db_session.flush()

    async def restore(self, sheet_template: SheetTemplate) -> None:
        """Undo a soft delete. Versions were never touched, so the template comes
        back as it was; favorites, cleared on delete, don't."""
        sheet_template.deleted = None
        await self.db_session.flush()

    async def get_by_creator_id(self, creator_id: int) -> list[SheetTemplate]:
        query = (
            select(SheetTemplate)
            .where(SheetTemplate.creator_id == creator_id)
            .options(
                selectinload(SheetTemplate.creator),
                selectinload(SheetTemplate.system),
            )
        )
        return list(await self.db_session.scalars(query))

    async def get_favorited_by_user_id(self, user_id: int) -> list[SheetTemplate]:
        query = (
            select(SheetTemplate)
            .join(
                SheetTemplateFavorite,
                SheetTemplateFavorite.sheet_template_id == SheetTemplate.id,
            )
            .where(SheetTemplateFavorite.user_id == user_id)
            .options(
                selectinload(SheetTemplate.creator),
                selectinload(SheetTemplate.system),
            )
        )
        return list(await self.db_session.scalars(query))

    async def get(self, id: int, include_deleted: bool = False) -> SheetTemplate | None:
        query = (
            select(SheetTemplate)
            .where(SheetTemplate.id == id)
            .options(
                selectinload(SheetTemplate.creator),
                selectinload(SheetTemplate.system),
            )
        )
        if include_deleted:
            query = query.execution_options(skip_filter=True)
        return await self.db_session.scalar(query)
