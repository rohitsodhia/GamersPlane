import asyncio
import json
import random
import re
from datetime import datetime, timedelta, timezone
from functools import wraps
from pathlib import Path

import typer
from mimesis import Text
from sqlalchemy import text

from app.autocomplete.terms import normalize_search_name
from app.sheet_templates.layout_validation import validate_template_layout
from app.configs import configs
from app.database import session_manager
from app.exceptions import ValidationError
from app.models import (
    FAQ,
    Character,
    SheetTemplate,
    DeckType,
    Forum,
    Player,
    Post,
    Role,
    RolePermission,
    Thread,
    UserMeta,
)
from app.repositories import (
    AutocompleteRepository,
    CharacterRepository,
    SheetTemplateRepository,
    ForumRepository,
    GameRepository,
    GenreRepository,
    NPCOwner,
    PlayerRepository,
    PMRepository,
    PollRepository,
    PostRepository,
    PublisherRepository,
    QuickNPCRepository,
    ReadTrackingRepository,
    ReferralLinkRepository,
    SystemRepository,
    ThreadRepository,
    UserRepository,
)
from app.threads.poll_schemas import PollInput, PollOptionInput
from app.users.functions import register_user


def prose(text: str) -> dict:
    return {
        "type": "doc",
        "content": [{"type": "paragraph", "content": [{"type": "text", "text": text}]}],
    }


BBCODE_TOKEN = re.compile(r"\[(/?)(b|i|url)(?:=([^\]]*))?\]")


def bbcode_to_prose(text: str) -> dict:
    """Convert the b, i, and url tags used by legacy FAQ answers to a Tiptap doc.

    Blank lines separate paragraphs. Tags are assumed to be well nested.
    """
    paragraphs = []
    for chunk in text.split("\n\n"):
        content = []
        marks: list[dict] = []
        position = 0

        def add_text(segment: str):
            if segment:
                node = {"type": "text", "text": segment}
                if marks:
                    node["marks"] = [dict(mark) for mark in marks]
                content.append(node)

        for match in BBCODE_TOKEN.finditer(chunk):
            add_text(chunk[position : match.start()])
            position = match.end()
            closing, tag, value = match.groups()
            mark_type = {"b": "bold", "i": "italic", "url": "link"}[tag]
            if closing:
                marks[:] = [m for m in marks if m["type"] != mark_type]
            elif tag == "url":
                marks.append({"type": "link", "attrs": {"href": value}})
            else:
                marks.append({"type": mark_type})
        add_text(chunk[position:])
        paragraphs.append({"type": "paragraph", "content": content})
    return {"type": "doc", "content": paragraphs}


app = typer.Typer()
mimesis_text = Text()


def async_command(f):
    @wraps(f)
    def wrapper(*args, **kwargs):
        return asyncio.run(f(*args, **kwargs))

    return wrapper


@app.callback()
def initialize():
    session_manager.init(
        host="localhost",
        port=configs.DATABASE_PORT,
        user=configs.DATABASE_USER,
        password=configs.DATABASE_PASSWORD,
        database=configs.DATABASE_DATABASE,
        dialect=configs.DATABASE_DIALECT,
    )


async def create_thread(session, user, forum_id, title=None, body=None):
    thread_repository = ThreadRepository(session, principal=user)
    thread = await thread_repository.create(forum_id, Thread.Options())

    if title is None or body is None:
        title, body = random_post_content()
    post = await PostRepository(session, principal=user).create(
        thread.id, user.id, title, body, state=Post.States.PUBLISHED
    )
    await thread_repository.attach_new_post(thread, post)
    await ReadTrackingRepository(session, principal=user).mark_viewed(
        thread, post.published_at
    )

    return thread, title


async def create_post(session, user, thread_id, title=None, body=None):
    thread_repository = ThreadRepository(session, principal=user)
    thread = await thread_repository.get(thread_id)
    if thread is None:
        typer.echo(f"No thread with id {thread_id}")
        raise typer.Exit(code=1)

    if title is None or body is None:
        title, body = random_post_content()
    post = await PostRepository(session, principal=user).create(
        thread.id, user.id, title, body, state=Post.States.PUBLISHED
    )
    await thread_repository.attach_new_post(thread, post)
    await ReadTrackingRepository(session, principal=user).mark_viewed(
        thread, post.published_at
    )

    return post, thread


TEST_PROSE_NPC_NAMES = ["Barkeep Marta", "Hooded Stranger", "Captain Ilsa"]


def remap_npc_ids(node, npc_ids: dict[int, int]):
    if isinstance(node, list):
        for child in node:
            remap_npc_ids(child, npc_ids)
    elif isinstance(node, dict):
        attrs = node.get("attrs") or {}
        if "npcId" in attrs:
            attrs["npcId"] = npc_ids[attrs["npcId"]]
        if "npcIds" in attrs:
            attrs["npcIds"] = [npc_ids[npc_id] for npc_id in attrs["npcIds"]]
        remap_npc_ids(node.get("content", []), npc_ids)


def values_by_id(nodes: list, data: dict) -> dict:
    """Re-key author-friendly values (by field `name`, grid rows by `key`) to the
    server-minted ids a character's values are stored under."""
    fields = {}

    def collect(children):
        for node in children:
            if "name" in node and "id" in node:
                fields.setdefault(node["name"], node)
            if node.get("type") not in ("repeater", "grid", "template_grid"):
                collect(node.get("content", []))
            collect(node.get("header", []))

    collect(nodes)

    result = {}
    for name, value in data.items():
        node = fields[name]
        if node["type"] == "repeater":
            result[node["id"]] = [values_by_id(node["content"], row) for row in value]
        elif node["type"] in ("grid", "template_grid"):
            rows = {}
            template_grid = node["type"] == "template_grid"
            for row in node["items"] if template_grid else node["content"]:
                if row.get("key") in value:
                    template = node["template"] if template_grid else row["content"]
                    rows[row["id"]] = values_by_id(template, value[row["key"]])
            result[node["id"]] = rows
        else:
            result[node["id"]] = value
    return result


async def create_test_prose_thread(session, user, forum_id, title="Test All Elements"):
    """A thread whose first post is data/test_prose.json, with the quick NPCs its
    speaker and roster blocks use and the poll its marker stands for."""
    with open("data/test_prose.json") as f:
        body = json.load(f)

    npc_repository = QuickNPCRepository(session, principal=user)
    owner = NPCOwner.user(user.id)
    npc_ids = {}
    for placeholder, name in enumerate(TEST_PROSE_NPC_NAMES, start=1):
        npc = await npc_repository.get_or_create(owner, name, None)
        npc_ids[placeholder] = npc.id
    remap_npc_ids(body, npc_ids)

    thread, _ = await create_thread(session, user, forum_id, title, body)
    await PollRepository(session, principal=user).create(
        thread.id,
        PollInput(
            question="Which element is the best?",
            options_per_user=2,
            allow_revoting=True,
            options=[
                PollOptionInput(text="Boxes"),
                PollOptionInput(text="Columns"),
                PollOptionInput(text="Spoilers"),
                PollOptionInput(text="Notes"),
            ],
        ),
    )
    return thread


async def create_pm_conversations(session, user, other, third):
    async def send(sender, recipient, title, body, hours_ago, reply_to=None):
        pm = await PMRepository(session, principal=sender).send_pm(
            title,
            prose(body),
            reply_to_id=reply_to.id if reply_to else None,
            recipient_username=recipient.username,
        )
        # Everything in the seed transaction shares one now(), so space them out.
        pm.datestamp = datetime.now(timezone.utc) - timedelta(hours=hours_ago)
        return pm

    first = await send(other, user, "Game night?", "Are you free Friday?", 5)
    second = await send(user, other, "Re: Game night?", "Friday works.", 3, first)
    await send(other, user, "Re: Game night?", "Great, see you then.", 1, second)
    await send(third, user, "Welcome", "Glad to have you on the site.", 2)


async def create_game(session, gm, system_id, allowed_systems_list):
    game_repository = GameRepository(session, principal=gm)
    game = await game_repository.create(
        title=" ".join(mimesis_text.words(3)),
        system_id=system_id,
        allowed_systems=allowed_systems_list,
        gm_id=gm.id,
        post_frequency=f"{random.randint(1, 5)}/d",
        num_players=random.randint(1, 6),
        chars_per_player=1,
        description=prose(mimesis_text.sentence()),
        char_gen_info=prose(mimesis_text.sentence()),
        public=True,
        recruitment_thread_id=None,
        advanced_options=None,
    )

    return game


@app.command("seed")
@async_command
async def cli_seed():
    async with session_manager.session() as session:
        with open("data/referral_links.json") as f:
            referral_links_data = json.load(f)
        referral_links_repository = ReferralLinkRepository(session)
        for referral_link in referral_links_data:
            await referral_links_repository.add(**referral_link)
        typer.echo("Referral links added")

        with open("data/publishers.json") as f:
            publishers_data = json.load(f)
        publisher_repo = PublisherRepository(session)
        for publisher in publishers_data:
            await publisher_repo.add(**publisher)
        typer.echo("Publishers added")

        publishers_by_name = {p.name: p for p in await publisher_repo.get_all()}
        with open("data/systems.json") as f:
            systems_data = json.load(f)
        genre_repo = GenreRepository(session)
        system_repo = SystemRepository(session)
        genres_by_name: dict = {}
        for system in systems_data:
            genre_objects = []
            for genre_name in system["genres"]:
                if genre_name not in genres_by_name:
                    genres_by_name[genre_name] = await genre_repo.add(genre_name)
                genre_objects.append(genres_by_name[genre_name])

            publisher = publishers_by_name[system["publisher"]]
            await system_repo.add(
                id=system["id"],
                name=system["name"],
                sort_name=system["sort_name"],
                publisher_id=publisher.id,
                genres=genre_objects,
                basics=system["basics"],
                enabled=system["enabled"],
                has_logo=system["has_logo"],
            )
        typer.echo("Systems added")

        # Before the users: registering one starts its read tracking at the site
        # root forum (0), which has to exist.
        with open("data/forums.json") as f:
            forums_data = json.load(f)
        for forum_data in forums_data:
            session.add(Forum(**forum_data))
        await session.flush()
        await session.execute(
            text(
                "SELECT setval(pg_get_serial_sequence('forums', 'id'), "
                "(SELECT MAX(id) FROM forums))"
            )
        )
        typer.echo("Forums added")

        primary_user = await register_user(
            session,
            email="contact@gamersplane.com",
            username="Keleth",
            password="test1234",
        )
        primary_user.activate()
        user_repo = UserRepository(session)
        await user_repo.update_user_meta(
            primary_user, {UserMeta.MetaKeys.AVATAR_EXT: "png"}
        )
        user1 = await register_user(
            session,
            email="test@test.com",
            username="Irdalth",
            password="test1234",
        )
        user1.activate()
        user2 = await register_user(
            session,
            email="test2@test.com",
            username="Soliin",
            password="test1234",
        )
        user2.activate()
        user_list = [primary_user, user1, user2]
        typer.echo("Users added")

        admin_role = Role(id=Role.ADMIN_ID, name="Administrator", owner=primary_user)
        admin_role.grant(RolePermission.ValidPermissions.ADMIN)
        admin_role.users.append(primary_user)
        session.add(admin_role)
        moderator_role = Role(
            id=Role.MODERATOR_ID, name="Moderator", owner=primary_user
        )
        moderator_role.grant(RolePermission.ValidPermissions.MANAGE_USERS)
        moderator_role.grant(RolePermission.ValidPermissions.MANAGE_FAQS)
        moderator_role.grant(RolePermission.ValidPermissions.MANAGE_REPORTS)
        moderator_role.grant(RolePermission.ValidPermissions.MANAGE_AUTOCOMPLETE)
        moderator_role.grant(
            RolePermission.ValidPermissions.FORUM_MODERATE,
            scope_type=RolePermission.ScopeTypes.FORUM,
            scope_id=0,
        )
        registered_role = Role(
            id=Role.REGISTERED_ID, name="Registered User", owner=primary_user
        )
        guest_role = Role(id=Role.GUEST_ID, name="Guest", owner=primary_user)
        # Site-wide forum defaults: members everywhere except the games forum
        # (2), whose game forums get access from their games; the Games Tavern
        # (10) inside it is open to all.
        verbs = RolePermission.ValidPermissions
        forum_scope = RolePermission.ScopeTypes.FORUM
        deny = RolePermission.Effects.DENY
        member_verbs = (
            verbs.FORUM_READ,
            verbs.FORUM_WRITE,
            verbs.FORUM_EDIT,
            verbs.FORUM_DELETE,
            verbs.FORUM_CREATE_THREAD,
            verbs.FORUM_DELETE_THREAD,
        )
        for verb in member_verbs:
            registered_role.grant(verb, scope_type=forum_scope, scope_id=0)
            registered_role.grant(verb, scope_type=forum_scope, scope_id=2, effect=deny)
            registered_role.grant(verb, scope_type=forum_scope, scope_id=10)
        guest_role.grant(verbs.FORUM_READ, scope_type=forum_scope, scope_id=0)
        guest_role.grant(
            verbs.FORUM_READ, scope_type=forum_scope, scope_id=2, effect=deny
        )
        guest_role.grant(verbs.FORUM_READ, scope_type=forum_scope, scope_id=10)
        session.add_all([moderator_role, registered_role, guest_role])
        await session.flush()
        await session.execute(
            text(
                "SELECT setval(pg_get_serial_sequence('roles', 'id'), "
                "(SELECT MAX(id) FROM roles))"
            )
        )
        typer.echo("System roles added")

        with open("data/faqs.json") as f:
            faqs_data = json.load(f)["faqs"]
        for faq_data in faqs_data:
            session.add(
                FAQ(
                    category=FAQ.Categories(faq_data["category"]),
                    question=faq_data["question"],
                    answer=bbcode_to_prose(faq_data["answer"]),
                    order=faq_data["order"],
                )
            )
        typer.echo("FAQs added")

        thread, _ = await create_thread(session, primary_user, 3)
        thread_repository = ThreadRepository(session, principal=primary_user)
        await thread_repository.update_options(thread, Thread.Options(sticky=True))

        for i in range(3):
            user = random.choice(user_list)
            thread, _ = await create_thread(session, user, 4)

            for j in range(random.randint(3, 6)):
                user = random.choice(user_list)
                await create_post(session, user, thread.id)
        typer.echo("Threads and posts created")

        test_prose_thread = await create_test_prose_thread(session, primary_user, 4)
        await create_post(
            session,
            user1,
            test_prose_thread.id,
            "Re: Test All Elements",
            {
                "type": "doc",
                "content": [
                    {
                        "type": "quote",
                        "attrs": {"quotee": primary_user.username, "variant": "quote"},
                        "content": [
                            {
                                "type": "paragraph",
                                "content": [
                                    {"type": "text", "text": "Test All Elements"}
                                ],
                            }
                        ],
                    },
                    {
                        "type": "paragraph",
                        "content": [
                            {"type": "text", "text": "Thanks "},
                            {"type": "mention", "attrs": {"userId": primary_user.id}},
                            {
                                "type": "text",
                                "text": ", this reply has a quote, a mention, and a note.",
                            },
                        ],
                    },
                    {
                        "type": "note",
                        "attrs": {"mode": "note", "userIds": [primary_user.id]},
                        "content": [
                            {
                                "type": "paragraph",
                                "content": [
                                    {"type": "text", "text": "A note just for you."}
                                ],
                            }
                        ],
                    },
                ],
            },
        )
        typer.echo("Test prose thread added")

        await create_pm_conversations(session, primary_user, user1, user2)
        typer.echo("PMs created")

        with open("data/deck_types.json") as f:
            deck_types_data = json.load(f)
        for deck_type_data in deck_types_data:
            session.add(DeckType(**deck_type_data))
        typer.echo("Deck Types added")

        sheet_template_repo = SheetTemplateRepository(session, primary_user)
        sheet_template = await sheet_template_repo.create(
            name="Test 1",
            system_id="custom",
        )
        # New templates start as a draft; characters can only pin published versions.
        sheet_template_version, _ = await sheet_template_repo.publish_draft(
            sheet_template
        )
        # The test layout names this list, and publishing needs it to exist.
        autocomplete_repo = AutocompleteRepository(session)
        skills_list = await autocomplete_repo.add_list("dnd5", "skills", "Skills")
        await autocomplete_repo.add_approved_terms(
            skills_list.id,
            {
                normalize_search_name(name): name
                for name in (
                    "Acrobatics",
                    "Arcana",
                    "Athletics",
                    "Perception",
                    "Performance",
                    "Persuasion",
                    "Sleight of Hand",
                    "Stealth",
                )
            },
        )
        typer.echo("Autocomplete list added")

        with open("data/test_sheet_layout.json") as f:
            test_layout = json.load(f)
        test_sheet_template = await sheet_template_repo.create(
            name="Test All Elements",
            system_id="dnd5",
            layout=test_layout,
        )
        test_template_version, _ = await sheet_template_repo.publish_draft(
            test_sheet_template
        )

        typer.echo("Sheet Templates added")

        character_repo = CharacterRepository(session, primary_user)
        character = await character_repo.create(
            label="Test 1",
            type=Character.Type.PC,
            sheet_template_id=sheet_template.id,
            sheet_template_version_id=sheet_template_version.id,
        )
        character.values = {
            "notes": {
                "type": "doc",
                "content": [
                    {
                        "type": "paragraph",
                        "attrs": {"textAlign": None},
                        "content": [
                            {
                                "type": "text",
                                "marks": [{"type": "bold"}],
                                "text": "aweva",
                            }
                        ],
                    }
                ],
            },
            "name": "Test",
        }
        typer.echo("Character added")

        full_character = await character_repo.create(
            label="Test All Elements",
            type=Character.Type.PC,
            sheet_template_id=test_sheet_template.id,
            sheet_template_version_id=test_template_version.id,
        )
        full_character.values = values_by_id(
            (await sheet_template_repo.get_version(test_template_version.id)).layout[
                "elements"
            ],
            {
                "name": "Tessa Brightwater",
                "player": "Keleth",
                "alignment": "Chaotic Good",
                "size": "Medium",
                "level": "5",
                "speed": "30",
                "is_veteran": True,
                "hp": "32",
                "inspiration": True,
                "condition": "Healthy",
                "scratch": "Owes the barkeep two silver.",
                "abilities": {
                    "str": {"score": "10", "save_prof": False},
                    "dex": {"score": "18", "save_prof": True},
                    "con": {"score": "14", "save_prof": False},
                    "int": {"score": "12", "save_prof": False},
                    "wis": {"score": "13", "save_prof": True},
                    "cha": {"score": "8", "save_prof": False},
                },
                "defenses": {
                    "ac": {"base": "12", "bonus": "4"},
                    "fort": {"base": "1", "bonus": "2"},
                    "will": {"base": "3", "bonus": "1"},
                },
                "slots": {
                    "l1": {"max": "4", "used": "1"},
                    "l2": {"max": "3", "used": "0"},
                    "l3": {"max": "2", "used": "2"},
                },
                "classes": [
                    {"class": "Rogue", "level": "3", "note": "Arcane Trickster"},
                    {"class": "Wizard", "level": "2", "note": "Evoker"},
                ],
                "attacks": [
                    {"name": "Rapier", "bonus": "7", "dice_count": "1", "die": "8"},
                    {"name": "Shortbow", "bonus": "7", "dice_count": "1", "die": "6"},
                ],
                "inventory": [
                    {"item": "Rapier", "qty": "1", "equipped": True},
                    {"item": "Healing potion", "qty": "3", "equipped": False},
                ],
                "contacts": [
                    {"who": "Marta the barkeep", "attitude": "Friendly"},
                    {"who": "The Hooded Stranger", "attitude": "Neutral"},
                ],
                "backstory": "Raised in the docks of Brightwater, Tessa learned to pick locks before she learned to read.",
                "notes": prose("Keeps a ledger of every favor owed."),
                "gm_notes": "Her debt to the Hooded Stranger comes due in session 4.",
            },
        )
        typer.echo("Full test character added")

        await create_game(session, primary_user, "dnd5", ["dnd5"])
        game = await create_game(session, user1, "custom", ["custom"])
        player_repository = PlayerRepository(session, principal=primary_user)
        await player_repository.attach_player_to_game(
            game.id, primary_user.id, state=Player.States.ACCEPTED
        )
        await character_repo.submit_to_game(character, game.id)
        await character_repo.approve(character)
        await create_game(session, user1, "custom", ["custom"])
        typer.echo("Games added")


@app.command("create-user")
@async_command
async def cli_create_user(
    username: str = typer.Option(..., prompt=True),
    email: str = typer.Option(..., prompt=True),
    password: str = typer.Option(
        ..., prompt=True, hide_input=True, confirmation_prompt=True
    ),
    activate: bool = typer.Option(True),
):
    async with session_manager.session() as session:
        user = await register_user(
            session, email=email, username=username, password=password
        )
        if activate:
            user.activate()


@app.command("create-game")
@async_command
async def cli_create_game(
    system_id: str = typer.Option("custom", prompt=True),
    allowed_systems: str = typer.Option(
        "custom", prompt="Allowed systems (comma separated)"
    ),
    gm_id: int = typer.Option(1, prompt="GM Id"),
):
    allowed_systems_list = [s.strip() for s in allowed_systems.split(",") if s.strip()]

    async with session_manager.session() as session:
        user_repository = UserRepository(session)
        gm = await user_repository.get_user(gm_id)
        if gm is None:
            typer.echo(f"No user with id {gm_id}")
            raise typer.Exit(code=1)

        game = await create_game(session, gm, system_id, allowed_systems_list)

        typer.echo(f"Game {game.id} created: {game.title}")


@app.command("create-sheet-template")
@async_command
async def cli_create_sheet_template(
    system_id: str = typer.Option("custom", prompt=True),
    user_id: int = typer.Option(default=1, prompt=True),
    name: str = typer.Option("", prompt="Name (blank for random)", show_default=False),
    status: SheetTemplate.Status = typer.Option(
        default=SheetTemplate.Status.PUBLIC, prompt=True
    ),
    layout_file: Path | None = typer.Option(
        None,
        help="JSON layout to use instead of the default layout.",
        exists=True,
        dir_okay=False,
        readable=True,
    ),
    test_layout: bool = typer.Option(
        False,
        prompt="Use the test layout?",
        help="Use data/test_sheet_layout.json, which exercises every element type. "
        "Publishing it needs a system with a `skills` autocomplete list.",
    ),
    publish: bool = typer.Option(
        True,
        prompt="Publish? (no leaves it as a draft)",
        help="Publish the draft so characters can be created from it.",
    ),
):
    name = name.strip() or " ".join(mimesis_text.words(3))
    if test_layout and layout_file is not None:
        typer.echo("Use either --layout-file or the test layout, not both")
        raise typer.Exit(code=1)
    if test_layout:
        layout_file = Path("data/test_sheet_layout.json")
    layout = None
    if layout_file is not None:
        try:
            layout = json.loads(layout_file.read_text(encoding="utf-8"))
        except json.JSONDecodeError as e:
            typer.echo(f"{layout_file} is not valid JSON: {e}")
            raise typer.Exit(code=1)

    async with session_manager.session() as session:
        user = await UserRepository(session).get_user(user_id)
        if user is None:
            typer.echo(f"No user with id {user_id}")
            raise typer.Exit(code=1)

        if await SystemRepository(session).get_by_id(system_id) is None:
            typer.echo(f"No system with id {system_id}")
            raise typer.Exit(code=1)

        repository = SheetTemplateRepository(session, principal=user)
        sheet_template = await repository.create(
            name=name, system_id=system_id, layout=layout
        )
        sheet_template.status = status

        # Same gates as the API: drafts only need the shape check, publishing
        # runs the full publish validation.
        try:
            if publish:
                version, _ = await repository.publish_draft(sheet_template)
            else:
                validate_template_layout(
                    (await repository.get_draft(sheet_template.id)).layout
                )
        except ValidationError as e:
            typer.echo(f"Invalid layout: {e}")
            raise typer.Exit(code=1)

        if publish:
            typer.echo(
                f"Template {sheet_template.id} created and published "
                f"(v{version.number}): {sheet_template.name}"
            )
        else:
            typer.echo(
                f"Template {sheet_template.id} created as a draft: "
                f"{sheet_template.name}"
            )


@app.command()
@async_command
async def create_character(
    template_id: int = typer.Option(default=1, prompt=True),
    user_id: int = typer.Option(default=1, prompt=True),
    type: Character.Type = typer.Option(default=Character.Type.PC, prompt=True),
    in_library: bool = typer.Option(default=True, prompt=True),
    label: str = typer.Option(
        "", prompt="Label (blank for random)", show_default=False
    ),
):
    label = label.strip() or " ".join(mimesis_text.words(3))
    async with session_manager.session() as session:
        user_repository = UserRepository(session)
        user = await user_repository.get_user(user_id)
        if user is None:
            typer.echo(f"No user with id {user_id}")
            raise typer.Exit(code=1)

        sheet_template_repository = SheetTemplateRepository(session, principal=user)
        if await sheet_template_repository.get(template_id) is None:
            typer.echo(f"No template with id {template_id}")
            raise typer.Exit(code=1)
        version = await sheet_template_repository.get_latest_published(template_id)
        if version is None:
            typer.echo(f"Template {template_id} has no published version")
            raise typer.Exit(code=1)

        character_repository = CharacterRepository(session, principal=user)
        character = await character_repository.create(
            label=label,
            type=type,
            sheet_template_id=template_id,
            sheet_template_version_id=version.id,
        )
        character.user_id = user_id
        character.in_library = in_library
        typer.echo(f"Character {character.id} created: {character.label}")


def random_post_content() -> tuple[str, dict]:
    title = " ".join(mimesis_text.words(3))
    body = prose(mimesis_text.text(quantity=random.randint(3, 5)))
    return title, body


@app.command("create-thread")
@async_command
async def cli_create_thread(
    forum_id: int = typer.Option(default=4, prompt=True),
    user_id: int = typer.Option(default=1, prompt=True),
    test_prose: bool = typer.Option(
        False,
        prompt="Use the test prose?",
        help="Use data/test_prose.json, which exercises every editor feature.",
    ),
):
    async with session_manager.session() as session:
        user = await UserRepository(session).get_user(user_id)
        if user is None:
            typer.echo(f"No user with id {user_id}")
            raise typer.Exit(code=1)

        if await ForumRepository(session, principal=user).get(forum_id) is None:
            typer.echo(f"No forum with id {forum_id}")
            raise typer.Exit(code=1)

        if test_prose:
            title = "Test All Elements"
            thread = await create_test_prose_thread(session, user, forum_id, title)
        else:
            thread, title = await create_thread(session, user, forum_id)

        typer.echo(f"Thread {thread.id} created in forum {forum_id}: {title}")


@app.command("create-post")
@async_command
async def cli_create_post(
    thread_id: int = typer.Option(..., prompt=True),
    user_id: int = typer.Option(default=1, prompt=True),
):
    async with session_manager.session() as session:
        user = await UserRepository(session).get_user(user_id)
        if user is None:
            typer.echo(f"No user with id {user_id}")
            raise typer.Exit(code=1)

        post, thread = await create_post(session, user, thread_id)

        typer.echo(f"Post {post.id} created in thread {thread.id}")


@app.command("create-posts")
@async_command
async def cli_create_posts(
    thread_id: int = typer.Option(..., prompt=True),
    count: int = typer.Option(..., min=1, prompt="Number of posts"),
    user_ids: str = typer.Option(
        "1",
        help="Comma-separated user ids; each post is written by one picked at random.",
    ),
):
    try:
        ids = [int(part) for part in user_ids.split(",") if part.strip()]
    except ValueError:
        typer.echo(f"Invalid user ids: {user_ids}")
        raise typer.Exit(code=1)
    if not ids:
        ids = [1]

    async with session_manager.session() as session:
        user_repository = UserRepository(session)
        users = []
        for user_id in dict.fromkeys(ids):
            user = await user_repository.get_user(user_id)
            if user is None:
                typer.echo(f"No user with id {user_id}")
                raise typer.Exit(code=1)
            users.append(user)

        for _ in range(count):
            await create_post(session, random.choice(users), thread_id)

        typer.echo(f"{count} posts created in thread {thread_id}")


if __name__ == "__main__":
    app()

    asyncio.run(session_manager.close())
