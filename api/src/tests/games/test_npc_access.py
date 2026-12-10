import pytest
from sqlalchemy import select

from app.models import NPCTag, Player, QuickNPC, QuickNPCAccess
from app.repositories import GameRepository, PlayerRepository, QuickNPCRepository
from tests.factories import ActivatedUserFactory, PostFactory, ThreadFactory
from tests.game_forum import (
    PLAYER_VERBS,
    grant,
    make_game_forum,
    make_npc,
)
from tests.posts.test_content_npcs import doc, speaker


@pytest.fixture(autouse=True)
def _isolate(wrap_in_savepoint):
    """Roll each test back, including the ones that never use the HTTP client."""


@pytest.fixture
async def world(create, db_session):
    return await make_game_forum(create, db_session)


async def add_player(
    create, db_session, world, *, is_gm=False, state=Player.States.ACCEPTED
):
    user = await create(ActivatedUserFactory)
    await PlayerRepository(db_session, principal=user).attach_player_to_game(
        world.game.id, user.id, is_gm=is_gm, state=state
    )
    await grant(db_session, user, world.forum, *PLAYER_VERBS)
    return user


@pytest.fixture
async def player(create, db_session, world):
    return await add_player(create, db_session, world)


@pytest.fixture
async def other(create, db_session, world):
    return await add_player(create, db_session, world)


@pytest.fixture
async def co_gm(create, db_session, world):
    return await add_player(create, db_session, world, is_gm=True)


@pytest.fixture
async def thread(create, world):
    return await create(ThreadFactory, forum=world.forum)


def npcs_url(world, suffix=""):
    return f"/games/{world.game.id}/npcs{suffix}"


async def access_of(db_session, npc):
    rows = await db_session.scalars(
        select(QuickNPCAccess.user_id).where(QuickNPCAccess.npc_id == npc.id)
    )
    return set(rows)


async def tag_names(db_session, world):
    rows = await db_session.scalars(
        select(NPCTag.name).where(NPCTag.game_id == world.game.id)
    )
    return set(rows)


async def names_listed_to(auth_as, user, world):
    response = await auth_as(user).get(npcs_url(world))
    assert response.status_code == 200
    return {n["name"] for n in response.json()}


class TestTags:
    async def test_create_with_tags_reuses_them_and_lists_them_sorted(
        self, auth_as, db_session, world
    ):
        client = auth_as(world.gm)

        first = await client.post(
            npcs_url(world), json={"name": "Guard", "tags": [" Town ", "Boss", "Boss"]}
        )
        second = await client.post(
            npcs_url(world), json={"name": "Thief", "tags": ["Town"]}
        )
        tags = await client.get(f"/games/{world.game.id}/npc-tags")

        assert first.json()["tags"] == ["Boss", "Town"]
        assert second.json()["tags"] == ["Town"]
        assert tags.json() == ["Boss", "Town"]
        assert len(await tag_names(db_session, world)) == 2

    async def test_tags_are_case_sensitive(self, auth_as, world):
        client = auth_as(world.gm)

        response = await client.post(
            npcs_url(world), json={"name": "Guard", "tags": ["Villain", "villain"]}
        )

        assert set(response.json()["tags"]) == {"Villain", "villain"}

    @pytest.mark.parametrize("route", ["create", "patch", "bulk"])
    async def test_untagged_is_reserved(self, auth_as, db_session, world, route):
        npc = await make_npc(db_session, world.game, world.gm, "Guard")
        client = auth_as(world.gm)

        if route == "create":
            response = await client.post(
                npcs_url(world), json={"name": "Thief", "tags": ["Untagged"]}
            )
        elif route == "patch":
            response = await client.patch(
                npcs_url(world, f"/{npc.id}"), json={"tags": ["Untagged"]}
            )
        else:
            response = await client.patch(
                npcs_url(world),
                json={"npc_ids": [npc.id], "add_tags": ["Untagged"]},
            )

        assert response.status_code == 400
        assert await tag_names(db_session, world) == set()

    async def test_tag_count_is_capped_on_create_and_on_bulk_add(
        self, auth_as, db_session, world
    ):
        npc = await make_npc(db_session, world.game, world.gm, "Guard")
        client = auth_as(world.gm)

        created = await client.post(
            npcs_url(world),
            json={"name": "Thief", "tags": [f"t{i}" for i in range(21)]},
        )
        bulk = await client.patch(
            npcs_url(world),
            json={"npc_ids": [npc.id], "add_tags": [f"t{i}" for i in range(21)]},
        )

        assert created.status_code == 400
        assert bulk.status_code == 400

    async def test_twenty_tags_are_allowed(self, auth_as, db_session, world):
        npc = await make_npc(db_session, world.game, world.gm, "Guard")

        response = await auth_as(world.gm).patch(
            npcs_url(world, f"/{npc.id}"),
            json={"tags": [f"t{i}" for i in range(20)]},
        )

        assert response.status_code == 200

    async def test_patch_replaces_the_set_and_absent_leaves_it(
        self, auth_as, db_session, world
    ):
        npc = await make_npc(db_session, world.game, world.gm, "Guard")
        client = auth_as(world.gm)
        await client.patch(npcs_url(world, f"/{npc.id}"), json={"tags": ["A", "B"]})

        renamed = await client.patch(
            npcs_url(world, f"/{npc.id}"), json={"name": "Captain"}
        )
        replaced = await client.patch(
            npcs_url(world, f"/{npc.id}"), json={"tags": ["B", "C"]}
        )

        assert renamed.json()["tags"] == ["A", "B"]
        assert replaced.json()["tags"] == ["B", "C"]
        assert await tag_names(db_session, world) == {"B", "C"}

    async def test_untagging_the_last_npc_drops_the_tag(
        self, auth_as, db_session, world
    ):
        npc = await make_npc(db_session, world.game, world.gm, "Guard")
        client = auth_as(world.gm)
        await client.patch(npcs_url(world, f"/{npc.id}"), json={"tags": ["A"]})

        await client.patch(npcs_url(world, f"/{npc.id}"), json={"tags": []})

        assert await tag_names(db_session, world) == set()

    async def test_deleting_an_npc_drops_tags_nothing_else_uses(
        self, auth_as, db_session, world
    ):
        keep = await make_npc(db_session, world.game, world.gm, "Keep")
        gone = await make_npc(db_session, world.game, world.gm, "Gone")
        client = auth_as(world.gm)
        await client.patch(npcs_url(world, f"/{keep.id}"), json={"tags": ["Shared"]})
        await client.patch(
            npcs_url(world, f"/{gone.id}"), json={"tags": ["Shared", "Solo"]}
        )

        await client.delete(npcs_url(world, f"/{gone.id}"))

        assert await tag_names(db_session, world) == {"Shared"}

    async def test_an_existing_pair_is_returned_without_merging_tags(
        self, auth_as, db_session, world
    ):
        await make_npc(db_session, world.game, world.gm, "Guard")
        client = auth_as(world.gm)

        response = await client.post(
            npcs_url(world), json={"name": "Guard", "tags": ["New"]}
        )

        assert response.json()["tags"] == []
        assert await tag_names(db_session, world) == set()

    async def test_the_tag_list_only_shows_tags_on_npcs_you_can_use(
        self, auth_as, db_session, world, player
    ):
        visible = await make_npc(db_session, world.game, player, "Mine")
        hidden = await make_npc(db_session, world.game, world.gm, "Secret")
        repository = QuickNPCRepository(db_session, principal=world.gm)
        await repository.set_tags(visible, ["Public"])
        await repository.set_tags(hidden, ["Hidden"])

        as_player = await auth_as(player).get(f"/games/{world.game.id}/npc-tags")
        as_gm = await auth_as(world.gm).get(f"/games/{world.game.id}/npc-tags")

        assert as_player.json() == ["Public"]
        assert as_gm.json() == ["Hidden", "Public"]


class TestAccessToNPCs:
    async def test_everyone_but_the_primary_gm_sees_only_their_granted_npcs(
        self, auth_as, db_session, world, player, co_gm, other
    ):
        await make_npc(db_session, world.game, world.gm, "GM only")
        await make_npc(db_session, world.game, world.gm, "Shared", access=[player])
        await make_npc(db_session, world.game, other, "Others")

        assert await names_listed_to(auth_as, world.gm, world) == {
            "GM only",
            "Shared",
            "Others",
        }
        assert await names_listed_to(auth_as, player, world) == {"Shared"}
        assert await names_listed_to(auth_as, other, world) == {"Others"}
        assert await names_listed_to(auth_as, co_gm, world) == set()

    async def test_only_the_primary_gm_is_shown_who_has_access(
        self, auth_as, db_session, world, player, other
    ):
        await make_npc(db_session, world.game, world.gm, "Guard", access=[player])

        as_gm = await auth_as(world.gm).get(npcs_url(world))
        as_player = await auth_as(player).get(npcs_url(world))

        assert as_gm.json()[0]["access_user_ids"] == [player.id]
        assert as_player.json()[0]["access_user_ids"] is None

    async def test_a_player_creating_an_npc_gets_access_and_others_do_not(
        self, auth_as, db_session, world, player, other
    ):
        created = await auth_as(player).post(npcs_url(world), json={"name": "Mine"})

        assert created.json()["access_user_ids"] is None
        assert await names_listed_to(auth_as, player, world) == {"Mine"}
        assert await names_listed_to(auth_as, other, world) == set()
        assert await access_of(
            db_session, await db_session.get(QuickNPC, created.json()["id"])
        ) == {player.id}

    async def test_the_primary_gm_can_pick_who_gets_a_new_npc(
        self, auth_as, db_session, world, player, other
    ):
        response = await auth_as(world.gm).post(
            npcs_url(world), json={"name": "Guard", "access_user_ids": [player.id]}
        )

        assert response.json()["access_user_ids"] == [player.id]
        assert await names_listed_to(auth_as, player, world) == {"Guard"}
        assert await names_listed_to(auth_as, other, world) == set()

    async def test_choosing_access_is_for_the_primary_gm_only(
        self, auth_as, db_session, world, player, co_gm
    ):
        npc = await make_npc(db_session, world.game, co_gm, "Mine")

        created = await auth_as(player).post(
            npcs_url(world), json={"name": "X", "access_user_ids": [player.id]}
        )
        patched = await auth_as(co_gm).patch(
            npcs_url(world, f"/{npc.id}"), json={"access_user_ids": [player.id]}
        )

        assert created.status_code == 403
        assert patched.status_code == 403
        assert await access_of(db_session, npc) == {co_gm.id}

    @pytest.mark.parametrize("who", ["outsider", "applicant"])
    async def test_access_can_only_go_to_accepted_players(
        self, auth_as, create, db_session, world, who
    ):
        if who == "outsider":
            user = await create(ActivatedUserFactory)
        else:
            user = await add_player(
                create, db_session, world, state=Player.States.APPLIED
            )
        npc = await make_npc(db_session, world.game, world.gm, "Guard")
        client = auth_as(world.gm)

        created = await client.post(
            npcs_url(world), json={"name": "New", "access_user_ids": [user.id]}
        )
        patched = await client.patch(
            npcs_url(world, f"/{npc.id}"), json={"access_user_ids": [user.id]}
        )

        assert created.status_code == 400
        assert patched.status_code == 400

    async def test_patch_sets_the_exact_access_list_and_null_leaves_it(
        self, auth_as, db_session, world, player, other
    ):
        npc = await make_npc(db_session, world.game, world.gm, "Guard", access=[player])
        client = auth_as(world.gm)

        untouched = await client.patch(
            npcs_url(world, f"/{npc.id}"), json={"name": "Captain"}
        )
        replaced = await client.patch(
            npcs_url(world, f"/{npc.id}"),
            json={"access_user_ids": [other.id, world.gm.id]},
        )

        cleared = await client.patch(
            npcs_url(world, f"/{npc.id}"), json={"access_user_ids": []}
        )

        assert untouched.json()["access_user_ids"] == [player.id]
        assert replaced.json()["access_user_ids"] == [other.id]
        assert cleared.json()["access_user_ids"] == []

    async def test_an_existing_pair_is_a_conflict_unless_you_can_use_it(
        self, auth_as, db_session, world, player, other
    ):
        existing = await make_npc(
            db_session, world.game, world.gm, "Guard", access=[player]
        )

        allowed = await auth_as(player).post(npcs_url(world), json={"name": "Guard"})
        refused = await auth_as(other).post(npcs_url(world), json={"name": "Guard"})

        assert allowed.json()["id"] == existing.id
        assert refused.status_code == 409
        assert await names_listed_to(auth_as, other, world) == set()

    @pytest.mark.parametrize("actor", ["co_gm", "player"])
    async def test_patch_and_delete_of_an_npc_you_cannot_use_are_404(
        self, auth_as, db_session, world, player, other, co_gm, actor
    ):
        npc = await make_npc(db_session, world.game, other, "Secret")
        client = auth_as({"co_gm": co_gm, "player": player}[actor])

        patched = await client.patch(npcs_url(world, f"/{npc.id}"), json={"name": "X"})
        deleted = await client.delete(npcs_url(world, f"/{npc.id}"))

        assert patched.status_code == 404
        assert deleted.status_code == 404


class TestAccessInPosts:
    async def test_a_speaker_needs_access_but_old_ones_stay_editable(
        self, auth_as, create, db_session, world, player, thread
    ):
        usable = await make_npc(
            db_session, world.game, world.gm, "Usable", access=[player]
        )
        locked = await make_npc(db_session, world.game, world.gm, "Locked")
        client = auth_as(player)

        allowed = await client.post(
            "/posts",
            json={
                "thread_id": thread.id,
                "title": "A",
                "body": doc(speaker(usable.id)),
            },
        )
        refused = await client.post(
            "/posts",
            json={
                "thread_id": thread.id,
                "title": "A",
                "body": doc(speaker(locked.id)),
            },
        )
        old = await create(
            PostFactory, thread=thread, author=player, body=doc(speaker(locked.id))
        )
        edited = await client.patch(
            f"/posts/{old.id}",
            json={"title": "B", "body": doc(speaker(locked.id, "Edited"))},
        )

        assert allowed.status_code == 200
        assert refused.status_code == 400
        assert edited.status_code == 200

    async def test_posting_as_an_npc_follows_the_create_rules(
        self, auth_as, db_session, world, player, other, thread
    ):
        await make_npc(db_session, world.game, world.gm, "Guard", access=[player])

        def post_as(name):
            return {
                "thread_id": thread.id,
                "title": "A",
                "body": doc(),
                "posted_npc": {"name": name},
            }

        reuse = await auth_as(player).post("/posts", json=post_as("Guard"))
        clash = await auth_as(other).post("/posts", json=post_as("Guard"))
        fresh = await auth_as(other).post("/posts", json=post_as("Brand new"))

        assert reuse.status_code == 200
        assert clash.status_code == 409
        assert fresh.status_code == 200
        assert await names_listed_to(auth_as, other, world) == {"Brand new"}

    async def test_posting_as_an_npc_applies_tags_only_to_a_new_pair(
        self, auth_as, db_session, world, thread
    ):
        await make_npc(db_session, world.game, world.gm, "Old")
        client = auth_as(world.gm)

        def post_as(name, tags):
            return {
                "thread_id": thread.id,
                "title": "A",
                "body": doc(),
                "posted_npc": {"name": name, "tags": tags},
            }

        fresh = await client.post("/posts", json=post_as("Fresh", ["Town"]))
        existing = await client.post("/posts", json=post_as("Old", ["Ignored"]))
        reserved = await client.post("/posts", json=post_as("Other", ["Untagged"]))

        assert fresh.status_code == 200
        assert existing.status_code == 200
        assert reserved.status_code == 400
        assert await tag_names(db_session, world) == {"Town"}

    async def test_the_post_as_list_only_offers_usable_npcs(
        self, auth_as, db_session, world, player
    ):
        await make_npc(db_session, world.game, world.gm, "Usable", access=[player])
        await make_npc(db_session, world.game, world.gm, "Locked")

        response = await auth_as(player).get(f"/forums/{world.forum.id}/characters")

        assert [n["name"] for n in response.json()["npcs"]] == ["Usable"]


class TestMembershipHooks:
    async def test_accepting_a_co_gm_invite_grants_every_npc(
        self, auth_as, db_session, world, player
    ):
        npc = await make_npc(db_session, world.game, world.gm, "Guard")
        gone = await make_npc(db_session, world.game, world.gm, "Gone")
        await QuickNPCRepository(db_session, principal=world.gm).delete(gone)
        repository = PlayerRepository(db_session, principal=player)
        await repository.update_state(
            await repository.get_player(world.game.id, player.id), gm_invited=True
        )

        response = await auth_as(player).post(f"/games/{world.game.id}/accept_gm")

        assert response.status_code == 204
        assert await access_of(db_session, npc) == {player.id}
        assert await access_of(db_session, gone) == set()

    async def test_losing_gm_status_revokes_access(
        self, auth_as, db_session, world, co_gm, other
    ):
        npc = await make_npc(
            db_session, world.game, world.gm, "Guard", access=[co_gm, other]
        )

        response = await auth_as(world.gm).post(
            f"/games/{world.game.id}/player/{co_gm.id}/remove_gm"
        )

        assert response.status_code == 204
        assert await access_of(db_session, npc) == {other.id}

    async def test_being_removed_revokes_access(
        self, auth_as, db_session, world, player, other
    ):
        npc = await make_npc(
            db_session, world.game, world.gm, "Guard", access=[player, other]
        )
        client = auth_as(world.gm)

        response = await client.delete(f"/games/{world.game.id}/player/{player.id}")

        assert response.status_code == 204
        assert await access_of(db_session, npc) == {other.id}

    async def test_accepting_a_transfer_gives_the_old_primary_every_npc(
        self, auth_as, db_session, world, co_gm
    ):
        npc = await make_npc(db_session, world.game, world.gm, "Guard")
        repository = PlayerRepository(db_session, principal=co_gm)
        await repository.update_state(
            await repository.get_player(world.game.id, co_gm.id),
            gm_transfer_offered=True,
        )

        response = await auth_as(co_gm).post(f"/games/{world.game.id}/accept_transfer")

        assert response.status_code == 204
        assert await access_of(db_session, npc) == {world.gm.id}
        assert await names_listed_to(auth_as, world.gm, world) == {"Guard"}
        assert await names_listed_to(auth_as, co_gm, world) == {"Guard"}


class TestBulkUpdate:
    async def test_adds_and_removes_tags_across_npcs(self, auth_as, db_session, world):
        a = await make_npc(db_session, world.game, world.gm, "A")
        b = await make_npc(db_session, world.game, world.gm, "B")
        repository = QuickNPCRepository(db_session, principal=world.gm)
        await repository.set_tags(a, ["Old", "Keep"])
        await repository.set_tags(b, ["Old"])
        client = auth_as(world.gm)

        response = await client.patch(
            npcs_url(world),
            json={
                "npc_ids": [b.id, a.id],
                "add_tags": ["New"],
                "remove_tags": ["Old"],
            },
        )

        assert [(n["name"], n["tags"]) for n in response.json()] == [
            ("B", ["New"]),
            ("A", ["Keep", "New"]),
        ]
        assert await tag_names(db_session, world) == {"Keep", "New"}

    async def test_grants_and_revokes_access_for_the_primary_gm(
        self, auth_as, db_session, world, player, other
    ):
        a = await make_npc(db_session, world.game, world.gm, "A", access=[other])
        b = await make_npc(db_session, world.game, world.gm, "B")
        client = auth_as(world.gm)

        response = await client.patch(
            npcs_url(world),
            json={
                "npc_ids": [a.id, b.id],
                "grant_user_ids": [player.id],
                "revoke_user_ids": [other.id, world.gm.id],
            },
        )

        assert response.status_code == 200
        assert await access_of(db_session, a) == {player.id}
        assert await access_of(db_session, b) == {player.id}

    async def test_a_non_primary_gm_cannot_change_access_but_can_tag(
        self, auth_as, db_session, world, co_gm, player
    ):
        npc = await make_npc(db_session, world.game, co_gm, "Mine")
        client = auth_as(co_gm)

        refused = await client.patch(
            npcs_url(world), json={"npc_ids": [npc.id], "grant_user_ids": [player.id]}
        )
        tagged = await client.patch(
            npcs_url(world), json={"npc_ids": [npc.id], "add_tags": ["Ally"]}
        )

        assert refused.status_code == 403
        assert tagged.json()[0]["tags"] == ["Ally"]
        assert await access_of(db_session, npc) == {co_gm.id}

    async def test_it_is_all_or_nothing(
        self, auth_as, db_session, world, player, other
    ):
        mine = await make_npc(db_session, world.game, player, "Mine")
        theirs = await make_npc(
            db_session, world.game, world.gm, "Theirs", access=[player]
        )
        hidden = await make_npc(db_session, world.game, world.gm, "Hidden")
        client = auth_as(player)

        not_editable = await client.patch(
            npcs_url(world), json={"npc_ids": [mine.id, theirs.id], "add_tags": ["X"]}
        )
        not_visible = await client.patch(
            npcs_url(world), json={"npc_ids": [mine.id, hidden.id], "add_tags": ["X"]}
        )

        assert not_editable.status_code == 403
        assert not_visible.status_code == 404
        assert await tag_names(db_session, world) == set()

    @pytest.mark.parametrize("kind", ["other_game", "deleted"])
    async def test_an_npc_that_is_not_live_in_this_game_is_404(
        self, auth_as, db_session, world, kind
    ):
        mine = await make_npc(db_session, world.game, world.gm, "Mine")
        if kind == "other_game":
            other = await world.make_game("Other Campaign")
            bad = await make_npc(db_session, other.game, other.gm, "Elsewhere")
        else:
            bad = await make_npc(db_session, world.game, world.gm, "Gone")
            await QuickNPCRepository(db_session, principal=world.gm).delete(bad)

        response = await auth_as(world.gm).patch(
            npcs_url(world), json={"npc_ids": [mine.id, bad.id], "add_tags": ["X"]}
        )

        assert response.status_code == 404
        assert await tag_names(db_session, world) == set()

    async def test_granting_access_twice_is_not_an_error_or_a_duplicate(
        self, auth_as, db_session, world, player
    ):
        npc = await make_npc(db_session, world.game, world.gm, "Guard", access=[player])

        response = await auth_as(world.gm).patch(
            npcs_url(world),
            json={"npc_ids": [npc.id], "grant_user_ids": [player.id]},
        )

        assert response.status_code == 200
        assert response.json()[0]["access_user_ids"] == [player.id]
        rows = await db_session.scalars(
            select(QuickNPCAccess).where(QuickNPCAccess.npc_id == npc.id)
        )
        assert len(rows.all()) == 1

    async def test_removing_a_tag_the_npc_lacks_changes_nothing(
        self, auth_as, db_session, world
    ):
        npc = await make_npc(db_session, world.game, world.gm, "Guard")
        await QuickNPCRepository(db_session, principal=world.gm).set_tags(npc, ["Keep"])

        response = await auth_as(world.gm).patch(
            npcs_url(world), json={"npc_ids": [npc.id], "remove_tags": ["Absent"]}
        )

        assert response.status_code == 200
        assert response.json()[0]["tags"] == ["Keep"]

    async def test_a_bad_grantee_applies_nothing(
        self, auth_as, create, db_session, world
    ):
        npc = await make_npc(db_session, world.game, world.gm, "Guard")
        outsider = await create(ActivatedUserFactory)

        response = await auth_as(world.gm).patch(
            npcs_url(world),
            json={
                "npc_ids": [npc.id],
                "add_tags": ["X"],
                "grant_user_ids": [outsider.id],
            },
        )

        assert response.status_code == 400
        assert await tag_names(db_session, world) == set()

    @pytest.mark.parametrize("ids", [[], [1, 1]])
    async def test_the_id_list_must_be_non_empty_and_distinct(
        self, auth_as, world, ids
    ):
        response = await auth_as(world.gm).patch(
            npcs_url(world), json={"npc_ids": ids, "add_tags": ["X"]}
        )

        assert response.status_code == 422


class TestBulkDelete:
    async def test_deletes_all_and_old_posts_still_render_them(
        self, auth_as, create, db_session, world, thread
    ):
        a = await make_npc(db_session, world.game, world.gm, "A")
        b = await make_npc(db_session, world.game, world.gm, "B")
        await QuickNPCRepository(db_session, principal=world.gm).set_tags(a, ["Tag"])
        post = await create(
            PostFactory, thread=thread, author=world.gm, body=doc(speaker(a.id))
        )
        client = auth_as(world.gm)

        response = await client.request(
            "DELETE", npcs_url(world), json={"npc_ids": [a.id, b.id]}
        )
        single = await client.get(f"/posts/{post.id}")

        assert response.status_code == 204
        assert (await db_session.get(QuickNPC, a.id)).deleted is not None
        assert (await db_session.get(QuickNPC, b.id)).deleted is not None
        assert await tag_names(db_session, world) == set()
        assert [n["name"] for n in single.json()["content_npcs"]] == ["A"]

    async def test_one_npc_the_player_cannot_edit_deletes_nothing(
        self, auth_as, db_session, world, player
    ):
        mine = await make_npc(db_session, world.game, player, "Mine")
        theirs = await make_npc(
            db_session, world.game, world.gm, "Theirs", access=[player]
        )

        response = await auth_as(player).request(
            "DELETE", npcs_url(world), json={"npc_ids": [mine.id, theirs.id]}
        )

        assert response.status_code == 403
        assert (await db_session.get(QuickNPC, mine.id)).deleted is None


async def test_retiring_the_game_blocks_bulk_writes(auth_as, db_session, world):
    npc = await make_npc(db_session, world.game, world.gm, "Guard")
    await GameRepository(db_session, principal=world.gm).toggle_retire(world.game)
    client = auth_as(world.gm)

    patched = await client.patch(
        npcs_url(world), json={"npc_ids": [npc.id], "add_tags": ["X"]}
    )
    deleted = await client.request(
        "DELETE", npcs_url(world), json={"npc_ids": [npc.id]}
    )

    assert patched.status_code == 403
    assert deleted.status_code == 403
