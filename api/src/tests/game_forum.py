from dataclasses import dataclass

from sqlalchemy import text

from app.models import (
    Deck,
    DeckPermission,
    Forum,
    Game,
    NPCImage,
    QuickNPC,
    RolePermission,
    System,
    User,
)
from app.repositories import (
    CharacterRepository,
    DeckRepository,
    GameRepository,
    NPCOwner,
    QuickNPCRepository,
    SheetTemplateRepository,
)
from app.repositories.game_repository import GAMES_ROOT_FORUM_ID
from tests.factories import (
    ActivatedUserFactory,
    DeckTypeFactory,
    ForumFactory,
    RoleFactory,
    SystemFactory,
)

Verbs = RolePermission.ValidPermissions

PLAYER_VERBS = (
    Verbs.FORUM_READ,
    Verbs.FORUM_WRITE,
    Verbs.FORUM_EDIT,
    Verbs.FORUM_CREATE_THREAD,
    Verbs.FORUM_ADD_ROLLS,
    Verbs.FORUM_ADD_DRAWS,
)


@dataclass
class GameForum:
    gm: User
    game: Game
    forum: Forum
    deck: Deck
    make_game: object


async def grant(db_session, user, forum, *verbs):
    role = RoleFactory.build()
    db_session.add(role)
    for verb in verbs:
        role.grant(verb, scope_type=RolePermission.ScopeTypes.FORUM, scope_id=forum.id)
    role.users.append(user)
    await db_session.flush()


async def allow_drawing(db_session, user, deck):
    db_session.add(DeckPermission(user_id=user.id, deck_id=deck.id))
    await db_session.flush()


async def make_user_with(create, db_session, forum, *verbs):
    user = await create(ActivatedUserFactory)
    await grant(db_session, user, forum, *verbs)
    return user


async def make_character(db_session, owner, game=None, *, name="Aria", **fields):
    """A character owned by ``owner`` on a fresh template. With a ``game`` it is
    approved in that game; ``fields`` override any column (``approved=False``,
    ``deleted=...``, ``in_library=True``)."""
    if await db_session.get(System, "dnd5e") is None:
        db_session.add(SystemFactory.build(id="dnd5e"))
        await db_session.flush()
    templates = SheetTemplateRepository(db_session, principal=owner)
    template = await templates.create(
        name="Fighter",
        system_id="dnd5e",
        layout={"schema_version": 1, "elements": [{"type": "header", "text": "Hi"}]},
    )
    await templates.publish(await templates.get_draft(template.id))
    version = await templates.get_latest_published(template.id)
    character = await CharacterRepository(db_session, principal=owner).create(
        sheet_template_id=template.id,
        sheet_template_version_id=version.id,
        label=name or "Unnamed",
    )
    character.name = name
    if game is not None:
        character.game_id = game.id
        character.approved = True
    for field, value in fields.items():
        setattr(character, field, value)
    await db_session.flush()
    return character


async def add_avatar(db_session, character, ext="png"):
    await db_session.refresh(character, ["avatars"])
    # Adding an avatar never reads the principal.
    avatar = await CharacterRepository(db_session, principal=None).add_avatar(
        character, ext
    )
    # The id, as the avatar itself is expired once the request commits.
    return avatar.id


async def make_game_image(db_session, game, uploader, ext="png") -> NPCImage:
    return await QuickNPCRepository(db_session, principal=uploader).create_image(
        NPCOwner.game(game.id), ext
    )


async def make_npc(
    db_session,
    game,
    creator,
    name="Henchman",
    image: NPCImage | None = None,
    *,
    access=(),
) -> QuickNPC:
    """A game NPC the creator (unless they're the primary GM, who needs no row) and
    each of the ``access`` users can use."""
    repository = QuickNPCRepository(db_session, principal=creator)
    npc = await repository.get_or_create(NPCOwner.game(game.id), name, image)
    users = {user.id for user in access} | {creator.id}
    await repository.grant([npc.id], sorted(users - {game.gm_id}))
    return npc


async def make_user_image(db_session, user, ext="png") -> NPCImage:
    return await QuickNPCRepository(db_session, principal=user).create_image(
        NPCOwner.user(user.id), ext
    )


async def make_user_npc(
    db_session, user, name="Henchman", image: NPCImage | None = None
) -> QuickNPC:
    return await QuickNPCRepository(db_session, principal=user).get_or_create(
        NPCOwner.user(user.id), name, image
    )


async def make_game_forum(create, db_session) -> GameForum:
    """A game (GM attached as a player) with its forum and one 52-card deck.

    ``make_game`` builds another game the same way, for cross-game checks.
    """
    await create(ForumFactory, id=GAMES_ROOT_FORUM_ID, heritage=[])
    # An explicit id bypasses the forums sequence, so move it past that id.
    await db_session.execute(
        text(
            "SELECT setval(pg_get_serial_sequence('forums', 'id'), "
            "(SELECT MAX(id) FROM forums))"
        )
    )
    system = await create(SystemFactory, id="dnd5e")
    deck_type = await create(DeckTypeFactory, deck_size=52)

    async def make_game(title: str = "My Campaign"):
        gm = await create(ActivatedUserFactory)
        game = await GameRepository(db_session, principal=gm).create(
            title, system.id, [], gm.id, "3/w", 4, 1, None, None, True, None, None
        )
        forum = await db_session.get(Forum, game.root_forum_id)
        deck = await DeckRepository(db_session, principal=gm).create(
            game_id=game.id, label="Fate Deck", type=deck_type.short, permissions=[]
        )
        return GameForum(gm, game, forum, deck, make_game)

    return await make_game()
