import pytest

from app.tools.dice.fate import FateRoll


class TestFateRollParsing:
    @pytest.mark.parametrize("count", [0, 101])
    def test_rejects_a_dice_count_outside_1_to_100(self, count):
        roll = FateRoll()

        with pytest.raises(ValueError, match="must be 1 to 100"):
            roll.new_roll(str(count))

    @pytest.mark.parametrize("roll_string", ["", "abc", "+4", "-2", "4.5", "4_0", "４"])
    def test_rejects_anything_but_plain_digits(self, roll_string):
        roll = FateRoll()

        with pytest.raises(ValueError, match="whole number of dice"):
            roll.new_roll(roll_string)

    def test_allows_surrounding_whitespace(self):
        roll = FateRoll()
        roll.new_roll(" 4 ")

        assert roll.num_dice == 4


class TestFateRollRolling:
    def test_rolls_map_to_faces_and_are_counted(self, monkeypatch):
        values = iter([1, 1, 2, 3, 3])
        monkeypatch.setattr(
            "app.tools.dice.fate.random.randint", lambda a, b: next(values)
        )
        roll = FateRoll()
        roll.new_roll("5")
        result = roll.roll()

        assert result.rolls == [-1, -1, 0, 1, 1]
        assert result.negative == 2
        assert result.blank == 1
        assert result.positive == 2

    def test_total_includes_modifier(self, monkeypatch):
        values = iter([3, 3, 1])
        monkeypatch.setattr(
            "app.tools.dice.fate.random.randint", lambda a, b: next(values)
        )
        roll = FateRoll()
        roll.new_roll("3", modifier=1)
        result = roll.roll()

        assert result.total == 2  # (1 + 1 - 1) + 1
