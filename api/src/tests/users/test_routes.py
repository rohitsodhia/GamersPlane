from datetime import date, datetime, timedelta, timezone

import pytest

from app.configs import configs
from app.models import (
    CharacterSheet,
    Game,
    Player,
    Role,
    RolePermission,
    System,
    Thread,
    UserMeta,
    UserModAction,
    UserRole,
)
from app.repositories import PlayerRepository, UserModActionRepository
from app.repositories.user_repository import UserRepository
from tests.factories import (
    ActivatedUserFactory,
    PostFactory,
    RoleFactory,
    SystemFactory,
    ThreadFactory,
    UserFactory,
)
from tests.game_forum import make_character, make_game_forum

Verbs = RolePermission.ValidPermissions

NOW = datetime.now(timezone.utc)
EIGHT_DAYS = timedelta(days=8)


async def give_permission(db_session, user, verb):
    """Attach a role holding one global grant so the auth middleware sees it."""
    role = RoleFactory.build(owner=user)
    db_session.add(role)
    role.grant(verb)
    user.roles.append(role)
    await db_session.flush()
    return role


class TestSearchUser:
    async def test_search_user_found(self, authed_client, create):
        client, _user = authed_client
        other = await create(ActivatedUserFactory, username="findme")

        response = await client.get("/users/search", params={"username": "findme"})

        assert response.status_code == 200
        body = response.json()
        assert body["user"]["id"] == other.id
        assert body["user"]["username"] == other.username

    async def test_search_user_not_found(self, authed_client):
        client, _user = authed_client

        response = await client.get("/users/search", params={"username": "nobody"})

        assert response.status_code == 404
        assert response.json()["errors"][0]["code"] == "user_not_found"

    async def test_search_user_by_id_found(self, authed_client, create):
        client, _user = authed_client
        other = await create(ActivatedUserFactory, username="findme")

        response = await client.get("/users/search", params={"id": other.id})

        assert response.status_code == 200
        body = response.json()
        assert body["user"]["id"] == other.id
        assert body["user"]["username"] == other.username

    async def test_search_user_by_id_not_found(self, authed_client):
        client, _user = authed_client

        response = await client.get("/users/search", params={"id": 999999})

        assert response.status_code == 404
        assert response.json()["errors"][0]["code"] == "user_not_found"

    async def test_search_user_missing_query(self, authed_client):
        client, _user = authed_client

        response = await client.get("/users/search")

        assert response.status_code == 400
        assert response.json()["errors"][0]["code"] == "missing_query"


class TestAutocompleteUsers:
    async def test_returns_prefix_matches_case_insensitively_sorted(
        self, authed_client, create
    ):
        client, _user = authed_client
        await create(ActivatedUserFactory, username="Zeta")
        await create(ActivatedUserFactory, username="zebra")
        await create(ActivatedUserFactory, username="zoo")

        response = await client.get("/users/autocomplete", params={"username": "ZE"})

        assert response.status_code == 200
        assert [u["username"] for u in response.json()["users"]] == [
            "zebra",
            "Zeta",
        ]

    async def test_excludes_the_searcher(self, authed_client, create):
        client, user = authed_client
        await create(ActivatedUserFactory, username=f"{user.username}-other")

        response = await client.get(
            "/users/autocomplete", params={"username": user.username}
        )

        assert [u["username"] for u in response.json()["users"]] == [
            f"{user.username}-other"
        ]

    async def test_excludes_unactivated_users(self, authed_client, create):
        client, _user = authed_client
        await create(UserFactory, username="pending")

        response = await client.get(
            "/users/autocomplete", params={"username": "pending"}
        )

        assert response.json()["users"] == []

    async def test_respects_limit(self, authed_client, create):
        client, _user = authed_client
        for suffix in range(3):
            await create(ActivatedUserFactory, username=f"limited{suffix}")

        response = await client.get(
            "/users/autocomplete", params={"username": "limited", "limit": 2}
        )

        assert len(response.json()["users"]) == 2


class TestGetModerators:
    async def test_public_and_lists_moderators_alphabetically(
        self, client, db_session, create, monkeypatch
    ):
        # No auth on the client: the endpoint is public.
        mod_role = RoleFactory.build()
        db_session.add(mod_role)
        await db_session.flush()
        monkeypatch.setattr(Role, "MODERATOR_ID", mod_role.id)
        zed = await create(ActivatedUserFactory, username="zed")
        amy = await create(ActivatedUserFactory, username="Amy")
        db_session.add_all(
            [
                UserRole(user_id=zed.id, role_id=mod_role.id),
                UserRole(user_id=amy.id, role_id=mod_role.id),
            ]
        )
        await db_session.flush()

        response = await client.get("/users/moderators")

        assert response.status_code == 200
        assert response.json() == {
            "moderators": [
                {"id": amy.id, "username": "Amy"},
                {"id": zed.id, "username": "zed"},
            ]
        }


class TestGetUser:
    async def test_get_user_found(self, client, create):
        user = await create(ActivatedUserFactory)

        response = await client.get(f"/users/{user.id}")

        assert response.status_code == 200
        body = response.json()
        assert body["user"]["id"] == user.id
        assert body["user"]["username"] == user.username

    async def test_get_user_not_found(self, client):
        response = await client.get("/users/999999")

        assert response.status_code == 404
        assert response.json()["errors"][0]["code"] == "user_not_found"

    async def test_get_user_defaults_when_no_meta_or_posts(self, client, create):
        user = await create(ActivatedUserFactory)

        response = await client.get(f"/users/{user.id}")

        assert response.status_code == 200
        body = response.json()["user"]
        assert body["avatar"] == user.avatar_url
        assert body["pronouns"] is None
        assert body["location"] is None
        assert body["showAge"] is False
        assert body["age"] is None
        assert body["postCount"] == 0
        assert body["communityPostCount"] == 0
        assert body["gamePostCount"] == 0
        assert body["activeGames"] == []
        assert body["characters"] == {"count": 0, "systems": []}
        assert body["gmStats"] == {"count": 0, "systems": []}

    async def test_get_user_includes_meta_fields(self, client, create, db_session):
        user = await create(ActivatedUserFactory)
        user_repository = UserRepository(db_session)
        await user_repository.update_user_meta(
            user,
            {
                UserMeta.MetaKeys.PRONOUNS: "they/them",
                UserMeta.MetaKeys.LOCATION: "Toronto",
                UserMeta.MetaKeys.BIRTHDAY: date(1990, 1, 1),
                UserMeta.MetaKeys.SHOW_AGE: True,
            },
        )

        response = await client.get(f"/users/{user.id}")

        body = response.json()["user"]
        assert body["pronouns"] == "they/them"
        assert body["location"] == "Toronto"
        assert body["showAge"] is True
        assert body["age"] is not None

    async def test_get_user_exposes_lfg_and_game_interests(
        self, client, create, db_session
    ):
        user = await create(ActivatedUserFactory)
        await UserRepository(db_session).update_user_meta(
            user,
            {
                UserMeta.MetaKeys.LOOKING_FOR_A_GAME: True,
                UserMeta.MetaKeys.GAME_INTERESTS: "Old school dungeon crawls",
            },
        )

        response = await client.get(f"/users/{user.id}")

        body = response.json()["user"]
        assert body["lookingForAGame"] is True
        assert body["gameInterests"] == "Old school dungeon crawls"

    async def test_get_user_lfg_defaults_off_without_meta(self, client, create):
        user = await create(ActivatedUserFactory)

        response = await client.get(f"/users/{user.id}")

        body = response.json()["user"]
        assert body["lookingForAGame"] is False
        assert body["gameInterests"] is None

    async def test_get_user_age_hidden_when_show_age_false(
        self, client, create, db_session
    ):
        user = await create(ActivatedUserFactory)
        user_repository = UserRepository(db_session)
        await user_repository.update_user_meta(
            user,
            {
                UserMeta.MetaKeys.BIRTHDAY: date(1990, 1, 1),
                UserMeta.MetaKeys.SHOW_AGE: False,
            },
        )

        response = await client.get(f"/users/{user.id}")

        body = response.json()["user"]
        assert body["showAge"] is False
        assert body["age"] is None

    async def test_get_user_reflects_post_counts(self, client, create):
        user = await create(ActivatedUserFactory)
        thread = await create(ThreadFactory)
        await create(PostFactory, thread=thread, author=user)

        response = await client.get(f"/users/{user.id}")

        body = response.json()["user"]
        assert body["postCount"] == 1
        assert body["communityPostCount"] == 1
        assert body["gamePostCount"] == 0

    async def test_get_user_counts_characters_by_system(
        self, client, create, db_session
    ):
        user = await create(ActivatedUserFactory)
        other = await create(ActivatedUserFactory)
        await create(SystemFactory, id="aaa", name="Alpha", sort_name="Alpha")
        await make_character(db_session, user)
        await make_character(db_session, user)
        moved = await make_character(db_session, user)
        await make_character(db_session, other)
        sheet = await db_session.get(CharacterSheet, moved.character_sheet_id)
        sheet.system_id = "aaa"
        await db_session.flush()
        dnd5e = await db_session.get(System, "dnd5e")

        response = await client.get(f"/users/{user.id}")

        characters = response.json()["user"]["characters"]
        assert characters["count"] == 3
        assert [(s["system"]["name"], s["count"]) for s in characters["systems"]] == [
            ("Alpha", 1),
            (dnd5e.name, 2),
        ]

    async def test_get_user_gm_stats_count_every_game_by_system(
        self, client, create, db_session
    ):
        first = await make_game_forum(create, db_session)
        gm = first.gm
        other_system = await create(SystemFactory, name="Zeta", sort_name="Zeta")
        closed = await first.make_game("Closed")
        second = await first.make_game("Second")
        await first.make_game("Someone else's")
        closed.game.gm_id = second.game.gm_id = gm.id
        closed.game.status = Game.Statuses.CLOSED
        second.game.system_id = other_system.id
        await db_session.flush()

        response = await client.get(f"/users/{gm.id}")

        gm_stats = response.json()["user"]["gmStats"]
        assert gm_stats["count"] == 3
        assert {s["system"]["id"]: s["count"] for s in gm_stats["systems"]} == {
            "dnd5e": 2,
            other_system.id: 1,
        }
        assert gm_stats["systems"][-1]["system"]["name"] == "Zeta"

    async def test_get_user_active_games_need_a_recent_post(
        self, client, create, db_session
    ):
        setup = await make_game_forum(create, db_session)
        stale = await setup.make_game("Stale")
        await create(ThreadFactory, forum=setup.forum, last_post_at=NOW)
        await create(ThreadFactory, forum=stale.forum, last_post_at=NOW - EIGHT_DAYS)
        await PlayerRepository(db_session, principal=setup.gm).attach_player_to_game(
            stale.game.id, setup.gm.id, state=Player.States.ACCEPTED
        )

        response = await client.get(f"/users/{setup.gm.id}")

        games = response.json()["user"]["activeGames"]
        assert [game["id"] for game in games] == [setup.game.id]

    async def test_get_user_active_games_flags_gm_and_public_forum(
        self, client, create, db_session
    ):
        setup = await make_game_forum(create, db_session)
        private = await setup.make_game("Private")
        private.game.public = False
        player = await create(ActivatedUserFactory)
        for game in (setup, private):
            await create(ThreadFactory, forum=game.forum, last_post_at=NOW)
            await PlayerRepository(db_session, principal=player).attach_player_to_game(
                game.game.id, player.id, state=Player.States.ACCEPTED
            )

        as_player = (await client.get(f"/users/{player.id}")).json()["user"]
        as_gm = (await client.get(f"/users/{setup.gm.id}")).json()["user"]

        by_id = {game["id"]: game for game in as_player["activeGames"]}
        assert by_id[setup.game.id]["isGM"] is False
        assert by_id[setup.game.id]["forumId"] == setup.forum.id
        assert by_id[private.game.id]["forumId"] is None
        assert (
            by_id[setup.game.id]["system"]
            == (await db_session.get(System, "dnd5e")).name
        )
        assert as_gm["activeGames"][0]["isGM"] is True

    async def test_get_user_active_games_ignore_pending_members(
        self, client, create, db_session
    ):
        setup = await make_game_forum(create, db_session)
        applicant = await create(ActivatedUserFactory)
        await create(ThreadFactory, forum=setup.forum, last_post_at=NOW)
        await PlayerRepository(db_session, principal=applicant).attach_player_to_game(
            setup.game.id, applicant.id
        )

        response = await client.get(f"/users/{applicant.id}")

        assert response.json()["user"]["activeGames"] == []

    async def test_get_user_active_games_ignore_public_posting_threads(
        self, client, create, db_session
    ):
        setup = await make_game_forum(create, db_session)
        await create(
            ThreadFactory,
            forum=setup.forum,
            last_post_at=NOW,
            options=Thread.Options(allow_public_posting=True),
        )

        response = await client.get(f"/users/{setup.gm.id}")

        assert response.json()["user"]["activeGames"] == []


class TestGetUsers:
    async def test_requires_manage_users_permission(self, authed_client):
        client, _user = authed_client

        response = await client.get("/users")

        assert response.status_code == 403

    async def test_returns_lightweight_rows_for_manage_users_holder(
        self, authed_client, db_session, create
    ):
        client, user = authed_client
        await give_permission(db_session, user, Verbs.MANAGE_USERS)
        listed = await create(ActivatedUserFactory, username="listperson")
        listed.last_activity = datetime.now(timezone.utc)
        await db_session.flush()

        response = await client.get("/users", params={"prefix": "listperson"})

        assert response.status_code == 200
        body = response.json()
        assert body["count"] == 1
        assert body["page"] == 1
        row = body["users"][0]
        assert row["username"] == "listperson"
        assert {
            "id",
            "username",
            "avatar",
            "joinDate",
            "lastActivity",
            "activated",
        } <= set(row)
        assert row["activated"] is True
        # "full"-only fields stay out of the lightweight row
        for field in ("pronouns", "location", "age", "postCount", "activeGames"):
            assert field not in row

    async def test_prefix_filters_case_insensitively(
        self, authed_client, db_session, create
    ):
        client, user = authed_client
        await give_permission(db_session, user, Verbs.MANAGE_USERS)
        await create(ActivatedUserFactory, username="Zeta")
        await create(ActivatedUserFactory, username="zebra")
        await create(ActivatedUserFactory, username="zoo")

        response = await client.get("/users", params={"prefix": "ZE"})

        assert {u["username"] for u in response.json()["users"]} == {"Zeta", "zebra"}

    async def test_sorted_by_creation_date(self, authed_client, db_session, create):
        client, user = authed_client
        await give_permission(db_session, user, Verbs.MANAGE_USERS)
        # Created (and so id-ordered) alpha, bravo, charlie; join_date is set in
        # the reverse order so a plain id sort would not produce this result.
        now = datetime.now(timezone.utc)
        first = await create(ActivatedUserFactory, username="sortalpha")
        second = await create(ActivatedUserFactory, username="sortbravo")
        third = await create(ActivatedUserFactory, username="sortcharlie")
        first.join_date = now
        second.join_date = now - timedelta(days=1)
        third.join_date = now - timedelta(days=2)
        await db_session.flush()

        response = await client.get("/users", params={"prefix": "sort"})

        assert [u["username"] for u in response.json()["users"]] == [
            "sortcharlie",
            "sortbravo",
            "sortalpha",
        ]

    async def test_includes_unactivated_users_with_activation_flag(
        self, authed_client, db_session, create
    ):
        client, user = authed_client
        await give_permission(db_session, user, Verbs.MANAGE_USERS)
        await create(ActivatedUserFactory, username="pendingactive")
        await create(UserFactory, username="pendingfella")

        response = await client.get("/users", params={"prefix": "pending"})

        body = response.json()
        assert body["count"] == 2
        activated_by_name = {u["username"]: u["activated"] for u in body["users"]}
        assert activated_by_name == {"pendingactive": True, "pendingfella": False}

    async def test_paginates_with_predefined_page_size(
        self, authed_client, db_session, create, monkeypatch
    ):
        monkeypatch.setattr(configs, "PAGINATE_PER_PAGE", 2)
        client, user = authed_client
        await give_permission(db_session, user, Verbs.MANAGE_USERS)
        for suffix in range(3):
            await create(ActivatedUserFactory, username=f"pageuser{suffix}")

        page_one = await client.get("/users", params={"prefix": "pageuser"})
        page_two = await client.get("/users", params={"prefix": "pageuser", "page": 2})

        assert page_one.json()["count"] == 3
        assert [u["username"] for u in page_one.json()["users"]] == [
            "pageuser0",
            "pageuser1",
        ]
        assert page_two.json()["page"] == 2
        assert [u["username"] for u in page_two.json()["users"]] == ["pageuser2"]

    async def test_banned_filter(self, authed_client, db_session, create):
        client, user = authed_client
        await give_permission(db_session, user, Verbs.MANAGE_USERS)
        active = await create(ActivatedUserFactory, username="banfilteractive")
        banned = await create(ActivatedUserFactory, username="banfilterbanned")
        banned.banned = datetime.now(timezone.utc)
        await db_session.flush()

        both = await client.get("/users", params={"prefix": "banfilter"})
        only_banned = await client.get(
            "/users", params={"prefix": "banfilter", "banned": "true"}
        )
        only_active = await client.get(
            "/users", params={"prefix": "banfilter", "banned": "false"}
        )

        assert {u["username"] for u in both.json()["users"]} == {
            active.username,
            banned.username,
        }
        assert [u["id"] for u in only_banned.json()["users"]] == [banned.id]
        assert [u["id"] for u in only_active.json()["users"]] == [active.id]
        # the row carries the ban timestamp for banned users and omits it otherwise
        assert only_banned.json()["users"][0]["banned"] is not None
        assert "banned" not in only_active.json()["users"][0]

    async def test_full_includes_meta_for_admin(
        self, authed_client, db_session, create
    ):
        client, user = authed_client
        await give_permission(db_session, user, Verbs.ADMIN)
        target = await create(ActivatedUserFactory, username="fulladmin")
        await UserRepository(db_session).update_user_meta(
            target,
            {
                UserMeta.MetaKeys.PRONOUNS: "they/them",
                UserMeta.MetaKeys.LOCATION: "Toronto",
                UserMeta.MetaKeys.BIRTHDAY: date(1990, 1, 1),
                UserMeta.MetaKeys.SHOW_AGE: True,
            },
        )

        response = await client.get(
            "/users", params={"prefix": "fulladmin", "full": "true"}
        )

        row = response.json()["users"][0]
        assert row["pronouns"] == "they/them"
        assert row["location"] == "Toronto"
        assert row["showAge"] is True
        assert row["age"] is not None

    async def test_full_downgraded_without_admin(
        self, authed_client, db_session, create
    ):
        client, user = authed_client
        await give_permission(db_session, user, Verbs.MANAGE_USERS)
        target = await create(ActivatedUserFactory, username="fullnoadmin")
        await UserRepository(db_session).update_user_meta(
            target, {UserMeta.MetaKeys.PRONOUNS: "they/them"}
        )

        response = await client.get(
            "/users", params={"prefix": "fullnoadmin", "full": "true"}
        )

        assert response.status_code == 200
        row = response.json()["users"][0]
        assert "pronouns" not in row


class TestBanUser:
    async def test_requires_manage_users_permission(self, authed_client, create):
        client, _user = authed_client
        target = await create(ActivatedUserFactory)

        response = await client.patch(f"/users/{target.id}/ban")

        assert response.status_code == 403

    async def test_not_found(self, authed_client, db_session):
        client, user = authed_client
        await give_permission(db_session, user, Verbs.MANAGE_USERS)

        response = await client.patch("/users/999999/ban")

        assert response.status_code == 404
        assert response.json()["errors"][0]["code"] == "user_not_found"

    async def test_cannot_ban_user_one(self, authed_client, db_session):
        client, user = authed_client
        await give_permission(db_session, user, Verbs.MANAGE_USERS)

        response = await client.patch("/users/1/ban")

        assert response.status_code == 403
        assert response.json()["errors"][0]["code"] == "user_not_bannable"
        assert await UserModActionRepository(db_session).get_for_user(1) == []

    async def test_bans_unbanned_user(self, authed_client, db_session, create):
        client, user = authed_client
        await give_permission(db_session, user, Verbs.MANAGE_USERS)
        target = await create(ActivatedUserFactory)

        response = await client.patch(f"/users/{target.id}/ban")

        assert response.status_code == 200
        assert response.json()["banned"] is not None
        await db_session.refresh(target)
        assert target.banned is not None

    async def test_unbans_banned_user(self, authed_client, db_session, create):
        client, user = authed_client
        await give_permission(db_session, user, Verbs.MANAGE_USERS)
        target = await create(ActivatedUserFactory)
        target.banned = datetime.now(timezone.utc)
        await db_session.flush()

        response = await client.patch(f"/users/{target.id}/ban")

        assert response.status_code == 200
        assert response.json()["banned"] is None
        await db_session.refresh(target)
        assert target.banned is None

    async def test_ban_records_banner_and_logs_reason(
        self, authed_client, db_session, create
    ):
        client, user = authed_client
        await give_permission(db_session, user, Verbs.MANAGE_USERS)
        target = await create(ActivatedUserFactory)

        response = await client.patch(
            f"/users/{target.id}/ban", json={"reason": "  Spamming  "}
        )

        assert response.status_code == 200
        assert response.json()["bannedBy"] == {"id": user.id, "username": user.username}
        await db_session.refresh(target)
        assert target.banned_by_id == user.id
        actions = await UserModActionRepository(db_session).get_for_user(target.id)
        assert [(a.action_type, a.body, a.actor_id) for a in actions] == [
            (UserModAction.Types.BAN, "Spamming", user.id)
        ]

    @pytest.mark.parametrize("payload", [None, {"reason": "   "}])
    async def test_ban_without_reason_logs_entry_without_body(
        self, authed_client, db_session, create, payload
    ):
        client, user = authed_client
        await give_permission(db_session, user, Verbs.MANAGE_USERS)
        target = await create(ActivatedUserFactory)

        await client.patch(f"/users/{target.id}/ban", json=payload)

        actions = await UserModActionRepository(db_session).get_for_user(target.id)
        assert actions[0].action_type is UserModAction.Types.BAN
        assert actions[0].body is None

    async def test_unban_clears_banner_and_logs_unban(
        self, authed_client, db_session, create
    ):
        client, user = authed_client
        await give_permission(db_session, user, Verbs.MANAGE_USERS)
        target = await create(ActivatedUserFactory)
        target.banned = datetime.now(timezone.utc)
        target.banned_by_id = user.id
        await db_session.flush()

        response = await client.patch(
            f"/users/{target.id}/ban", json={"reason": "Appeal accepted"}
        )

        assert response.json() == {"banned": None, "bannedBy": None}
        await db_session.refresh(target)
        assert target.banned_by_id is None
        actions = await UserModActionRepository(db_session).get_for_user(target.id)
        assert [(a.action_type, a.body) for a in actions] == [
            (UserModAction.Types.UNBAN, "Appeal accepted")
        ]


class TestGetModeration:
    async def test_requires_manage_users_permission(self, authed_client, create):
        client, _user = authed_client
        target = await create(ActivatedUserFactory)

        response = await client.get(f"/users/{target.id}/moderation")

        assert response.status_code == 403

    async def test_not_found(self, authed_client, db_session):
        client, user = authed_client
        await give_permission(db_session, user, Verbs.MANAGE_USERS)

        response = await client.get("/users/999999/moderation")

        assert response.status_code == 404
        assert response.json()["errors"][0]["code"] == "user_not_found"

    async def test_user_1_is_not_moderatable(self, authed_client, db_session):
        client, user = authed_client
        await give_permission(db_session, user, Verbs.MANAGE_USERS)

        response = await client.get("/users/1/moderation")

        assert response.status_code == 403
        assert response.json()["errors"][0]["code"] == "user_not_moderatable"

    async def test_returns_user_and_actions_newest_first(
        self, authed_client, db_session, create
    ):
        client, user = authed_client
        await give_permission(db_session, user, Verbs.MANAGE_USERS)
        target = await create(ActivatedUserFactory)
        repository = UserModActionRepository(db_session)
        await repository.create(target.id, user.id, UserModAction.Types.NOTE, "first")
        await repository.create(
            target.id, user.id, UserModAction.Types.WARNING, "second"
        )

        response = await client.get(f"/users/{target.id}/moderation")

        assert response.status_code == 200
        body = response.json()
        assert body["user"] == {
            "id": target.id,
            "username": target.username,
            "banned": None,
            "bannedBy": None,
            "activated": True,
        }
        assert [(a["type"], a["body"]) for a in body["actions"]] == [
            ("warning", "second"),
            ("note", "first"),
        ]
        assert body["actions"][0]["actor"] == {
            "id": user.id,
            "username": user.username,
        }
        assert body["actions"][0]["createdAt"]

    async def test_banned_by_is_reported(self, authed_client, db_session, create):
        client, user = authed_client
        await give_permission(db_session, user, Verbs.MANAGE_USERS)
        target = await create(ActivatedUserFactory)
        await client.patch(f"/users/{target.id}/ban")

        response = await client.get(f"/users/{target.id}/moderation")

        user_data = response.json()["user"]
        assert user_data["banned"] is not None
        assert user_data["bannedBy"] == {"id": user.id, "username": user.username}

    async def test_legacy_ban_has_no_banner(self, authed_client, db_session, create):
        client, user = authed_client
        await give_permission(db_session, user, Verbs.MANAGE_USERS)
        target = await create(UserFactory)
        target.banned = datetime.now(timezone.utc)
        await db_session.flush()

        response = await client.get(f"/users/{target.id}/moderation")

        user_data = response.json()["user"]
        assert user_data["banned"] is not None
        assert user_data["bannedBy"] is None
        assert user_data["activated"] is False


class TestCreateModAction:
    async def test_requires_manage_users_permission(self, authed_client, create):
        client, _user = authed_client
        target = await create(ActivatedUserFactory)

        response = await client.post(
            f"/users/{target.id}/mod-actions", json={"type": "note", "body": "hi"}
        )

        assert response.status_code == 403

    async def test_not_found(self, authed_client, db_session):
        client, user = authed_client
        await give_permission(db_session, user, Verbs.MANAGE_USERS)

        response = await client.post(
            "/users/999999/mod-actions", json={"type": "note", "body": "hi"}
        )

        assert response.status_code == 404
        assert response.json()["errors"][0]["code"] == "user_not_found"

    async def test_user_1_is_not_moderatable(self, authed_client, db_session):
        client, user = authed_client
        await give_permission(db_session, user, Verbs.MANAGE_USERS)

        response = await client.post(
            "/users/1/mod-actions", json={"type": "note", "body": "hi"}
        )

        assert response.status_code == 403
        assert response.json()["errors"][0]["code"] == "user_not_moderatable"

    @pytest.mark.parametrize("action_type", ["note", "warning"])
    async def test_creates_entry(self, authed_client, db_session, create, action_type):
        client, user = authed_client
        await give_permission(db_session, user, Verbs.MANAGE_USERS)
        target = await create(ActivatedUserFactory)

        response = await client.post(
            f"/users/{target.id}/mod-actions",
            json={"type": action_type, "body": "  Line one\nline two  "},
        )

        assert response.status_code == 201
        body = response.json()
        assert body["type"] == action_type
        assert body["body"] == "Line one\nline two"
        assert body["actor"] == {"id": user.id, "username": user.username}
        actions = await UserModActionRepository(db_session).get_for_user(target.id)
        assert [a.id for a in actions] == [body["id"]]

    @pytest.mark.parametrize("body", ["", "   \n "])
    async def test_rejects_blank_body(self, authed_client, db_session, create, body):
        client, user = authed_client
        await give_permission(db_session, user, Verbs.MANAGE_USERS)
        target = await create(ActivatedUserFactory)

        response = await client.post(
            f"/users/{target.id}/mod-actions", json={"type": "note", "body": body}
        )

        assert response.status_code == 422
        assert await UserModActionRepository(db_session).get_for_user(target.id) == []

    async def test_rejects_automatic_types(self, authed_client, db_session, create):
        client, user = authed_client
        await give_permission(db_session, user, Verbs.MANAGE_USERS)
        target = await create(ActivatedUserFactory)

        response = await client.post(
            f"/users/{target.id}/mod-actions",
            json={"type": "ban", "body": "sneaky"},
        )

        assert response.status_code == 422
