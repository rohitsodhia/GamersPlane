import pytest

from app.tools.dice.star_wars_ffg import DICE_FACES, StarWarsFFGDie, StarWarsFFGRoll


class TestStarWarsFFGDie:
    def test_raises_for_unknown_die_type(self):
        with pytest.raises(ValueError):
            StarWarsFFGDie("nonsense")

    def test_roll_returns_face_at_rolled_index(self, monkeypatch):
        monkeypatch.setattr(
            "app.tools.dice.star_wars_ffg.random.randint", lambda a, b: 3
        )
        die = StarWarsFFGDie("ability")

        assert die.roll() == DICE_FACES["ability"][3]


class TestStarWarsFFGRollParsing:
    def test_accepts_comma_separated_names_case_insensitively_and_trimmed(self):
        roll = StarWarsFFGRoll()
        roll.new_roll("Ability , PROFICIENCY,ability")

        assert roll._dice_names == ["ability", "proficiency", "ability"]

    @pytest.mark.parametrize(
        "expression",
        [
            "ability,xyz",
            "a,p",
            "abilityability",
            "ability proficiency",
            "ability,,boost",
            "ability,",
        ],
    )
    def test_rejects_anything_but_comma_separated_names(self, expression):
        roll = StarWarsFFGRoll()

        with pytest.raises(ValueError, match="Unknown die"):
            roll.new_roll(expression)

    def test_unknown_die_error_names_the_valid_dice(self):
        roll = StarWarsFFGRoll()

        with pytest.raises(ValueError) as error:
            roll.new_roll("ability,xyz")

        message = str(error.value)
        assert "'xyz'" in message
        for die in DICE_FACES:
            assert die in message

    @pytest.mark.parametrize("expression", ["", "  "])
    def test_empty_pool_raises(self, expression):
        roll = StarWarsFFGRoll()

        with pytest.raises(ValueError, match="Nothing to roll"):
            roll.new_roll(expression)

    def test_pool_is_capped_at_100_dice(self):
        roll = StarWarsFFGRoll()

        with pytest.raises(ValueError, match="101 dice in total"):
            roll.new_roll(",".join(["ability"] * 101))

        roll.new_roll(",".join(["ability"] * 100))


class TestStarWarsFFGRollRolling:
    def test_splits_multi_icon_results_into_totals(self, monkeypatch):
        # index 4 on the ability die is "success_success"
        monkeypatch.setattr(
            "app.tools.dice.star_wars_ffg.random.randint", lambda a, b: 4
        )
        roll = StarWarsFFGRoll()
        roll.new_roll("ability")
        result = roll.roll()

        assert result.rolls[0].result == "success_success"
        assert result.totals["success"] == 2

    def test_blank_faces_do_not_add_to_totals(self, monkeypatch):
        # index 0 on the ability die is a blank face
        monkeypatch.setattr(
            "app.tools.dice.star_wars_ffg.random.randint", lambda a, b: 0
        )
        roll = StarWarsFFGRoll()
        roll.new_roll("ability")
        result = roll.roll()

        assert result.rolls[0].result == ""
        assert sum(result.totals.values()) == 0

    def test_force_dice_count_white_and_black_dots(self, monkeypatch):
        # force index 2 = two white dots, index 11 = two black dots
        values = iter([2, 11])
        monkeypatch.setattr(
            "app.tools.dice.star_wars_ffg.random.randint", lambda a, b: next(values)
        )
        roll = StarWarsFFGRoll()
        roll.new_roll("force,force")
        totals = roll.roll().totals

        assert (totals["whiteDot"], totals["blackDot"]) == (2, 2)

    def test_net_success_and_advantage(self, monkeypatch):
        # ability index 1 = "success", difficulty index 2 = "threat"
        values = iter([1, 2])
        monkeypatch.setattr(
            "app.tools.dice.star_wars_ffg.random.randint", lambda a, b: next(values)
        )
        roll = StarWarsFFGRoll()
        roll.new_roll("ability,difficulty")
        result = roll.roll()

        assert result.net_success == 1
        assert result.net_advantage == -1
