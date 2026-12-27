import secrets
from typing import Literal

from fastapi import APIRouter, BackgroundTasks, File, Query, UploadFile, status

from app.characters.functions import can_view_character
from app.configs import configs
from app.database import DBSessionDependency
from app.exceptions import (
    ConflictException,
    ForbiddenException,
    NotFoundException,
    ValidationError,
)
from app.events.functions import (
    notify_character_submitted,
    notify_game_application,
    notify_game_gm_invite,
    notify_game_gm_transfer,
    notify_game_invite,
)
from app.games import schemas
from app.games.functions import (
    INVITE_TEMPLATE,
    background_path,
    build_advanced_options_data,
    build_background_data,
    can_view_game,
    game_summary,
    generic_game_summary,
    get_background,
    get_deck_or_404,
    get_game_or_404,
    get_player_or_404,
    merge_advanced_options,
    queue_gm_email,
    queue_player_email,
    require_game_exists,
    require_gm,
    require_not_retired,
    send_new_game_email,
    unread_game_ids,
)
from app.helpers.avatars import read_avatar_upload
from app.helpers.decorators import public
from app.helpers.images import process_image_upload, read_image_upload, save_image
from app.helpers.remote_image import fetch_remote_image
from app.middleware import Principal
from app.models import Character, Deck, Game, Player
from app.models.game import POST_FREQUENCY_PATTERN
from app.repositories.game_repository import BrowseFilters
from app.quick_npcs.functions import (
    access_scope,
    build_game_npcs,
    build_image_data,
    can_edit_npc,
    drop_npc_access,
    get_npc_or_404,
    give_npc_access_to_all,
    require_npc_image,
    store_npc_image,
    update_game_npc_fields,
)
from app.quick_npcs.functions import (
    bulk_delete_game_npcs as bulk_delete_npcs,
)
from app.quick_npcs.functions import (
    bulk_update_game_npcs as bulk_update_npcs,
)
from app.quick_npcs.functions import (
    create_game_npc as create_npc_in_game,
)
from app.quick_npcs.schemas import (
    BulkNPCDeleteInput,
    BulkNPCUpdateInput,
    LinkImageInput,
    NPCData,
    NPCImageData,
    PostedNPCInput,
    UpdateNPCInput,
)
from app.repositories import (
    CharacterRepository,
    DeckRepository,
    FavoritesRepository,
    GameRepository,
    NPCOwner,
    PlayerRepository,
    QuickNPCRepository,
    SystemRepository,
    UserRepository,
)
from app.repositories.player_repository import DuplicatePlayerError

games = APIRouter(prefix="/games")

BACKGROUND_MAX_DIMENSION = 1920
BACKGROUND_MAX_BYTES = 10 * 1024 * 1024


@games.post("/", response_model=schemas.GameIdResponse)
async def create_game(
    db_session: DBSessionDependency,
    principal: Principal,
    game_data: schemas.NewGameInput,
    background_tasks: BackgroundTasks,
):
    system_repository = SystemRepository(db_session)
    system = await system_repository.get_by_id(game_data.system_id)
    if system is None:
        raise NotFoundException("System not found")

    char_sheets = await system_repository.get_by_ids(game_data.allowed_char_sheets)
    if len(char_sheets) != len(set(game_data.allowed_char_sheets)):
        raise NotFoundException("One or more allowed char sheets not found")

    game_repository = GameRepository(db_session, principal=principal)
    game = await game_repository.create(
        game_data.title,
        game_data.system_id,
        game_data.allowed_char_sheets,
        principal.id,
        game_data.post_frequency,
        game_data.num_players,
        game_data.chars_per_player,
        game_data.description,
        game_data.char_gen_info,
        game_data.public,
        game_data.recruitment_thread_id,
        merge_advanced_options(None, game_data.advanced_options),
    )

    if (
        game.public
        and game.status is Game.Statuses.OPEN
        and configs.EMAIL_ENABLED
        and configs.MASS_EMAIL_ENABLED
    ):
        recipients = await UserRepository(db_session).get_new_game_mail_recipients(
            system.id, principal.id
        )
        if recipients:
            background_tasks.add_task(
                send_new_game_email,
                recipients,
                game_id=game.id,
                title=game.title,
                num_players=game.num_players,
                system_id=system.id,
                system_name=system.name,
                has_logo=system.has_logo,
                gm_id=principal.id,
                gm_username=principal.username,
            )

    return schemas.GameIdResponse(id=game.id)


def _game_to_data(
    game: Game, player_counts: dict[int, int], favorited_ids: set[int]
) -> schemas.GameData:
    return schemas.GameData(
        id=game.id,
        title=game.title,
        system=game.system.name,
        gm=schemas.UserData(id=game.gm.id, username=game.gm.username),
        post_frequency=schemas.PostFrequencyData(
            times_per=game.post_frequency.times_per,
            per_period=game.post_frequency.per_period,
        ),
        num_players=game.num_players,
        player_count=player_counts.get(game.id, 0),
        forum_id=game.root_forum_id,
        is_retired=game.retired is not None,
        status=game.status.name.lower(),
        public=game.public,
        favorited=game.id in favorited_ids,
    )


async def _get_player_counts_and_favorites(
    db_session: DBSessionDependency,
    game_repository: GameRepository,
    principal: Principal,
    game_ids: list[int],
) -> tuple[dict[int, int], set[int]]:
    player_counts = await game_repository.get_player_counts(game_ids)

    favorited_ids: set[int] = set()
    if principal is not None:
        favorites_repository = FavoritesRepository(db_session, principal)
        favorited_ids = await favorites_repository.get_favorited_game_ids(game_ids)

    return player_counts, favorited_ids


@games.get("/", response_model=schemas.GetGamesResponse)
@public
async def get_games(
    db_session: DBSessionDependency,
    principal: Principal,
    search: str | None = None,
    systems: list[str] = Query([]),
    status_filter: Literal["open", "closed"] | None = Query(None, alias="status"),
    freq_op: Literal["gte", "lte", "eq"] | None = None,
    freq: str | None = Query(None, pattern=rf"^{POST_FREQUENCY_PATTERN.pattern}$"),
    page: int = 1,
):
    if page < 1:
        page = 1

    posts_per_week = None
    if freq_op is not None and freq is not None:
        times, period = freq.split("/")
        posts_per_week = int(times) * (7 if period == "d" else 1)
    filters = BrowseFilters(
        search=search,
        system_ids=systems,
        status=Game.Statuses[status_filter.upper()] if status_filter else None,
        freq_op=freq_op,
        posts_per_week=posts_per_week,
    )

    game_repository = GameRepository(db_session, principal=principal)
    games = await game_repository.get_browse(filters, page=page)
    count = await game_repository.count_browse(filters)

    game_ids = [game.id for game in games]
    player_counts, favorited_ids = await _get_player_counts_and_favorites(
        db_session, game_repository, principal, game_ids
    )

    return schemas.GetGamesResponse(
        games=[_game_to_data(game, player_counts, favorited_ids) for game in games],
        count=count,
        page=page,
    )


@games.get("/my", response_model=schemas.GetMyGamesResponse)
async def get_my_games(db_session: DBSessionDependency, principal: Principal):
    game_repository = GameRepository(db_session, principal=principal)
    games = await game_repository.get_player_games(principal.id)

    game_ids = [game.id for game in games]
    player_counts, favorited_ids = await _get_player_counts_and_favorites(
        db_session, game_repository, principal, game_ids
    )
    gm_game_ids = await game_repository.get_principal_gm_game_ids(game_ids)
    last_activity = await game_repository.get_last_activity(game_ids)
    unread_ids = await unread_game_ids(db_session, principal, games)

    # Games come back by title; the sort is stable, so ties stay in title order.
    games.sort(
        key=lambda game: (game.id not in favorited_ids, game.system.sort_name),
    )
    return schemas.GetMyGamesResponse(
        games=[
            schemas.MyGameData(
                **_game_to_data(game, player_counts, favorited_ids).model_dump(),
                is_gm=game.id in gm_game_ids,
                system_sort_name=game.system.sort_name,
                last_activity=last_activity.get(game.id),
                has_unread=game.id in unread_ids,
            )
            for game in games
        ],
    )


LATEST_GAMES_LIMIT = 3


@games.get("/latest", response_model=schemas.GetLatestGamesResponse)
@public
async def get_latest_games(
    db_session: DBSessionDependency,
    principal: Principal,
    system: str | None = None,
    exclude_mine: bool = False,
):
    """The newest unretired games. ``exclude_mine`` leaves out those the principal
    has any player row in (ignored for guests)."""
    game_repository = GameRepository(db_session, principal=principal)
    games = await game_repository.get_latest(
        system,
        LATEST_GAMES_LIMIT,
        exclude_user_id=principal.id if exclude_mine and principal else None,
    )

    game_ids = [game.id for game in games]
    player_counts, favorited_ids = await _get_player_counts_and_favorites(
        db_session, game_repository, principal, game_ids
    )

    return schemas.GetLatestGamesResponse(
        games=[_game_to_data(game, player_counts, favorited_ids) for game in games],
    )


@games.get("/{game_id}", response_model=schemas.GetGameResponse)
@public
async def get_game(game_id: int, db_session: DBSessionDependency, principal: Principal):
    game_repository = GameRepository(db_session, principal=principal)
    game = await get_game_or_404(game_repository, game_id)

    player_repository = PlayerRepository(db_session, principal=principal)
    viewer_player = None
    viewer_state = None
    if principal is not None:
        viewer_player = await player_repository.get_player(game_id, principal.id)
        if viewer_player is not None:
            viewer_state = viewer_player.state.value
    viewer_is_gm = viewer_player is not None and viewer_player.is_gm

    favorited = False
    if principal is not None:
        favorites_repository = FavoritesRepository(db_session, principal)
        favorited = await favorites_repository.get_game_favorite_status(game_id)

    basic_data = {
        "id": game.id,
        "title": game.title,
        "system": game.system_id,
        "gm": schemas.UserData(id=game.gm.id, username=game.gm.username),
        "created": game.created,
        "end": game.end,
        "post_frequency": schemas.PostFrequencyData(
            times_per=game.post_frequency.times_per,
            per_period=game.post_frequency.per_period,
        ),
        "num_players": game.num_players,
        "chars_per_player": game.chars_per_player,
        "root_forum_id": game.root_forum_id,
        "status": game.status.name.lower(),
        "public": game.public,
        "retired": game.retired,
        "viewer_state": viewer_state,
        "favorited": favorited,
    }

    if not await can_view_game(db_session, principal, game, viewer_player):
        return schemas.GetGameResponse(
            **basic_data,
            can_view=False,
            allowed_char_sheets=[],
            description=None,
            summary=generic_game_summary(game),
            char_gen_info=None,
            recruitment_thread_id=None,
            advanced_options=None,
            players=[],
        )

    is_gm = principal is not None and principal.id == game.gm_id
    all_players = await player_repository.get_players_for_game(
        game_id, only_accepted=not is_gm
    )

    # Pending submissions are only shown to the GMs and the character's owner.
    character_repository = CharacterRepository(db_session, principal=principal)
    characters_by_user: dict[int, list[schemas.PlayerCharacterData]] = {}
    for character in await character_repository.get_in_game(game_id):
        if not (
            character.approved
            or viewer_is_gm
            or (principal is not None and character.user_id == principal.id)
        ):
            continue
        characters_by_user.setdefault(character.user_id, []).append(
            schemas.PlayerCharacterData(
                id=character.id,
                label=character.label,
                name=character.name,
                type=character.type,
                approved=character.approved,
                can_view=can_view_character(character, principal, viewer_is_gm),
            )
        )

    players = [
        schemas.PlayerData(
            id=player.user.id,
            username=player.user.username,
            is_gm=player.is_gm,
            gm_invited=player.gm_invited,
            gm_transfer_offered=player.gm_transfer_offered,
            state=player.state.value,
            characters=characters_by_user.get(player.user.id, []),
        )
        for player in all_players
    ]

    return schemas.GetGameResponse(
        **basic_data,
        can_view=True,
        allowed_char_sheets=[system.id for system in game.allowed_char_sheets],
        description=game.description,
        summary=game_summary(game),
        char_gen_info=game.char_gen_info,
        recruitment_thread_id=game.recruitment_thread_id,
        advanced_options=build_advanced_options_data(game.advanced_options),
        players=players,
    )


@games.patch("/{game_id}", response_model=schemas.GameIdResponse)
async def update_game(
    game_id: int,
    request_body: schemas.UpdateGameInput,
    db_session: DBSessionDependency,
    principal: Principal,
):
    game_repository = GameRepository(db_session, principal=principal)
    game = await get_game_or_404(game_repository, game_id)

    if principal.id != game.gm_id:
        raise ForbiddenException("Only game masters can edit games")

    system_repository = SystemRepository(db_session)
    system = await system_repository.get_by_id(request_body.system_id)
    if system is None:
        raise NotFoundException("System not found")

    update_data = request_body.model_dump()
    char_sheets = await system_repository.get_by_ids(request_body.allowed_char_sheets)
    if len(char_sheets) != len(set(request_body.allowed_char_sheets)):
        raise NotFoundException("One or more allowed char sheets not found")
    update_data["allowed_char_sheets"] = list(char_sheets)
    update_data["advanced_options"] = merge_advanced_options(
        game.advanced_options, request_body.advanced_options
    )

    return await game_repository.update(game, **update_data)


@games.post("/{game_id}/background", response_model=schemas.BackgroundData)
async def upload_game_background(
    game_id: int,
    db_session: DBSessionDependency,
    principal: Principal,
    image: UploadFile = File(...),
):
    game_repository = GameRepository(db_session, principal=principal)
    game = await get_game_or_404(game_repository, game_id)

    if principal.id != game.gm_id:
        raise ForbiddenException("Only game masters can edit games")

    contents = await read_image_upload(image, BACKGROUND_MAX_BYTES, "Background")
    processed, ext = process_image_upload(
        contents, BACKGROUND_MAX_DIMENSION, BACKGROUND_MAX_BYTES, "Background"
    )
    filename = f"{secrets.token_hex(16)}.{ext}"
    save_image(processed, background_path(filename))

    old = get_background(game.advanced_options)
    settings = old.model_dump() if old else {}
    background = schemas.BackgroundOptions(**{**settings, "image": filename})
    await game_repository.update(
        game,
        advanced_options={
            **(game.advanced_options or {}),
            "background": background.model_dump(),
        },
    )
    if old:
        background_path(old.image).unlink(missing_ok=True)

    return build_background_data(background)


@games.delete("/{game_id}/background", status_code=status.HTTP_204_NO_CONTENT)
async def delete_game_background(
    game_id: int, db_session: DBSessionDependency, principal: Principal
):
    game_repository = GameRepository(db_session, principal=principal)
    game = await get_game_or_404(game_repository, game_id)

    if principal.id != game.gm_id:
        raise ForbiddenException("Only game masters can edit games")

    options = dict(game.advanced_options or {})
    old = get_background(options)
    if "background" not in options:
        return
    del options["background"]
    await game_repository.update(game, advanced_options=options or None)
    if old:
        background_path(old.image).unlink(missing_ok=True)


@games.patch("/{game_id}/toggle/{key}", status_code=status.HTTP_204_NO_CONTENT)
async def toggle_game_flag(
    game_id: int,
    key: Literal["status", "public"],
    db_session: DBSessionDependency,
    principal: Principal,
):
    game_repository = GameRepository(db_session, principal=principal)
    game = await get_game_or_404(game_repository, game_id)

    if principal.id != game.gm_id:
        raise ForbiddenException("Only game masters can edit games")

    if key == "status":
        new_value = (
            Game.Statuses.CLOSED
            if game.status is Game.Statuses.OPEN
            else Game.Statuses.OPEN
        )
    else:
        new_value = not game.public

    await game_repository.update(game, **{key: new_value})


@games.post("/{game_id}/favorite", response_model=schemas.FavoriteGameResponse)
async def favorite_game(
    game_id: int, db_session: DBSessionDependency, principal: Principal
):
    game_repository = GameRepository(db_session, principal=principal)
    await require_game_exists(game_repository, game_id)

    favorites_repository = FavoritesRepository(db_session, principal)
    is_favorite = await favorites_repository.toggle_game_favorite(game_id)

    return schemas.FavoriteGameResponse(favorite=is_favorite)


@games.post("/{game_id}/invite", status_code=status.HTTP_204_NO_CONTENT)
async def invite_player(
    game_id: int,
    request_body: schemas.InvitePlayerInput,
    db_session: DBSessionDependency,
    principal: Principal,
    background_tasks: BackgroundTasks,
):
    game_repository = GameRepository(db_session, principal=principal)
    game = await get_game_or_404(game_repository, game_id)

    player_repository = PlayerRepository(db_session, principal=principal)
    await require_gm(
        player_repository, game_id, principal.id, "Only game masters can invite players"
    )

    username = request_body.username
    user_repository = UserRepository(db_session)
    user = await user_repository.get_user_by_username(username)
    if user is None:
        raise NotFoundException("User not found")

    try:
        await player_repository.attach_player_to_game(
            game_id, user.id, state=Player.States.INVITED
        )
    except DuplicatePlayerError as e:
        raise ConflictException("Player already invited to game") from e

    await notify_game_invite(db_session, principal, game_id, user.id)

    await queue_player_email(
        background_tasks,
        db_session,
        game,
        principal,
        user.id,
        subject="Game invite",
        headline="You're invited!",
        template=INVITE_TEMPLATE,
        inviter_username=principal.username,
    )


@games.post("/{game_id}/apply", status_code=status.HTTP_204_NO_CONTENT)
async def apply_to_game(
    game_id: int,
    db_session: DBSessionDependency,
    principal: Principal,
    background_tasks: BackgroundTasks,
):
    game_repository = GameRepository(db_session, principal=principal)
    game = await get_game_or_404(game_repository, game_id)
    if game.status is Game.Statuses.CLOSED or not game.public:
        raise ForbiddenException("Game is not accepting applications")

    player_repository = PlayerRepository(db_session, principal=principal)

    try:
        await player_repository.attach_player_to_game(
            game_id, principal.id, state=Player.States.APPLIED
        )
    except DuplicatePlayerError as e:
        raise ConflictException("Player already in game") from e

    await notify_game_application(db_session, principal, game_id)

    await queue_gm_email(
        background_tasks,
        db_session,
        game,
        principal,
        exclude_user_ids=[principal.id],
        subject="New application",
        headline="New application",
        message=f"{principal.username} has applied to join this game.",
    )


@games.post(
    "/{game_id}/player/{user_id}/approve", status_code=status.HTTP_204_NO_CONTENT
)
async def approve_player(
    game_id: int,
    user_id: int,
    db_session: DBSessionDependency,
    principal: Principal,
    background_tasks: BackgroundTasks,
):
    game_repository = GameRepository(db_session, principal=principal)
    game = await get_game_or_404(game_repository, game_id)

    player_repository = PlayerRepository(db_session, principal=principal)
    await require_gm(
        player_repository,
        game_id,
        principal.id,
        "Only game masters can approve players",
    )

    player = await get_player_or_404(player_repository, game_id, user_id)
    if player.state is Player.States.ACCEPTED:
        raise ConflictException("Player already accepted")

    await player_repository.update_state(player, state=Player.States.ACCEPTED)

    await queue_player_email(
        background_tasks,
        db_session,
        game,
        principal,
        user_id,
        subject="You're in!",
        headline="You're in!",
        message="Your application was accepted. Welcome to the game!",
    )


@games.post("/{game_id}/accept_invite", status_code=status.HTTP_204_NO_CONTENT)
async def accept_invite(
    game_id: int,
    db_session: DBSessionDependency,
    principal: Principal,
    background_tasks: BackgroundTasks,
):
    game_repository = GameRepository(db_session, principal=principal)
    game = await get_game_or_404(game_repository, game_id)

    player_repository = PlayerRepository(db_session, principal=principal)
    player = await get_player_or_404(player_repository, game_id, principal.id)
    if player.state is not Player.States.INVITED:
        raise ConflictException("No pending invite for this game")

    await player_repository.update_state(player, state=Player.States.ACCEPTED)

    await queue_gm_email(
        background_tasks,
        db_session,
        game,
        principal,
        exclude_user_ids=[principal.id],
        subject="Invite accepted",
        headline="Invite accepted",
        message=f"{principal.username} accepted their invite to this game.",
    )


@games.post(
    "/{game_id}/player/{user_id}/invite_gm", status_code=status.HTTP_204_NO_CONTENT
)
async def invite_gm(
    game_id: int,
    user_id: int,
    db_session: DBSessionDependency,
    principal: Principal,
    background_tasks: BackgroundTasks,
):
    game_repository = GameRepository(db_session, principal=principal)
    game = await get_game_or_404(game_repository, game_id)

    player_repository = PlayerRepository(db_session, principal=principal)
    await require_gm(
        player_repository,
        game_id,
        principal.id,
        "Only game masters can ask players to co-GM",
    )

    player = await get_player_or_404(player_repository, game_id, user_id)
    if player.state is not Player.States.ACCEPTED:
        raise ConflictException("Only accepted players can be asked to co-GM")
    if player.is_gm:
        raise ConflictException("Player is already a GM")
    if player.gm_invited:
        raise ConflictException("Player has already been asked to co-GM")

    await player_repository.update_state(player, gm_invited=True)

    await notify_game_gm_invite(db_session, principal, game_id, user_id)

    await queue_player_email(
        background_tasks,
        db_session,
        game,
        principal,
        user_id,
        subject="Co-GM request",
        headline="Co-GM request",
        message=f"{principal.username} asked you to co-GM this game. "
        "Open the game to accept or decline.",
    )


@games.delete(
    "/{game_id}/player/{user_id}/invite_gm", status_code=status.HTTP_204_NO_CONTENT
)
async def cancel_gm_invite(
    game_id: int,
    user_id: int,
    db_session: DBSessionDependency,
    principal: Principal,
):
    game_repository = GameRepository(db_session, principal=principal)
    await get_game_or_404(game_repository, game_id)

    player_repository = PlayerRepository(db_session, principal=principal)
    await require_gm(
        player_repository,
        game_id,
        principal.id,
        "Only game masters can cancel co-GM requests",
    )

    player = await get_player_or_404(player_repository, game_id, user_id)
    if not player.gm_invited:
        raise ConflictException("No pending co-GM request for this player")

    await player_repository.update_state(player, gm_invited=False)


@games.post("/{game_id}/accept_gm", status_code=status.HTTP_204_NO_CONTENT)
async def accept_gm(
    game_id: int,
    db_session: DBSessionDependency,
    principal: Principal,
    background_tasks: BackgroundTasks,
):
    game_repository = GameRepository(db_session, principal=principal)
    game = await get_game_or_404(game_repository, game_id)

    player_repository = PlayerRepository(db_session, principal=principal)
    player = await get_player_or_404(player_repository, game_id, principal.id)
    if not player.gm_invited:
        raise ConflictException("No pending co-GM request for this game")

    await player_repository.update_state(player, is_gm=True, gm_invited=False)
    await give_npc_access_to_all(db_session, principal, game_id, principal.id)

    await queue_gm_email(
        background_tasks,
        db_session,
        game,
        principal,
        exclude_user_ids=[principal.id],
        subject="Co-GM request accepted",
        headline="Co-GM request accepted",
        message=f"{principal.username} accepted the request to co-GM this game.",
    )


@games.post("/{game_id}/decline_gm", status_code=status.HTTP_204_NO_CONTENT)
async def decline_gm(
    game_id: int,
    db_session: DBSessionDependency,
    principal: Principal,
    background_tasks: BackgroundTasks,
):
    game_repository = GameRepository(db_session, principal=principal)
    game = await get_game_or_404(game_repository, game_id)

    player_repository = PlayerRepository(db_session, principal=principal)
    player = await get_player_or_404(player_repository, game_id, principal.id)
    if not player.gm_invited:
        raise ConflictException("No pending co-GM request for this game")

    await player_repository.update_state(player, gm_invited=False)

    await queue_gm_email(
        background_tasks,
        db_session,
        game,
        principal,
        exclude_user_ids=[principal.id],
        subject="Co-GM request declined",
        headline="Co-GM request declined",
        message=f"{principal.username} declined the request to co-GM this game.",
    )


@games.post(
    "/{game_id}/player/{user_id}/remove_gm", status_code=status.HTTP_204_NO_CONTENT
)
async def remove_gm(
    game_id: int,
    user_id: int,
    db_session: DBSessionDependency,
    principal: Principal,
    background_tasks: BackgroundTasks,
):
    game_repository = GameRepository(db_session, principal=principal)
    game = await get_game_or_404(game_repository, game_id)

    player_repository = PlayerRepository(db_session, principal=principal)
    await require_gm(
        player_repository,
        game_id,
        principal.id,
        "Only game masters can remove GMs",
    )

    if user_id == game.gm_id:
        raise ForbiddenException("Primary GM cannot be demoted")

    player = await get_player_or_404(player_repository, game_id, user_id)
    if not player.is_gm:
        raise ConflictException("Player is not a GM")

    await player_repository.update_state(player, is_gm=False, gm_transfer_offered=False)
    await drop_npc_access(db_session, principal, game_id, user_id)

    await queue_player_email(
        background_tasks,
        db_session,
        game,
        principal,
        user_id,
        subject="You're no longer a GM",
        headline="You're no longer a GM",
        message=f"{principal.username} removed you as a GM of this game. "
        "You're still a player in it.",
        to_gms=True,
    )


@games.post(
    "/{game_id}/player/{user_id}/transfer_gm", status_code=status.HTTP_204_NO_CONTENT
)
async def offer_transfer_gm(
    game_id: int,
    user_id: int,
    db_session: DBSessionDependency,
    principal: Principal,
    background_tasks: BackgroundTasks,
):
    game_repository = GameRepository(db_session, principal=principal)
    game = await get_game_or_404(game_repository, game_id)

    if principal.id != game.gm_id:
        raise ForbiddenException("Only the primary GM can transfer the game")
    if user_id == principal.id:
        raise ConflictException("You're already the primary GM")

    player_repository = PlayerRepository(db_session, principal=principal)
    player = await get_player_or_404(player_repository, game_id, user_id)
    if not player.is_gm or player.state is not Player.States.ACCEPTED:
        raise ConflictException("Primary GM can only be transferred to a co-GM")
    if await player_repository.has_pending_transfer(game_id):
        raise ConflictException("A primary GM transfer is already pending")

    await player_repository.update_state(player, gm_transfer_offered=True)

    await notify_game_gm_transfer(db_session, principal, game_id, user_id)

    await queue_player_email(
        background_tasks,
        db_session,
        game,
        principal,
        user_id,
        subject="Primary GM transfer request",
        headline="Primary GM request",
        message=f"{principal.username} asked you to become the primary GM of this "
        "game. Open the game to accept or decline.",
        to_gms=True,
    )


@games.delete(
    "/{game_id}/player/{user_id}/transfer_gm", status_code=status.HTTP_204_NO_CONTENT
)
async def cancel_transfer_gm(
    game_id: int,
    user_id: int,
    db_session: DBSessionDependency,
    principal: Principal,
):
    game_repository = GameRepository(db_session, principal=principal)
    game = await get_game_or_404(game_repository, game_id)

    if principal.id != game.gm_id:
        raise ForbiddenException("Only the primary GM can cancel a transfer request")

    player_repository = PlayerRepository(db_session, principal=principal)
    player = await get_player_or_404(player_repository, game_id, user_id)
    if not player.gm_transfer_offered:
        raise ConflictException("No pending transfer request for this player")

    await player_repository.update_state(player, gm_transfer_offered=False)


@games.post("/{game_id}/accept_transfer", status_code=status.HTTP_204_NO_CONTENT)
async def accept_transfer(
    game_id: int,
    db_session: DBSessionDependency,
    principal: Principal,
    background_tasks: BackgroundTasks,
):
    game_repository = GameRepository(db_session, principal=principal)
    game = await get_game_or_404(game_repository, game_id)

    player_repository = PlayerRepository(db_session, principal=principal)
    player = await get_player_or_404(player_repository, game_id, principal.id)
    if not player.gm_transfer_offered:
        raise ConflictException("No pending primary GM transfer for this game")

    await player_repository.update_state(player, gm_transfer_offered=False)
    old_gm_id = game.gm_id
    await game_repository.transfer_primary_gm(game, principal.id)
    await give_npc_access_to_all(db_session, principal, game_id, old_gm_id)

    await queue_gm_email(
        background_tasks,
        db_session,
        game,
        principal,
        exclude_user_ids=[principal.id],
        subject="Primary GM changed",
        headline="Primary GM changed",
        message=f"{principal.username} accepted and is now the primary GM.",
    )


@games.post("/{game_id}/decline_transfer", status_code=status.HTTP_204_NO_CONTENT)
async def decline_transfer(
    game_id: int,
    db_session: DBSessionDependency,
    principal: Principal,
    background_tasks: BackgroundTasks,
):
    game_repository = GameRepository(db_session, principal=principal)
    game = await get_game_or_404(game_repository, game_id)

    player_repository = PlayerRepository(db_session, principal=principal)
    player = await get_player_or_404(player_repository, game_id, principal.id)
    if not player.gm_transfer_offered:
        raise ConflictException("No pending primary GM transfer for this game")

    await player_repository.update_state(player, gm_transfer_offered=False)

    await queue_gm_email(
        background_tasks,
        db_session,
        game,
        principal,
        exclude_user_ids=[principal.id],
        subject="Primary GM transfer declined",
        headline="GM transfer declined",
        message=f"{principal.username} declined the primary GM transfer.",
    )


@games.delete("/{game_id}/player/{user_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_player(
    game_id: int,
    user_id: int,
    db_session: DBSessionDependency,
    principal: Principal,
    background_tasks: BackgroundTasks,
):
    game_repository = GameRepository(db_session, principal=principal)
    game = await get_game_or_404(game_repository, game_id)

    player_repository = PlayerRepository(db_session, principal=principal)
    player = await get_player_or_404(player_repository, game_id, user_id)

    if user_id == game.gm_id:
        raise ForbiddenException("Primary GM cannot be removed from game")
    if (
        not await player_repository.is_gm(game_id, principal.id)
        and principal.id != user_id
    ):
        raise ForbiddenException("Only game masters can edit players")

    character_repository = CharacterRepository(db_session, principal=principal)
    await character_repository.remove_user_characters_from_game(game_id, user_id)
    was_state, was_gm = player.state, player.is_gm
    await player_repository.delete_player(player)
    await drop_npc_access(db_session, principal, game_id, user_id)

    if was_state is Player.States.INVITED:
        return

    if principal.id == user_id:
        # The leaver isn't told, but the other GMs are (a co-GM leaving included).
        if was_state is Player.States.APPLIED:
            subject, message = (
                "Application withdrawn",
                f"{principal.username} withdrew their application.",
            )
        elif was_gm:
            subject, message = (
                "A GM left the game",
                f"{principal.username}, a GM of this game, has left it.",
            )
        else:
            subject, message = (
                "A player left the game",
                f"{principal.username} has left this game.",
            )
        await queue_gm_email(
            background_tasks,
            db_session,
            game,
            principal,
            exclude_user_ids=[principal.id],
            subject=subject,
            headline=subject,
            message=message,
        )
        return

    if was_state is Player.States.APPLIED:
        subject, message = (
            "Application declined",
            f"{principal.username} declined your application to join this game.",
        )
    else:
        subject, message = (
            "Removed from the game",
            f"{principal.username} removed you from this game.",
        )
    # A removed co-GM is told too: losing the game outright isn't a routine GM action.
    await queue_player_email(
        background_tasks,
        db_session,
        game,
        principal,
        user_id,
        subject=subject,
        headline=subject,
        message=message,
        to_gms=was_gm,
    )


async def _get_game_character_or_404(
    character_repository: CharacterRepository, game_id: int, character_id: int
) -> Character:
    character = await character_repository.get(character_id)
    if character is None or character.game_id != game_id:
        raise NotFoundException("Character not in game")
    return character


@games.post("/{game_id}/characters", status_code=status.HTTP_204_NO_CONTENT)
async def submit_character(
    game_id: int,
    data: schemas.SubmitCharacterInput,
    db_session: DBSessionDependency,
    principal: Principal,
    background_tasks: BackgroundTasks,
):
    game_repository = GameRepository(db_session, principal=principal)
    game = await get_game_or_404(game_repository, game_id)
    if game.retired:
        raise ForbiddenException("Game is retired")

    player_repository = PlayerRepository(db_session, principal=principal)
    player = await player_repository.get_player(game_id, principal.id)
    if player is None or player.state is not Player.States.ACCEPTED:
        raise ForbiddenException("Only players in the game can submit characters")

    character_repository = CharacterRepository(db_session, principal=principal)
    character = await character_repository.get(data.character_id)
    if character is None:
        raise NotFoundException("Character not found")
    if character.user_id != principal.id:
        raise ForbiddenException("Character not available")
    if character.game_id is not None:
        raise ConflictException("Character is already in a game")
    allowed_systems = {system.id for system in game.allowed_char_sheets}
    if character.character_sheet.system_id not in allowed_systems:
        raise ValidationError("Character sheet isn't allowed in this game")
    if not (character.name or "").strip():
        raise ValidationError("Give your character a name before submitting it")
    # Only approved characters count toward the limit, so a player can put up
    # several for the GM to pick from. GMs aren't held to it, so they can bring
    # in NPCs.
    if (
        not player.is_gm
        and await character_repository.count_approved_in_game(game_id)
        >= game.chars_per_player
    ):
        raise ForbiddenException("You cannot submit any more characters to this game")

    # A GM would only be approving their own submission, so it skips the queue.
    await character_repository.submit_to_game(character, game_id, approved=player.is_gm)

    if not player.is_gm:
        await notify_character_submitted(db_session, principal, game_id, character.id)
        await queue_gm_email(
            background_tasks,
            db_session,
            game,
            principal,
            exclude_user_ids=[principal.id],
            subject="Character submitted",
            headline="Character submitted",
            message=f"{principal.username} submitted the character "
            f'"{character.name}" for approval.',
        )


@games.post(
    "/{game_id}/characters/{character_id}/approve",
    status_code=status.HTTP_204_NO_CONTENT,
)
async def approve_character(
    game_id: int,
    character_id: int,
    db_session: DBSessionDependency,
    principal: Principal,
    background_tasks: BackgroundTasks,
):
    game_repository = GameRepository(db_session, principal=principal)
    game = await get_game_or_404(game_repository, game_id)

    player_repository = PlayerRepository(db_session, principal=principal)
    await require_gm(
        player_repository,
        game_id,
        principal.id,
        "Only game masters can approve characters",
    )

    character_repository = CharacterRepository(db_session, principal=principal)
    character = await _get_game_character_or_404(
        character_repository, game_id, character_id
    )
    if character.approved:
        raise ConflictException("Character already approved")
    if not (character.name or "").strip():
        raise ValidationError("This character needs a name before it can be approved")

    await character_repository.approve(character)

    await queue_player_email(
        background_tasks,
        db_session,
        game,
        principal,
        character.user_id,
        subject="Character approved",
        headline="Character approved",
        message=f'{principal.username} approved your character "{character.name}".',
    )


@games.delete(
    "/{game_id}/characters/{character_id}", status_code=status.HTTP_204_NO_CONTENT
)
async def remove_character(
    game_id: int,
    character_id: int,
    db_session: DBSessionDependency,
    principal: Principal,
    background_tasks: BackgroundTasks,
):
    """Reject a pending character, remove an approved one, or (for the owner)
    withdraw either."""
    game_repository = GameRepository(db_session, principal=principal)
    game = await get_game_or_404(game_repository, game_id)

    character_repository = CharacterRepository(db_session, principal=principal)
    character = await _get_game_character_or_404(
        character_repository, game_id, character_id
    )

    player_repository = PlayerRepository(db_session, principal=principal)
    if character.user_id != principal.id and not await player_repository.is_gm(
        game_id, principal.id
    ):
        raise ForbiddenException(
            "Only game masters can remove other players' characters"
        )

    was_approved = character.approved
    await character_repository.remove_from_game(character)

    if was_approved:
        subject = "Character removed"
        message = f'{principal.username} removed your character "{character.name}".'
    else:
        subject = "Character rejected"
        message = f'{principal.username} rejected your character "{character.name}".'
    await queue_player_email(
        background_tasks,
        db_session,
        game,
        principal,
        character.user_id,
        subject=subject,
        headline=subject,
        message=message,
    )


def _deck_to_data(deck: Deck) -> schemas.DeckData:
    return schemas.DeckData(
        id=deck.id,
        label=deck.label,
        type=deck.type_id,
        size=deck.type.deck_size,
        position=deck.position,
        permissions=[permission.user_id for permission in deck.permissions],
    )


async def _require_viewable_game(
    db_session: DBSessionDependency, principal: Principal, game_id: int
) -> None:
    game_repository = GameRepository(db_session, principal=principal)
    game = await get_game_or_404(game_repository, game_id)
    player = await PlayerRepository(db_session, principal=principal).get_player(
        game_id, principal.id
    )
    if not await can_view_game(db_session, principal, game, player):
        raise ForbiddenException("This game is private")


@games.get("/{game_id}/decks", response_model=schemas.GetDecksResponse)
async def get_decks(
    game_id: int,
    db_session: DBSessionDependency,
    principal: Principal,
):
    await _require_viewable_game(db_session, principal, game_id)

    deck_repository = DeckRepository(db_session, principal=principal)
    decks = await deck_repository.get_all_for_game(game_id)

    return schemas.GetDecksResponse(decks=[_deck_to_data(deck) for deck in decks])


@games.get("/{game_id}/decks/{deck_id}", response_model=schemas.GetDeckResponse)
async def get_deck(
    game_id: int,
    deck_id: int,
    db_session: DBSessionDependency,
    principal: Principal,
):
    await _require_viewable_game(db_session, principal, game_id)

    deck_repository = DeckRepository(db_session, principal=principal)
    deck = await get_deck_or_404(deck_repository, game_id, deck_id)

    return schemas.GetDeckResponse(deck=_deck_to_data(deck))


@games.post("/{game_id}/decks", response_model=schemas.CreateDecksResponse)
async def create_deck(
    game_id: int,
    request_body: schemas.CreateDecksInput,
    db_session: DBSessionDependency,
    principal: Principal,
):
    game_repository = GameRepository(db_session, principal=principal)
    await require_game_exists(game_repository, game_id)

    player_repository = PlayerRepository(db_session, principal=principal)
    await require_gm(
        player_repository,
        game_id,
        principal.id,
        "Only game masters can create decks",
    )
    players = await player_repository.get_players_for_game(game_id, only_accepted=True)
    player_ids = [player.user_id for player in players]
    for user_id in request_body.permissions:
        if user_id not in player_ids:
            raise NotFoundException("User not in game")

    deck_repository = DeckRepository(db_session, principal=principal)
    deck = await deck_repository.create(game_id=game_id, **request_body.model_dump())

    return schemas.CreateDecksResponse(id=deck.id)


@games.patch("/{game_id}/decks/{deck_id}", response_model=schemas.CreateDecksResponse)
async def update_deck(
    game_id: int,
    deck_id: int,
    request_body: schemas.CreateDecksInput,
    db_session: DBSessionDependency,
    principal: Principal,
):
    game_repository = GameRepository(db_session, principal=principal)
    await require_game_exists(game_repository, game_id)

    player_repository = PlayerRepository(db_session, principal=principal)
    await require_gm(
        player_repository,
        game_id,
        principal.id,
        "Only game masters can edit decks",
    )
    players = await player_repository.get_players_for_game(game_id, only_accepted=True)
    player_ids = [player.user_id for player in players]
    for user_id in request_body.permissions:
        if user_id not in player_ids:
            raise NotFoundException("User not in game")

    deck_repository = DeckRepository(db_session, principal=principal)
    deck = await get_deck_or_404(deck_repository, game_id, deck_id)

    deck = await deck_repository.update(deck, **request_body.model_dump())

    return schemas.CreateDecksResponse(id=deck.id)


@games.patch(
    "/{game_id}/decks/{deck_id}/shuffle", status_code=status.HTTP_204_NO_CONTENT
)
async def shuffle_deck(
    game_id: int, deck_id: int, db_session: DBSessionDependency, principal: Principal
):
    game_repository = GameRepository(db_session, principal=principal)
    await require_game_exists(game_repository, game_id)

    player_repository = PlayerRepository(db_session, principal=principal)
    await require_gm(
        player_repository,
        game_id,
        principal.id,
        "Only game masters can shuffle decks",
    )

    deck_repository = DeckRepository(db_session, principal=principal)
    await get_deck_or_404(deck_repository, game_id, deck_id)

    await deck_repository.shuffle(deck_id)


@games.delete("/{game_id}/decks/{deck_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_deck(
    game_id: int,
    deck_id: int,
    db_session: DBSessionDependency,
    principal: Principal,
):
    game_repository = GameRepository(db_session, principal=principal)
    await require_game_exists(game_repository, game_id)

    player_repository = PlayerRepository(db_session, principal=principal)
    await require_gm(
        player_repository,
        game_id,
        principal.id,
        "Only game masters can delete decks",
    )

    deck_repository = DeckRepository(db_session, principal=principal)
    await get_deck_or_404(deck_repository, game_id, deck_id)

    await deck_repository.delete(deck_id)


async def _require_member_game(
    db_session: DBSessionDependency,
    principal: Principal,
    game_id: int,
    message: str,
    *,
    write: bool = False,
) -> tuple[Player, Game]:
    """404 for a missing game, 403 unless the principal is an accepted player of
    it and, for writes, unless the game is still active. Returns their ``Player``
    and the game."""
    game_repository = GameRepository(db_session, principal=principal)
    game = await get_game_or_404(game_repository, game_id)
    player = await PlayerRepository(db_session, principal=principal).get_player(
        game_id, principal.id
    )
    if player is None or player.state is not Player.States.ACCEPTED:
        raise ForbiddenException(message)
    if write:
        require_not_retired(game)
    return player, game


@games.get("/{game_id}/images", response_model=list[NPCImageData])
async def get_game_images(
    game_id: int, db_session: DBSessionDependency, principal: Principal
):
    await _require_member_game(
        db_session, principal, game_id, "Only players can see the image library"
    )
    npc_repository = QuickNPCRepository(db_session, principal=principal)
    return [
        build_image_data(image)
        for image in await npc_repository.get_images(NPCOwner.game(game_id))
    ]


@games.post("/{game_id}/images", response_model=NPCImageData)
async def upload_game_image(
    game_id: int,
    db_session: DBSessionDependency,
    principal: Principal,
    image: UploadFile = File(...),
):
    await _require_member_game(
        db_session,
        principal,
        game_id,
        "Only players can add images",
        write=True,
    )
    return await store_npc_image(
        QuickNPCRepository(db_session, principal=principal),
        NPCOwner.game(game_id),
        await read_avatar_upload(image),
    )


@games.post("/{game_id}/images/link", response_model=NPCImageData)
async def link_game_image(
    game_id: int,
    data: LinkImageInput,
    db_session: DBSessionDependency,
    principal: Principal,
):
    """Download the image at a URL once and keep our own copy of it."""
    await _require_member_game(
        db_session,
        principal,
        game_id,
        "Only players can add images",
        write=True,
    )
    contents = await fetch_remote_image(data.url)
    return await store_npc_image(
        QuickNPCRepository(db_session, principal=principal),
        NPCOwner.game(game_id),
        contents,
    )


@games.get("/{game_id}/npcs", response_model=list[NPCData])
async def get_game_npcs(
    game_id: int, db_session: DBSessionDependency, principal: Principal
):
    player, game = await _require_member_game(
        db_session, principal, game_id, "Only players can see NPCs"
    )
    npc_repository = QuickNPCRepository(db_session, principal=principal)
    npcs = await npc_repository.get_npcs(
        NPCOwner.game(game_id), access_scope(game, principal)
    )
    return await build_game_npcs(npc_repository, game, principal, player.is_gm, npcs)


@games.get("/{game_id}/npc-tags", response_model=list[str])
async def get_game_npc_tags(
    game_id: int, db_session: DBSessionDependency, principal: Principal
):
    """Tags on the NPCs the principal can use."""
    _, game = await _require_member_game(
        db_session, principal, game_id, "Only players can see NPCs"
    )
    return await QuickNPCRepository(db_session, principal=principal).get_tag_names(
        game_id, access_scope(game, principal)
    )


@games.post("/{game_id}/npcs", response_model=NPCData)
async def create_game_npc(
    game_id: int,
    data: PostedNPCInput,
    db_session: DBSessionDependency,
    principal: Principal,
):
    """Add a name + image pair to the game's NPCs; an existing one is returned."""
    player, game = await _require_member_game(
        db_session,
        principal,
        game_id,
        "Only players can add NPCs",
        write=True,
    )
    owner = NPCOwner.game(game_id)
    npc_repository = QuickNPCRepository(db_session, principal=principal)
    image = (
        await require_npc_image(npc_repository, owner, data.image_id)
        if data.image_id is not None
        else None
    )
    npc = await create_npc_in_game(
        db_session, npc_repository, game, principal, data, image
    )
    (built,) = await build_game_npcs(
        npc_repository, game, principal, player.is_gm, [npc]
    )
    return built


@games.patch("/{game_id}/npcs", response_model=list[NPCData])
async def bulk_update_game_npcs(
    game_id: int,
    data: BulkNPCUpdateInput,
    db_session: DBSessionDependency,
    principal: Principal,
):
    """Tag, and grant or revoke access to, several NPCs at once."""
    player, game = await _require_member_game(
        db_session,
        principal,
        game_id,
        "Only players can edit NPCs",
        write=True,
    )
    npc_repository = QuickNPCRepository(db_session, principal=principal)
    npcs = await bulk_update_npcs(
        db_session, npc_repository, game, principal, player.is_gm, data
    )
    return await build_game_npcs(npc_repository, game, principal, player.is_gm, npcs)


@games.delete("/{game_id}/npcs", status_code=status.HTTP_204_NO_CONTENT)
async def bulk_delete_game_npcs(
    game_id: int,
    data: BulkNPCDeleteInput,
    db_session: DBSessionDependency,
    principal: Principal,
):
    """Retire several NPCs at once. Posts that used them keep showing them."""
    player, game = await _require_member_game(
        db_session,
        principal,
        game_id,
        "Only players can delete NPCs",
        write=True,
    )
    await bulk_delete_npcs(
        QuickNPCRepository(db_session, principal=principal),
        game,
        principal,
        player.is_gm,
        data.npc_ids,
    )


@games.patch("/{game_id}/npcs/{npc_id}", response_model=NPCData)
async def update_game_npc(
    game_id: int,
    npc_id: int,
    data: UpdateNPCInput,
    db_session: DBSessionDependency,
    principal: Principal,
):
    """Rename an NPC and/or change its image. Every post that used it changes too."""
    player, game = await _require_member_game(
        db_session,
        principal,
        game_id,
        "Only players can edit NPCs",
        write=True,
    )
    npc_repository = QuickNPCRepository(db_session, principal=principal)
    npc = await get_npc_or_404(
        npc_repository,
        NPCOwner.game(game_id),
        npc_id,
        access_scope(game, principal),
    )
    if not can_edit_npc(npc, principal, player.is_gm):
        raise ForbiddenException("Only game masters or its creator can edit this NPC")

    npc = await update_game_npc_fields(
        db_session, npc_repository, game, principal, npc, data
    )
    (built,) = await build_game_npcs(
        npc_repository, game, principal, player.is_gm, [npc]
    )
    return built


@games.delete("/{game_id}/npcs/{npc_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_game_npc(
    game_id: int,
    npc_id: int,
    db_session: DBSessionDependency,
    principal: Principal,
):
    """Retire an NPC. Posts that used it keep showing it."""
    player, game = await _require_member_game(
        db_session,
        principal,
        game_id,
        "Only players can delete NPCs",
        write=True,
    )
    npc_repository = QuickNPCRepository(db_session, principal=principal)
    npc = await get_npc_or_404(
        npc_repository,
        NPCOwner.game(game_id),
        npc_id,
        access_scope(game, principal),
    )
    if not can_edit_npc(npc, principal, player.is_gm):
        raise ForbiddenException("Only game masters or its creator can delete this NPC")
    await npc_repository.delete(npc)


@games.patch("/{game_id}/retire", status_code=status.HTTP_204_NO_CONTENT)
async def toggle_retire_game(
    game_id: int, db_session: DBSessionDependency, principal: Principal
):
    game_repository = GameRepository(db_session, principal=principal)
    game = await get_game_or_404(game_repository, game_id)

    if principal.id != game.gm_id:
        raise ForbiddenException("Only the primary GM can retire a game")

    await game_repository.toggle_retire(game)
