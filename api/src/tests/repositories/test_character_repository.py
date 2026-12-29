from app.repositories import CharacterRepository, SheetTemplateRepository
from tests.factories import ActivatedUserFactory, SystemFactory


class TestListOrder:
    async def test_same_labelled_characters_page_in_id_order(
        self, create, db_session, wrap_in_savepoint
    ):
        principal = await create(ActivatedUserFactory)
        system = await create(SystemFactory, id="dnd5e")
        template_repository = SheetTemplateRepository(db_session, principal=principal)
        template = await template_repository.create(name="Fighter", system_id=system.id)
        version = await template_repository.publish(
            await template_repository.get_draft(template.id)
        )
        repository = CharacterRepository(db_session, principal=principal)
        characters = [
            await repository.create(
                sheet_template_id=template.id,
                sheet_template_version_id=version.id,
                label="Aragorn",
            )
            for _ in range(5)
        ]
        # Updated newest first, so the rows' physical order isn't their id order.
        for character in reversed(characters):
            character.in_library = True
            await db_session.flush()

        pages = [await repository.get_all(page=page, limit=2) for page in (1, 2, 3)]

        assert [character.id for page in pages for character, _ in page] == [
            character.id for character in characters
        ]
