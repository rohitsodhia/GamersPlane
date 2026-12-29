from typing import Literal

from fastapi import APIRouter, Query, status

from app.configs import configs
from app.database import DBSessionDependency
from app.exceptions import ConflictException, ForbiddenException, NotFoundException
from app.middleware import Principal
from app.models import SheetTemplate, SheetTemplateVersion
from app.repositories import (
    CharacterRepository,
    SheetTemplateRepository,
    SystemRepository,
)
from app.sheet_templates import schemas
from app.sheet_templates.layout_ids import collect_ids, field_labels
from app.sheet_templates.layout_scopes import moved_ids
from app.sheet_templates.layout_validation import validate_template_layout

sheet_templates = APIRouter(prefix="/sheet_templates")


def _template_response(
    sheet_template: SheetTemplate,
    version: SheetTemplateVersion,
    latest_version_number: int | None,
    latest_published: SheetTemplateVersion | None = None,
) -> schemas.GetSheetTemplateResponse:
    """`latest_published` is only needed when `version` is a draft: the fields
    the draft drops or moves are worked out against it."""
    removed_fields = []
    if version.is_draft and latest_published is not None:
        published_labels = field_labels(latest_published.layout)
        draft_ids = collect_ids(version.layout)
        moved = moved_ids(latest_published.layout, version.layout, draft_ids)
        removed_fields = [
            schemas.RemovedFieldData(id=field_id, label=label, moved=field_id in moved)
            for field_id, label in sorted(published_labels.items(), key=lambda f: f[1])
            if field_id not in draft_ids or field_id in moved
        ]

    return schemas.GetSheetTemplateResponse(
        id=sheet_template.id,
        creator=schemas.UserData(
            id=sheet_template.creator.id,
            username=sheet_template.creator.username,
        ),
        forked_from_id=sheet_template.forked_from_id,
        name=sheet_template.name,
        system=schemas.SystemData(
            id=sheet_template.system.id,
            name=sheet_template.system.name,
            has_logo=sheet_template.system.has_logo,
        ),
        description=sheet_template.description,
        version_id=version.id,
        version_number=version.number,
        latest_version_number=latest_version_number,
        is_draft=version.is_draft,
        changelog=version.changelog,
        layout=version.layout,
        status=sheet_template.status,
        removed_fields=removed_fields,
    )


async def _get_visible_template(
    template_repository: SheetTemplateRepository,
    template_id: int,
    principal: Principal,
) -> SheetTemplate:
    """The template, if the caller can view it: public, or their own."""
    sheet_template = await template_repository.get(template_id)
    if sheet_template is None:
        raise NotFoundException("Template not found")
    if not sheet_template.is_public and sheet_template.creator_id != principal.id:
        raise ForbiddenException("Template not available")

    return sheet_template


async def _get_own_template(
    template_repository: SheetTemplateRepository,
    template_id: int,
    principal: Principal,
    message: str,
) -> SheetTemplate:
    """The template, if the caller created it; `message` is the 403 otherwise."""
    sheet_template = await template_repository.get(template_id)
    if sheet_template is None:
        raise NotFoundException("Template not found")
    if sheet_template.creator_id != principal.id:
        raise ForbiddenException(message)

    return sheet_template


@sheet_templates.post("/", response_model=schemas.CreateSheetTemplateResponse)
async def create_sheet_template(
    db_session: DBSessionDependency,
    principal: Principal,
    data: schemas.CreateSheetTemplateInput,
):
    system_repository = SystemRepository(db_session)
    system = await system_repository.get_by_id(data.system_id)
    if system is None:
        raise NotFoundException("System not found")

    template_repository = SheetTemplateRepository(db_session, principal=principal)
    sheet_template = await template_repository.create(
        name=data.name, system_id=data.system_id
    )

    return schemas.CreateSheetTemplateResponse(id=sheet_template.id)


@sheet_templates.get("/my", response_model=schemas.GetMySheetTemplatesResponse)
async def get_sheet_templates(
    db_session: DBSessionDependency,
    principal: Principal,
    search: str | None = None,
    system_id: str | None = None,
    page: int = 1,
    # For picking a template to build a character on, which needs a published
    # version.
    published_only: bool = False,
    # The character picker lists one system's templates at a time, all at once.
    paginate: bool = True,
):
    if page < 1:
        page = 1

    template_repository = SheetTemplateRepository(db_session, principal=principal)
    sheet_templates = await template_repository.get_all(
        search=search,
        system_id=system_id,
        page=page,
        limit=configs.PAGINATE_PER_PAGE if paginate else None,
        include_favorited=True,
        published_only=published_only,
    )
    total = await template_repository.count_all(
        search=search,
        system_id=system_id,
        include_favorited=True,
        published_only=published_only,
    )

    return schemas.GetMySheetTemplatesResponse(
        sheet_templates=[
            schemas.BasicSheetTemplateData(
                id=sheet_template.id,
                name=sheet_template.name,
                creator=schemas.UserData(
                    id=sheet_template.creator.id,
                    username=sheet_template.creator.username,
                ),
                system=schemas.SystemData(
                    id=sheet_template.system.id,
                    name=sheet_template.system.name,
                    has_logo=sheet_template.system.has_logo,
                ),
                description=sheet_template.description,
                status=sheet_template.status,
                favorited=favorited,
            )
            for sheet_template, favorited in sheet_templates
        ],
        total=total,
        page=page,
    )


@sheet_templates.get(
    "/my/systems", response_model=schemas.GetMySheetTemplateSystemsResponse
)
async def get_sheet_template_systems(
    db_session: DBSessionDependency,
    principal: Principal,
    published_only: bool = False,
):
    """The systems the templates listed by `/my` belong to."""
    template_repository = SheetTemplateRepository(db_session, principal=principal)
    systems = await template_repository.get_systems(
        include_favorited=True, published_only=published_only
    )

    return schemas.GetMySheetTemplateSystemsResponse(
        systems=[
            schemas.SystemData(id=system.id, name=system.name, has_logo=system.has_logo)
            for system in systems
        ]
    )


@sheet_templates.get("/library", response_model=schemas.GetLibraryResponse)
async def get_library(
    db_session: DBSessionDependency,
    principal: Principal,
    search: str | None = None,
    systems: list[str] = Query([]),
    page: int = 1,
):
    if page < 1:
        page = 1

    template_repository = SheetTemplateRepository(db_session, principal=principal)
    sheet_templates = await template_repository.get_library(
        search=search, system_ids=systems, page=page
    )
    total = await template_repository.count_library(search=search, system_ids=systems)

    return schemas.GetLibraryResponse(
        sheet_templates=[
            schemas.LibrarySheetTemplateData(
                id=sheet_template.id,
                name=sheet_template.name,
                system=schemas.SystemData(
                    id=sheet_template.system.id,
                    name=sheet_template.system.name,
                    has_logo=sheet_template.system.has_logo,
                ),
                creator=schemas.LibraryUserData(
                    id=sheet_template.creator.id,
                    username=sheet_template.creator.username,
                ),
                description=sheet_template.description,
                status=sheet_template.status,
                favorited=favorited,
            )
            for sheet_template, favorited in sheet_templates
        ],
        total=total,
        page=page,
    )


@sheet_templates.get("/{template_id}", response_model=schemas.GetSheetTemplateResponse)
async def get_sheet_template(
    template_id: int,
    db_session: DBSessionDependency,
    principal: Principal,
    version: int | Literal["draft"] | None = None,
):
    """`version` pins what's returned: a published version `number`, or
    `"draft"` (creator only). Left out, the caller gets the latest they can see.
    """
    template_repository = SheetTemplateRepository(db_session, principal=principal)
    sheet_template = await _get_visible_template(
        template_repository, template_id, principal
    )
    is_creator = sheet_template.creator_id == principal.id

    if version == "draft":
        if not is_creator:
            raise ForbiddenException("Only the creator can view the draft")
        template_version = await template_repository.get_draft(sheet_template.id)
        if template_version is None:
            raise NotFoundException("Template has no draft")
    elif version is not None:
        template_version = await template_repository.get_published(
            sheet_template.id, version
        )
        if template_version is None:
            raise NotFoundException("Template version not found")
    else:
        # The creator sees their latest work: a draft, when there is one, is
        # always newer than the latest published version (publishing consumes
        # the draft, and a new draft starts from the latest published layout).
        # Everyone else only ever sees published versions.
        template_version = None
        if is_creator:
            template_version = await template_repository.get_draft(sheet_template.id)
        if template_version is None:
            template_version = await template_repository.get_latest_published(
                sheet_template.id
            )
        if template_version is None:
            raise NotFoundException("Template has no published version")

    latest = await template_repository.get_latest_published(sheet_template.id)
    response = _template_response(
        sheet_template,
        template_version,
        latest.number if latest is not None else None,
        latest,
    )
    response.favorited = await template_repository.is_favorited(sheet_template)
    return response


@sheet_templates.get(
    "/{template_id}/versions", response_model=schemas.GetSheetTemplateVersionsResponse
)
async def get_sheet_template_versions(
    template_id: int,
    db_session: DBSessionDependency,
    principal: Principal,
):
    template_repository = SheetTemplateRepository(db_session, principal=principal)
    sheet_template = await _get_visible_template(
        template_repository, template_id, principal
    )

    versions = await template_repository.get_published_versions(sheet_template.id)

    return schemas.GetSheetTemplateVersionsResponse(
        versions=[
            schemas.PublishedVersionData(
                number=version.number,
                published_at=version.published_at,
                changelog=version.changelog,
            )
            for version in versions
        ]
    )


@sheet_templates.post(
    "/{template_id}/copy", response_model=schemas.CopySheetTemplateResponse
)
async def copy_sheet_template(
    template_id: int,
    db_session: DBSessionDependency,
    principal: Principal,
    version: int | None = None,
):
    """Copy a published version (the latest unless `version` is given) into a
    new draft template owned by the caller.

    Anyone who can view the template can copy it. So can anyone with a character on
    it, even once it's private or deleted, so they're never stuck on a template
    they can't maintain.

    A deleted template's copy is published as v1 right away, and the caller's
    characters on the copied version are returned, so they can be offered the
    move to it.
    """
    template_repository = SheetTemplateRepository(db_session, principal=principal)
    sheet_template = await template_repository.get(template_id, include_deleted=True)
    if sheet_template is None:
        raise NotFoundException("Template not found")

    can_view = sheet_template.deleted is None and (
        sheet_template.is_public or sheet_template.creator_id == principal.id
    )
    if not can_view:
        character_repository = CharacterRepository(db_session, principal=principal)
        if not await character_repository.has_character_on_template(sheet_template.id):
            if sheet_template.deleted is not None:
                raise NotFoundException("Template not found")
            raise ForbiddenException("Template not available")

    if version is None:
        template_version = await template_repository.get_latest_published(
            sheet_template.id
        )
        if template_version is None:
            raise NotFoundException("Template has no published version")
    else:
        template_version = await template_repository.get_published(
            sheet_template.id, version
        )
        if template_version is None:
            raise NotFoundException("Template version not found")

    is_deleted = sheet_template.deleted is not None
    copied = await template_repository.create_copy(
        sheet_template, template_version, publish=is_deleted
    )

    characters = []
    if is_deleted:
        character_repository = CharacterRepository(db_session, principal=principal)
        characters = await character_repository.get_on_version(template_version.id)

    return schemas.CopySheetTemplateResponse(
        id=copied.id,
        characters=[
            schemas.CopiedTemplateCharacterData(id=character.id, label=character.label)
            for character in characters
        ],
    )


@sheet_templates.patch(
    "/{template_id}", response_model=schemas.GetSheetTemplateResponse
)
async def update_sheet_template(
    template_id: int,
    db_session: DBSessionDependency,
    principal: Principal,
    data: schemas.UpdateSheetTemplateInput,
):
    template_repository = SheetTemplateRepository(db_session, principal=principal)
    sheet_template = await _get_own_template(
        template_repository,
        template_id,
        principal,
        "Only the creator can edit this template",
    )

    validate_template_layout(data.layout)

    sheet_template = await template_repository.update_details(
        sheet_template, name=data.name, description=data.description
    )
    version = await template_repository.save_draft(
        sheet_template, layout=data.layout, changelog=data.changelog
    )

    latest = await template_repository.get_latest_published(sheet_template.id)
    return _template_response(
        sheet_template,
        version,
        latest.number if latest is not None else None,
        latest,
    )


@sheet_templates.patch(
    "/{template_id}/status", response_model=schemas.GetSheetTemplateResponse
)
async def update_sheet_template_status(
    template_id: int,
    db_session: DBSessionDependency,
    principal: Principal,
    data: schemas.UpdateSheetTemplateStatusInput,
):
    """List the template in the public library, or take it back out. Characters
    pinned to a version keep working either way."""
    template_repository = SheetTemplateRepository(db_session, principal=principal)
    sheet_template = await _get_own_template(
        template_repository,
        template_id,
        principal,
        "Only the creator can change this template's visibility",
    )
    if sheet_template.status not in (
        SheetTemplate.Status.PRIVATE,
        SheetTemplate.Status.PUBLIC,
    ):
        raise ForbiddenException("This template's status can't be changed")

    latest = await template_repository.get_latest_published(sheet_template.id)
    if data.status == SheetTemplate.Status.PUBLIC and latest is None:
        raise ConflictException(
            "Publish a version of this template before listing it publicly"
        )

    sheet_template = await template_repository.set_status(sheet_template, data.status)

    # The creator's view: their draft when there is one, else the latest
    # published version.
    version = await template_repository.get_draft(sheet_template.id) or latest
    return _template_response(
        sheet_template,
        version,
        latest.number if latest is not None else None,
        latest,
    )


@sheet_templates.post(
    "/{template_id}/publish", response_model=schemas.PublishSheetTemplateResponse
)
async def publish_sheet_template(
    template_id: int,
    db_session: DBSessionDependency,
    principal: Principal,
):
    template_repository = SheetTemplateRepository(db_session, principal=principal)
    sheet_template = await _get_own_template(
        template_repository,
        template_id,
        principal,
        "Only the creator can publish this template",
    )

    version, id_diff = await template_repository.publish_draft(sheet_template)

    # A no-op publish returns the latest, so `version` is always the newest
    # published.
    return schemas.PublishSheetTemplateResponse(
        **_template_response(sheet_template, version, version.number).model_dump(),
        added_field_ids=id_diff.added,
        removed_field_ids=id_diff.removed,
    )


@sheet_templates.delete(
    "/{template_id}/draft", response_model=schemas.GetSheetTemplateResponse
)
async def discard_sheet_template_draft(
    template_id: int,
    db_session: DBSessionDependency,
    principal: Principal,
):
    """Throw away the unpublished changes. Returns the latest published
    version, which the template now shows again."""
    template_repository = SheetTemplateRepository(db_session, principal=principal)
    sheet_template = await _get_own_template(
        template_repository,
        template_id,
        principal,
        "Only the creator can discard this template's draft",
    )

    version = await template_repository.discard_draft(sheet_template)

    return _template_response(sheet_template, version, version.number)


@sheet_templates.delete("/{template_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_sheet_template(
    template_id: int, db_session: DBSessionDependency, principal: Principal
):
    template_repository = SheetTemplateRepository(db_session, principal=principal)
    sheet_template = await _get_own_template(
        template_repository,
        template_id,
        principal,
        "Only the creator can delete this template",
    )

    await template_repository.delete(sheet_template)


@sheet_templates.post("/{template_id}/restore", status_code=status.HTTP_204_NO_CONTENT)
async def restore_sheet_template(
    template_id: int, db_session: DBSessionDependency, principal: Principal
):
    template_repository = SheetTemplateRepository(db_session, principal=principal)
    sheet_template = await template_repository.get(template_id, include_deleted=True)
    if sheet_template is None:
        raise NotFoundException("Template not found")
    if sheet_template.creator_id != principal.id:
        # A deleted template is hidden from everyone but its creator.
        if sheet_template.deleted is not None:
            raise NotFoundException("Template not found")
        raise ForbiddenException("Only the creator can restore this template")
    if sheet_template.deleted is None:
        raise ConflictException("Template isn't deleted")

    await template_repository.restore(sheet_template)


@sheet_templates.patch(
    "/{template_id}/toggle_favorite",
    response_model=schemas.ToggleSheetTemplateFavoriteResponse,
)
async def toggle_sheet_template_favorite(
    template_id: int, db_session: DBSessionDependency, principal: Principal
):
    template_repository = SheetTemplateRepository(db_session, principal=principal)
    sheet_template = await _get_visible_template(
        template_repository, template_id, principal
    )

    favorited = await template_repository.toggle_favorite(sheet_template)

    return schemas.ToggleSheetTemplateFavoriteResponse(favorited=favorited)
