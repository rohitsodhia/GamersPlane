import pytest
from pydantic import ValidationError

from app.games.schemas import AdvancedOptionsInput, DiceRule
from app.models import Game
from tests.game_forum import make_game_forum
from tests.games.test_background import patch_body

RULE = {"die": "d20", "face": "20", "style": "success"}


@pytest.fixture(autouse=True)
def _isolate(wrap_in_savepoint):
    """Roll each test back, including the ones that never use the HTTP client."""


@pytest.fixture
async def world(create, db_session):
    return await make_game_forum(create, db_session)


class TestRuleValidation:
    @pytest.mark.parametrize("die", ["d2", "d1000", "d%"])
    def test_accepted_dice(self, die):
        assert DiceRule(**{**RULE, "die": die}).die == die

    @pytest.mark.parametrize("die", ["d1", "d1001", "2d6", "d06"])
    def test_rejected_dice(self, die):
        with pytest.raises(ValidationError, match="Die must be d2 to d1000"):
            DiceRule(**{**RULE, "die": die})

    @pytest.mark.parametrize(
        ("face", "stored"),
        [
            ("20", "20"),
            ("=20", "=20"),
            (">=5", ">=5"),
            (">5", ">5"),
            ("<=3", "<=3"),
            ("<3", "<3"),
            ("4-6", "4-6"),
            ("4-4", "4-4"),
            (" >= 5 ", ">=5"),
            ("4 - 6", "4-6"),
        ],
    )
    def test_accepted_faces(self, face, stored):
        assert DiceRule(**{**RULE, "face": face}).face == stored

    @pytest.mark.parametrize("face", ["", "=>5", "1 0", ">=4-6", "-3"])
    def test_malformed_face_is_rejected(self, face):
        with pytest.raises(ValidationError, match="Face must look like"):
            DiceRule(**{**RULE, "face": face})

    def test_backwards_range_is_rejected(self):
        with pytest.raises(ValidationError, match="from low to high"):
            DiceRule(**{**RULE, "face": "6-4"})

    def test_style_words_are_normalized(self):
        rule = DiceRule(**{**RULE, "style": " success   bold bold underline "})

        assert rule.style == "success bold underline"

    @pytest.mark.parametrize(
        ("style", "message"),
        [
            ("success italic", "Style may only use"),
            ("success fail", "only have one of"),
        ],
    )
    def test_rejected_styles(self, style, message):
        with pytest.raises(ValidationError, match=message):
            DiceRule(**{**RULE, "style": style})

    @pytest.mark.parametrize(
        "effect",
        [
            {"append_text": "Head"},
            {"replace_text": "X"},
            {"hide_total": True},
        ],
    )
    def test_any_effect_is_enough(self, effect):
        DiceRule(die="d6", face="1", **effect)

    def test_a_rule_without_an_effect_is_rejected(self):
        with pytest.raises(ValidationError, match="A rule needs"):
            DiceRule(die="d6", face="1", reason="Location", style="  ")

    def test_blank_text_is_absent(self):
        rule = DiceRule(**RULE, reason=" ", append_text="", replace_text="  ")

        assert (rule.reason, rule.append_text, rule.replace_text) == (None, None, None)

    @pytest.mark.parametrize(
        ("field", "limit"),
        [("reason", 100), ("append_text", 40)],
    )
    def test_text_limits(self, field, limit):
        DiceRule(**RULE, **{field: f" {'a' * limit} "})

        with pytest.raises(ValidationError, match=f"at most {limit} characters"):
            DiceRule(**RULE, **{field: "a" * (limit + 1)})

    def test_unknown_keys_are_rejected(self):
        with pytest.raises(ValidationError, match="Extra inputs"):
            DiceRule(**RULE, color="red")

    def test_at_most_100_rules(self):
        AdvancedOptionsInput(dice_rules=[RULE] * 100)

        with pytest.raises(ValidationError, match="at most 100 items"):
            AdvancedOptionsInput(dice_rules=[RULE] * 101)


class TestSavingRules:
    async def save(self, client, game, advanced_options):
        response = await client.patch(
            f"/games/{game.id}", json=patch_body(game, advanced_options)
        )
        assert response.status_code == 200
        return (await client.get(f"/games/{game.id}")).json()["advanced_options"]

    async def test_rules_are_stored_without_nulls_and_returned(
        self, auth_as, db_session, world
    ):
        saved = await self.save(
            auth_as(world.gm), world.game, {"dice_rules": [{**RULE, "reason": ""}]}
        )

        assert saved["dice_rules"] == [
            {
                **RULE,
                "reason": None,
                "append_text": None,
                "replace_text": None,
                "hide_total": False,
            }
        ]
        game = await db_session.get(Game, world.game.id)
        assert game.advanced_options == {"dice_rules": [{**RULE, "hide_total": False}]}

    @pytest.mark.parametrize("omitted", [None, {}])
    async def test_omitted_rules_are_kept(self, auth_as, world, omitted):
        client = auth_as(world.gm)
        await self.save(client, world.game, {"dice_rules": [RULE]})

        saved = await self.save(client, world.game, omitted)

        assert [rule["face"] for rule in saved["dice_rules"]] == ["20"]

    async def test_an_empty_list_clears_the_rules(self, auth_as, db_session, world):
        client = auth_as(world.gm)
        await self.save(client, world.game, {"dice_rules": [RULE]})

        saved = await self.save(client, world.game, {"dice_rules": []})

        assert saved is None
        game = await db_session.get(Game, world.game.id)
        assert game.advanced_options is None

    async def test_an_invalid_stored_rule_is_left_out(self, auth_as, db_session, world):
        world.game.advanced_options = {"dice_rules": [{"die": "d1"}, RULE]}
        await db_session.flush()

        response = await auth_as(world.gm).get(f"/games/{world.game.id}")

        rules = response.json()["advanced_options"]["dice_rules"]
        assert [rule["die"] for rule in rules] == ["d20"]

    async def test_rules_and_background_are_saved_independently(
        self, auth_as, db_session, world
    ):
        image = "a" * 32 + ".png"
        world.game.advanced_options = {"background": {"image": image}}
        await db_session.flush()
        client = auth_as(world.gm)

        await self.save(client, world.game, {"dice_rules": [RULE]})
        saved = await self.save(client, world.game, {"background": {"size": "cover"}})

        assert saved["background"]["size"] == "cover"
        assert len(saved["dice_rules"]) == 1

    async def test_deleting_the_background_keeps_the_rules(
        self, auth_as, db_session, world
    ):
        image = "a" * 32 + ".png"
        world.game.advanced_options = {
            "background": {"image": image},
            "dice_rules": [RULE],
        }
        await db_session.flush()
        client = auth_as(world.gm)

        await client.delete(f"/games/{world.game.id}/background")

        fetched = (await client.get(f"/games/{world.game.id}")).json()
        assert fetched["advanced_options"]["background"] is None
        assert len(fetched["advanced_options"]["dice_rules"]) == 1

    async def test_create_with_rules(self, auth_as, world):
        client = auth_as(world.gm)

        response = await client.post(
            "/games/", json=patch_body(world.game, {"dice_rules": [RULE]})
        )

        assert response.status_code == 200
        fetched = (await client.get(f"/games/{response.json()['id']}")).json()
        assert [rule["die"] for rule in fetched["advanced_options"]["dice_rules"]] == [
            "d20"
        ]

    async def test_invalid_rule_reports_its_field(self, auth_as, world):
        response = await auth_as(world.gm).patch(
            f"/games/{world.game.id}",
            json=patch_body(world.game, {"dice_rules": [{**RULE, "die": "d1"}]}),
        )

        assert response.status_code == 422
        error = response.json()["errors"][0]
        assert (error["field"], error["detail"]) == (
            "advanced_options.dice_rules.0.die",
            "Die must be d2 to d1000, or d%",
        )
