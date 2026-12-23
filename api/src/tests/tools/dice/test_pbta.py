import pytest

from app.tools.dice.pbta import PbtaRoll


def roll_faces(monkeypatch, faces, modifier="0", **options):
    values = iter(faces)
    monkeypatch.setattr(
        "app.tools.dice.basic.random.randint", lambda a, b: next(values)
    )
    roll = PbtaRoll()
    roll.new_roll(modifier, **options)
    return roll.roll()


class TestNewRoll:
    @pytest.mark.parametrize(
        ("roll_string", "options", "message"),
        [
            ("2d6+1", {}, "modifier"),
            ("1", {"roll_mode": "lucky"}, "roll mode"),
        ],
    )
    def test_rejects_bad_input(self, roll_string, options, message):
        with pytest.raises(ValueError, match=message):
            PbtaRoll().new_roll(roll_string, **options)


class TestRoll:
    @pytest.mark.parametrize(
        ("roll_string", "modifier", "total"),
        [("1", 1, 8), (" +2 ", 2, 9), ("-2", -2, 5)],
    )
    def test_adds_the_signed_modifier_to_two_dice(
        self, monkeypatch, roll_string, modifier, total
    ):
        result = roll_faces(monkeypatch, [3, 4], roll_string)

        assert result.rolls == [3, 4]
        assert result.dropped_index is None
        assert result.modifier == modifier
        assert result.total == total

    @pytest.mark.parametrize(
        ("roll_mode", "faces", "dropped_index", "total"),
        [
            ("advantage", [5, 2, 6], 1, 12),
            ("advantage", [4, 2, 2], 1, 7),
            ("disadvantage", [5, 2, 6], 2, 8),
            ("disadvantage", [5, 5, 3], 0, 9),
        ],
    )
    def test_drops_one_of_three_dice(
        self, monkeypatch, roll_mode, faces, dropped_index, total
    ):
        result = roll_faces(monkeypatch, faces, "1", roll_mode=roll_mode)

        assert result.rolls == faces
        assert result.dropped_index == dropped_index
        assert result.total == total
