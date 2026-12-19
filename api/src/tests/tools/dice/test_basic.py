import pytest

from app.tools.dice.basic import MAX_ROLLED_DICE, BasicDie, BasicRoll


class TestBasicDie:
    @pytest.mark.parametrize("sides", [1, 1001])
    def test_rejects_sides_outside_2_to_1000(self, sides):
        with pytest.raises(ValueError, match="Invalid die sides"):
            BasicDie(sides)

    def test_accepts_the_max_sides(self):
        assert BasicDie(1000).sides == 1000


class TestBasicRollParsing:
    def test_defaults_count_to_one_when_omitted(self):
        roll = BasicRoll()
        roll.new_roll("d20")

        assert roll._groups[0].terms[0].count == 1

    @pytest.mark.parametrize(("expression", "modifier"), [("+5", 5), ("-3", -3)])
    def test_flat_modifier_only(self, expression, modifier):
        roll = BasicRoll()
        roll.new_roll(expression)

        group = roll._groups[0]
        assert group.terms == []
        assert group.modifier == modifier

    def test_dice_and_modifier_combined(self):
        roll = BasicRoll()
        roll.new_roll("2d6+3")

        group = roll._groups[0]
        assert group.expression == "2d6+3"
        assert len(group.terms) == 1
        assert group.terms[0].count == 2
        assert group.terms[0].sides == 6
        assert group.terms[0].sign == 1
        assert group.modifier == 3

    def test_comma_separated_groups(self):
        roll = BasicRoll()
        roll.new_roll("1d20, 2d6+1")

        assert len(roll._groups) == 2
        assert roll._groups[0].expression == "1d20"
        assert roll._groups[1].expression == "2d6+1"

    def test_ignores_spaces(self):
        roll = BasicRoll()
        roll.new_roll(" 2d6 + 1 ")

        assert roll._groups[0].expression == "2d6+1"

    @pytest.mark.parametrize("expression", ["", ",", " , "])
    def test_nothing_to_roll_raises(self, expression):
        roll = BasicRoll()

        with pytest.raises(ValueError, match="Nothing to roll"):
            roll.new_roll(expression)

    @pytest.mark.parametrize("expression", ["60d6,41d6", "50d6+51d8", "100d6+d4"])
    def test_total_dice_across_terms_and_groups_is_capped_at_100(self, expression):
        roll = BasicRoll()

        with pytest.raises(ValueError, match="101 dice in total; the limit is 100"):
            roll.new_roll(expression)

    def test_accepts_exactly_100_dice_split_across_groups(self):
        roll = BasicRoll()
        roll.new_roll("60d6,40d8")

        assert len(roll._groups) == 2

    @pytest.mark.parametrize("expression", ["4d6kh0", "4d6kl0", "4d6kh5", "2d20kl3"])
    def test_keep_count_outside_1_to_dice_count_raises(self, expression):
        roll = BasicRoll()

        with pytest.raises(ValueError, match="Can't keep"):
            roll.new_roll(expression)

    def test_keep_count_equal_to_dice_count_is_allowed(self):
        roll = BasicRoll()
        roll.new_roll("4d6kh4")

        assert roll._groups[0].terms[0].keep_count == 4

    @pytest.mark.parametrize("expression", ["4d6dl0", "4d6dh4", "1d6dl1"])
    def test_drop_count_that_leaves_no_dice_raises(self, expression):
        roll = BasicRoll()

        with pytest.raises(ValueError, match="Can't drop"):
            roll.new_roll(expression)

    @pytest.mark.parametrize("expression", ["4d6h3", "4d6l1", "2d20h1"])
    def test_bare_h_and_l_keep_forms_are_rejected(self, expression):
        roll = BasicRoll()

        with pytest.raises(ValueError):
            roll.new_roll(expression)

    def test_percentile_die_is_a_d100(self):
        roll = BasicRoll()
        roll.new_roll("d%+2d%")

        assert [t.sides for t in roll._groups[0].terms] == [100, 100]

    def test_advantage_rolls_two_d20_and_records_the_kind(self):
        roll = BasicRoll()
        roll.new_roll("d20adv+5")

        term = roll._groups[0].terms[0]
        assert (term.count, term.sides, term.advantage) == (2, 20, "adv")
        assert (term.keep_high, term.keep_count) == (True, 1)

    def test_disadvantage_keeps_the_lower(self):
        roll = BasicRoll()
        roll.new_roll("1d20dis")

        term = roll._groups[0].terms[0]
        assert (term.advantage, term.keep_high, term.keep_count) == ("dis", False, 1)

    @pytest.mark.parametrize(
        "expression", ["2d20adv", "d12adv", "d20advkh1", "d20disdl1", "d20advdis"]
    )
    def test_advantage_needs_a_single_d20_without_keep_or_drop(self, expression):
        roll = BasicRoll()

        with pytest.raises(ValueError):
            roll.new_roll(expression)

    @pytest.mark.parametrize(
        "expression", ["3d6!!", "3d6r1r2", "4d6kh3dl1", "6d10>=8<3", "d20advadv"]
    )
    def test_each_option_may_appear_once_per_term(self, expression):
        roll = BasicRoll()

        with pytest.raises(ValueError, match="Only one"):
            roll.new_roll(expression)

    def test_options_combine_in_any_order(self):
        first, second = BasicRoll(), BasicRoll()
        first.new_roll("6d10!r1kh4>=8")
        second.new_roll("6d10>=8kh4r1!")

        assert first._groups[0].terms == second._groups[0].terms

    @pytest.mark.parametrize(
        ("expression", "op", "value", "once"),
        [
            ("2d6r1", "=", 1, False),
            ("2d6R=2", "=", 2, False),
            ("2d6r<3", "<", 3, False),
            ("2d6ro<=2", "<=", 2, True),
            ("2d6ro>5", ">", 5, True),
        ],
    )
    def test_parses_reroll_conditions(self, expression, op, value, once):
        roll = BasicRoll()
        roll.new_roll(expression)

        rule = roll._groups[0].terms[0].reroll
        assert (rule.op, rule.value, rule.once) == (op, value, once)

    @pytest.mark.parametrize("expression", ["d6r<7", "d6ro>=1", "d2r<=2"])
    def test_reroll_matching_every_face_raises(self, expression):
        roll = BasicRoll()

        with pytest.raises(ValueError, match="every face"):
            roll.new_roll(expression)

    def test_advantage_counts_as_two_dice_toward_the_cap(self):
        roll = BasicRoll()

        with pytest.raises(ValueError, match="101 dice in total"):
            roll.new_roll("99d6+d20ADV")

    @pytest.mark.parametrize("expression", ["0d6", "101d6", "1d1001"])
    def test_rejects_out_of_range_dice_counts_and_sides(self, expression):
        roll = BasicRoll()

        with pytest.raises(ValueError):
            roll.new_roll(expression)

    def test_accepts_the_max_dice_count_and_sides(self):
        roll = BasicRoll()
        roll.new_roll("100d1000")

        assert roll._groups[0].terms[0].count == 100

    @pytest.mark.parametrize("expression", ["3d6+4:2l", "2d6x"])
    def test_invalid_syntax_raises(self, expression):
        roll = BasicRoll()

        with pytest.raises(ValueError):
            roll.new_roll(expression)


class TestBasicRollRolling:
    def test_simple_roll_sums_dice_and_modifier(self, monkeypatch):
        monkeypatch.setattr("app.tools.dice.basic.random.randint", lambda a, b: 4)
        roll = BasicRoll()
        roll.new_roll("2d6+3")
        result = roll.roll()

        assert result.groups[0].terms[0].rolls == [4, 4]
        assert result.groups[0].total == 11
        assert result.total == 11

    def test_multiple_groups_sum_independently(self, monkeypatch):
        monkeypatch.setattr("app.tools.dice.basic.random.randint", lambda a, b: 3)
        roll = BasicRoll()
        roll.new_roll("1d6, 1d6+1")
        result = roll.roll()

        assert result.groups[0].total == 3
        assert result.groups[1].total == 4
        assert result.total == 7

    def test_keep_highest_drops_lowest_rolls(self, monkeypatch):
        values = iter([6, 2, 5, 1])
        monkeypatch.setattr(
            "app.tools.dice.basic.random.randint", lambda a, b: next(values)
        )
        roll = BasicRoll()
        roll.new_roll("4d6kh3")
        result = roll.roll()

        term = result.groups[0].terms[0]
        assert term.rolls == [6, 2, 5, 1]
        assert term.dropped == [3]  # index of the single lowest roll (1)
        assert term.subtotal == 13  # 6 + 2 + 5

    def test_keep_lowest_drops_highest_rolls(self, monkeypatch):
        values = iter([6, 2, 5, 1])
        monkeypatch.setattr(
            "app.tools.dice.basic.random.randint", lambda a, b: next(values)
        )
        roll = BasicRoll()
        roll.new_roll("4d6kl2")
        result = roll.roll()

        term = result.groups[0].terms[0]
        assert sorted(term.dropped) == [0, 2]  # the 6 and the 5
        assert term.subtotal == 3  # 2 + 1

    def test_drop_lowest_equals_keep_highest_of_the_rest(self, monkeypatch):
        totals = []
        for expression in ("4d6dl1", "4d6kh3"):
            values = iter([6, 2, 5, 1])
            monkeypatch.setattr(
                "app.tools.dice.basic.random.randint", lambda a, b: next(values)
            )
            roll = BasicRoll()
            roll.new_roll(expression)
            term = roll.roll().groups[0].terms[0]
            totals.append((term.dropped, term.subtotal))

        assert totals[0] == totals[1] == ([3], 13)

    def test_drop_highest_removes_the_top_dice(self, monkeypatch):
        values = iter([6, 2, 5, 1])
        monkeypatch.setattr(
            "app.tools.dice.basic.random.randint", lambda a, b: next(values)
        )
        roll = BasicRoll()
        roll.new_roll("4d6dh1")

        assert roll.roll().groups[0].terms[0].subtotal == 8  # 2 + 5 + 1

    def test_advantage_keeps_the_higher_of_two_d20(self, monkeypatch):
        values = iter([7, 15])
        monkeypatch.setattr(
            "app.tools.dice.basic.random.randint", lambda a, b: next(values)
        )
        roll = BasicRoll()
        roll.new_roll("d20adv+5")
        result = roll.roll()

        term = result.groups[0].terms[0]
        assert term.rolls == [7, 15]
        assert term.dropped == [0]
        assert result.total == 20

    def test_disadvantage_keeps_the_lower_of_two_d20(self, monkeypatch):
        values = iter([7, 15])
        monkeypatch.setattr(
            "app.tools.dice.basic.random.randint", lambda a, b: next(values)
        )
        roll = BasicRoll()
        roll.new_roll("d20dis+5")

        assert roll.roll().total == 12

    def test_percentile_rolls_on_a_hundred_sided_die(self, monkeypatch):
        seen = []

        def fake(a, b):
            seen.append(b)
            return 42

        monkeypatch.setattr("app.tools.dice.basic.random.randint", fake)
        roll = BasicRoll()
        roll.new_roll("d%")

        assert roll.roll().total == 42
        assert seen == [100]

    def test_negative_dice_term_subtracts(self, monkeypatch):
        monkeypatch.setattr("app.tools.dice.basic.random.randint", lambda a, b: 4)
        roll = BasicRoll()
        roll.new_roll("1d20-1d4")
        result = roll.roll()

        assert result.groups[0].total == 0

    def test_explode_chains_only_the_flagged_term(self, monkeypatch):
        values = iter([6, 6, 2, 8])
        monkeypatch.setattr(
            "app.tools.dice.basic.random.randint", lambda a, b: next(values)
        )
        roll = BasicRoll()
        roll.new_roll("1d6!+1d8")
        result = roll.roll()

        first, second = result.groups[0].terms
        assert first.rolls == [[6, 6, 2]]
        assert first.subtotal == 14
        assert second.rolls == [8]  # a max roll, but this term doesn't explode

    def test_explode_chain_past_the_rolled_dice_cap_raises(self, monkeypatch):
        monkeypatch.setattr("app.tools.dice.basic.random.randint", lambda a, b: b)
        roll = BasicRoll()
        roll.new_roll("2d6!")

        with pytest.raises(ValueError, match=f"exploded past {MAX_ROLLED_DICE} dice"):
            roll.roll()

    def test_reroll_never_keeps_a_matching_value_and_records_the_replaced(
        self, monkeypatch
    ):
        values = iter([1, 1, 4, 3])
        monkeypatch.setattr(
            "app.tools.dice.basic.random.randint", lambda a, b: next(values)
        )
        roll = BasicRoll()
        roll.new_roll("2d6r1")
        term = roll.roll().groups[0].terms[0]

        assert term.rolls == [4, 3]
        assert term.rerolled == [[1, 1], []]
        assert term.subtotal == 7

    def test_reroll_once_keeps_the_second_value_even_if_it_matches(self, monkeypatch):
        values = iter([1, 1])
        monkeypatch.setattr(
            "app.tools.dice.basic.random.randint", lambda a, b: next(values)
        )
        roll = BasicRoll()
        roll.new_roll("1d6ro1")
        term = roll.roll().groups[0].terms[0]

        assert term.rolls == [1]
        assert term.rerolled == [[1]]

    def test_reroll_counts_toward_the_rolled_dice_cap(self, monkeypatch):
        monkeypatch.setattr("app.tools.dice.basic.random.randint", lambda a, b: 1)
        roll = BasicRoll()
        roll.new_roll("1d6r1")

        with pytest.raises(ValueError, match=f"rerolled past {MAX_ROLLED_DICE} dice"):
            roll.roll()

    def test_reroll_happens_before_explode(self, monkeypatch):
        values = iter([1, 6, 2])
        monkeypatch.setattr(
            "app.tools.dice.basic.random.randint", lambda a, b: next(values)
        )
        roll = BasicRoll()
        roll.new_roll("1d6r1!")
        term = roll.roll().groups[0].terms[0]

        assert term.rerolled == [[1]]
        assert term.rolls == [[6, 2]]

    def test_success_count_is_the_subtotal(self, monkeypatch):
        values = iter([10, 8, 7, 3, 9, 1])
        monkeypatch.setattr(
            "app.tools.dice.basic.random.randint", lambda a, b: next(values)
        )
        roll = BasicRoll()
        roll.new_roll("6d10>=8+1")
        result = roll.roll()

        term = result.groups[0].terms[0]
        assert term.hits == [0, 1, 4]
        assert term.successes == 3
        assert result.total == 4

    def test_success_count_ignores_dropped_dice(self, monkeypatch):
        values = iter([10, 9, 2, 1])
        monkeypatch.setattr(
            "app.tools.dice.basic.random.randint", lambda a, b: next(values)
        )
        roll = BasicRoll()
        roll.new_roll("4d10kl2>=8")
        term = roll.roll().groups[0].terms[0]

        assert term.successes == 0

    @pytest.mark.parametrize(
        ("target", "hits"),
        [("=5", [1]), ("<5", [0, 2]), ("<=5", [0, 1, 2]), (">5", [3]), (">=6", [3])],
    )
    def test_success_comparators(self, monkeypatch, target, hits):
        values = iter([2, 5, 4, 6])
        monkeypatch.setattr(
            "app.tools.dice.basic.random.randint", lambda a, b: next(values)
        )
        roll = BasicRoll()
        roll.new_roll(f"4d6{target}")

        assert roll.roll().groups[0].terms[0].hits == hits
