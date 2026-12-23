import pytest

from app.tools.dice.tor import TorRoll


def roll_faces(monkeypatch, feat_rolls, rolls=(), **options):
    faces = iter([*feat_rolls, *rolls])
    monkeypatch.setattr("app.tools.dice.basic.random.randint", lambda a, b: next(faces))
    roll = TorRoll()
    roll.new_roll(str(len(rolls)), **options)
    return roll.roll()


class TestNewRoll:
    @pytest.mark.parametrize(
        ("roll_string", "options", "message"),
        [
            ("abc", {}, "Success dice"),
            ("13", {}, "Success dice"),
            ("2", {"feat_mode": "lucky"}, "Feat die"),
            ("2", {"target_number": 0}, "Target number"),
        ],
    )
    def test_rejects_bad_input(self, roll_string, options, message):
        with pytest.raises(ValueError, match=message):
            TorRoll().new_roll(roll_string, **options)


class TestRoll:
    @pytest.mark.parametrize(
        ("feat_mode", "success_count", "feat_count"),
        [("normal", 0, 1), ("favored", 12, 2), ("ill_favored", 3, 2)],
    )
    def test_rolls_the_feat_and_success_dice(
        self, monkeypatch, feat_mode, success_count, feat_count
    ):
        monkeypatch.setattr("app.tools.dice.basic.random.randint", lambda a, b: b)
        roll = TorRoll()
        roll.new_roll(str(success_count), feat_mode=feat_mode)

        result = roll.roll()

        assert result.feat_rolls == [12] * feat_count
        assert result.rolls == [6] * success_count

    @pytest.mark.parametrize(
        ("options", "feat_mode", "feat_rolls", "kept_index", "total"),
        [
            ({}, "favored", [3, 8], 1, 8),
            ({}, "ill_favored", [3, 8], 0, 3),
            ({}, "ill_favored", [1, 11], 1, 0),
            ({"adversary": True}, "favored", [11, 12], 0, 0),
            ({"adversary": True}, "ill_favored", [1, 12], 1, 0),
            ({"miserable": True}, "favored", [11, 5], 1, 5),
        ],
    )
    def test_keeps_the_feat_die_by_rank(
        self, monkeypatch, options, feat_mode, feat_rolls, kept_index, total
    ):
        result = roll_faces(monkeypatch, feat_rolls, feat_mode=feat_mode, **options)

        assert result.kept_index == kept_index
        assert result.total == total

    @pytest.mark.parametrize("face", [11, 12])
    def test_symbol_faces_add_nothing_to_the_total(self, monkeypatch, face):
        result = roll_faces(monkeypatch, [face], [3, 2])

        assert result.total == 5

    @pytest.mark.parametrize(("weary", "total"), [(False, 19), (True, 15)])
    def test_weary_counts_low_success_dice_as_zero(self, monkeypatch, weary, total):
        result = roll_faces(monkeypatch, [5], [1, 3, 4, 6], weary=weary)

        assert result.total == total
        assert result.rolls == [1, 3, 4, 6]
