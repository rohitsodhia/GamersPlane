import pytest

from app.tools.dice.basic import MAX_ROLLED_DICE, BasicDie, BasicRoll


def patch_dice(monkeypatch, values):
    """Make every die roll the next of ``values`` (an iterable)."""
    values = iter(values)
    monkeypatch.setattr(
        "app.tools.dice.basic.random.randint", lambda a, b: next(values)
    )


class TestBasicDie:
    @pytest.mark.parametrize("sides", [1, 1001])
    def test_rejects_sides_outside_2_to_1000(self, sides):
        with pytest.raises(ValueError, match="Invalid die sides"):
            BasicDie(sides)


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
        roll.new_roll(" 1d20 , 2d6 + 1 ")

        assert len(roll._groups) == 2
        assert roll._groups[0].expression == "1d20"
        assert roll._groups[1].expression == "2d6+1"

    def test_empty_groups_are_skipped_and_a_group_can_be_a_bare_modifier(self):
        roll = BasicRoll()
        roll.new_roll("1d6,,1d4")
        assert [g.expression for g in roll._groups] == ["1d6", "1d4"]

        roll.new_roll("1d6,+5")
        assert [(len(g.terms), g.modifier) for g in roll._groups] == [(1, 0), (0, 5)]

    @pytest.mark.parametrize("expression", ["", ",", " , ", "0", "+0", "0,0", "5-5"])
    def test_nothing_to_roll_raises(self, expression):
        roll = BasicRoll()

        with pytest.raises(ValueError, match="Nothing to roll"):
            roll.new_roll(expression)

    @pytest.mark.parametrize("expression", ["60d6,41d6", "100d6+d4"])
    def test_total_dice_across_terms_and_groups_is_capped_at_100(self, expression):
        roll = BasicRoll()

        with pytest.raises(ValueError, match="101 dice in total; the limit is 100"):
            roll.new_roll(expression)

    @pytest.mark.parametrize(
        ("expression", "message"),
        [
            ("0d6", "Invalid dice count: 0"),
            ("101d6", "Invalid dice count: 101"),
        ],
    )
    def test_rejects_out_of_range_dice_counts(self, expression, message):
        roll = BasicRoll()

        with pytest.raises(ValueError, match=message):
            roll.new_roll(expression)

    @pytest.mark.parametrize(
        ("expression", "dice"),
        [("100d1000", [(100, 1000)]), ("60d6,40d8", [(60, 6), (40, 8)])],
    )
    def test_accepts_the_max_dice_count_and_sides(self, expression, dice):
        roll = BasicRoll()
        roll.new_roll(expression)

        assert [(t.count, t.sides) for g in roll._groups for t in g.terms] == dice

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

        with pytest.raises(ValueError, match="Invalid dice expression"):
            roll.new_roll(expression)

    @pytest.mark.parametrize("expression", ["3d6+4:2l", "2d6x"])
    def test_invalid_syntax_raises(self, expression):
        roll = BasicRoll()

        with pytest.raises(ValueError, match="Invalid dice expression"):
            roll.new_roll(expression)

    def test_percentile_die_is_a_d100(self):
        roll = BasicRoll()
        roll.new_roll("d%+2d%")

        assert [t.sides for t in roll._groups[0].terms] == [100, 100]

    def test_options_are_case_insensitive(self):
        upper, lower = BasicRoll(), BasicRoll()
        upper.new_roll("4D6KH3+2D6RO1+D%+D20ADV")
        lower.new_roll("4d6kh3+2d6ro1+d%+d20adv")

        assert upper._groups[0].terms == lower._groups[0].terms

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
        ("expression", "message"),
        [
            ("2d20adv", "need a single d20"),
            ("d12adv", "need a single d20"),
            ("d20advkh1", "can't be combined"),
            ("d20disdl1", "can't be combined"),
            ("d20advdis", "Only one advantage option"),
        ],
    )
    def test_advantage_needs_a_single_d20_without_keep_or_drop(
        self, expression, message
    ):
        roll = BasicRoll()

        with pytest.raises(ValueError, match=message):
            roll.new_roll(expression)

    @pytest.mark.parametrize(
        ("expression", "message"),
        [
            ("3d6!!!", "Only one explode option"),
            ("3d6r1r2", "Only one reroll option"),
            ("4d6kh3dl1", "Only one keep/drop option"),
            ("4d6kh1kl1", "Only one keep/drop option"),
            ("6d10>=8<3", "Only one success option"),
        ],
    )
    def test_each_option_may_appear_once_per_term(self, expression, message):
        roll = BasicRoll()

        with pytest.raises(ValueError, match=message):
            roll.new_roll(expression)

    def test_advantage_counts_as_two_dice_toward_the_cap(self):
        roll = BasicRoll()

        with pytest.raises(ValueError, match="101 dice in total"):
            roll.new_roll("99d6+d20ADV")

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


class TestSort:
    @pytest.mark.parametrize(
        ("expression", "sort"), [("3d6s", "asc"), ("3d6SD", "desc")]
    )
    def test_records_the_direction_and_leaves_the_rolls_as_rolled(
        self, monkeypatch, expression, sort
    ):
        patch_dice(monkeypatch, [4, 6, 1])
        roll = BasicRoll()
        roll.new_roll(expression)
        term = roll.roll().groups[0].terms[0]

        assert term.sort == sort
        assert term.rolls == [4, 6, 1]

    @pytest.mark.parametrize(
        ("expression", "sort", "keep_high"),
        [("4d6sdl1", "asc", True), ("4d6sdh1", "asc", False)],
    )
    def test_s_followed_by_a_drop_is_not_read_as_sd(self, expression, sort, keep_high):
        roll = BasicRoll()
        roll.new_roll(expression)

        term = roll._groups[0].terms[0]
        assert (term.sort, term.keep_high, term.keep_count) == (sort, keep_high, 3)

    @pytest.mark.parametrize(
        ("expression", "message"),
        [
            ("4d6ssd", "Only one sort option"),
            ("d20advs", "can't be sorted"),
            ("d20sdis", "can't be sorted"),
        ],
    )
    def test_rejects_two_sorts_and_sorted_advantage(self, expression, message):
        with pytest.raises(ValueError, match=message):
            BasicRoll().new_roll(expression)


class TestVsTarget:
    def test_spacing_and_case_do_not_matter(self):
        roll = BasicRoll()
        roll.new_roll("1d20+5VS15")

        group = roll._groups[0]
        assert (group.expression, group.target) == ("1d20+5 vs 15", 15)
        assert group.modifier == 5

    def test_vs_directly_after_advantage_is_still_a_target(self):
        roll = BasicRoll()
        roll.new_roll("d20ADVvs15")

        group = roll._groups[0]
        assert (group.terms[0].advantage, group.target) == ("adv", 15)

    def test_each_group_has_its_own_optional_target(self):
        roll = BasicRoll()
        roll.new_roll("d20+5 vs 15, d20+2 vs 12, 1d8")

        assert [g.target for g in roll._groups] == [15, 12, None]

    def test_target_on_a_success_count(self, monkeypatch):
        patch_dice(monkeypatch, [9, 8, 2, 1, 1])
        roll = BasicRoll()
        roll.new_roll("5d10>=7 vs 3")

        group = roll.roll().groups[0]
        assert (group.total, group.target) == (2, 3)

    @pytest.mark.parametrize(
        ("expression", "message"),
        [
            ("d20 vs", "Missing the target"),
            ("d20 vs -5", "single whole number"),
            ("d20 vs 10 vs 12", "Only one vs target"),
            ("1d6, vs 10", "Nothing to roll before"),
        ],
    )
    def test_rejects_a_bad_target(self, expression, message):
        with pytest.raises(ValueError, match=message):
            BasicRoll().new_roll(expression)


class TestLenientParsing:
    """Sheet templates parse with `?` standing for a `${ref}` not known yet."""

    @pytest.mark.parametrize(
        "expression",
        [
            "1d6dl?",
            "d6kh?",
            "d6r?",
            "6d10>=?",
            "?d6",
            "1d?",
            "1d20+?",
            "?",
            "?d20adv",
            "1d20 vs ?",
        ],
    )
    def test_unknown_numbers_skip_the_checks_that_need_their_value(self, expression):
        BasicRoll().new_roll(expression, lenient=True)

    @pytest.mark.parametrize(
        ("expression", "message"),
        [
            ("?d6!!!", "Only one explode option"),
            ("4d6kh5", "Can't keep 5 of 4"),
        ],
    )
    def test_literal_problems_are_still_rejected(self, expression, message):
        with pytest.raises(ValueError, match=message):
            BasicRoll().new_roll(expression, lenient=True)

    def test_an_unknown_marker_is_rejected_when_not_lenient(self):
        with pytest.raises(ValueError, match="Invalid dice expression"):
            BasicRoll().new_roll("1d6dl?")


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

    @pytest.mark.parametrize("expression", ["4d6kh3", "4d6dl1"])
    def test_keep_highest_and_drop_lowest_drop_the_lowest_roll(
        self, monkeypatch, expression
    ):
        patch_dice(monkeypatch, [6, 2, 5, 1])
        roll = BasicRoll()
        roll.new_roll(expression)
        result = roll.roll()

        term = result.groups[0].terms[0]
        assert term.rolls == [6, 2, 5, 1]
        assert term.dropped == [3]  # index of the single lowest roll (1)
        assert term.subtotal == 13  # 6 + 2 + 5

    def test_keep_lowest_drops_highest_rolls(self, monkeypatch):
        patch_dice(monkeypatch, [6, 2, 5, 1])
        roll = BasicRoll()
        roll.new_roll("4d6kl2")
        result = roll.roll()

        term = result.groups[0].terms[0]
        assert sorted(term.dropped) == [0, 2]  # the 6 and the 5
        assert term.subtotal == 3  # 2 + 1

    def test_drop_highest_removes_the_top_dice(self, monkeypatch):
        patch_dice(monkeypatch, [6, 2, 5, 1])
        roll = BasicRoll()
        roll.new_roll("4d6dh1")

        assert roll.roll().groups[0].terms[0].subtotal == 8  # 2 + 5 + 1

    def test_a_tie_drops_the_earlier_index(self, monkeypatch):
        patch_dice(monkeypatch, [3, 3, 1])
        roll = BasicRoll()
        roll.new_roll("3d6kl2")

        assert roll.roll().groups[0].terms[0].dropped == [0]

    def test_advantage_keeps_the_higher_of_two_d20(self, monkeypatch):
        patch_dice(monkeypatch, [7, 15])
        roll = BasicRoll()
        roll.new_roll("d20adv+5")
        result = roll.roll()

        term = result.groups[0].terms[0]
        assert term.rolls == [7, 15]
        assert term.dropped == [0]
        assert result.total == 20

    def test_disadvantage_keeps_the_lower_of_two_d20(self, monkeypatch):
        patch_dice(monkeypatch, [7, 15])
        roll = BasicRoll()
        roll.new_roll("d20dis+5")

        assert roll.roll().total == 12

    def test_advantage_rerolls_each_die_independently(self, monkeypatch):
        patch_dice(monkeypatch, [1, 12, 15])
        roll = BasicRoll()
        roll.new_roll("d20advr1")
        result = roll.roll()

        term = result.groups[0].terms[0]
        assert term.rolls == [12, 15]
        assert term.rerolled == [[1], []]
        assert result.total == 15

    def test_negative_dice_term_subtracts(self, monkeypatch):
        patch_dice(monkeypatch, [15, 4])
        roll = BasicRoll()
        roll.new_roll("1d20-1d4")

        assert roll.roll().groups[0].total == 11

    def test_negative_sign_applies_to_a_success_count(self, monkeypatch):
        patch_dice(monkeypatch, [10, 9, 2])
        roll = BasicRoll()
        roll.new_roll("-3d10>=8")

        assert roll.roll().total == -2

    def test_explode_chains_only_the_flagged_term(self, monkeypatch):
        patch_dice(monkeypatch, [6, 6, 2, 8])
        roll = BasicRoll()
        roll.new_roll("1d6!+1d8")
        result = roll.roll()

        first, second = result.groups[0].terms
        assert first.rolls == [[6, 6, 2]]
        assert first.subtotal == 14
        assert second.rolls == [8]  # a max roll, but this term doesn't explode

    def test_a_roll_reaching_exactly_the_cap_passes_and_one_more_die_fails(
        self, monkeypatch
    ):
        # The string's own die counts as 1, so 499 extra dice make 500.
        patch_dice(monkeypatch, [6] * 499 + [3])
        roll = BasicRoll()
        roll.new_roll("1d6!")
        assert roll.roll().total == 499 * 6 + 3

        patch_dice(monkeypatch, [6] * 500 + [3])
        roll.new_roll("1d6!")
        with pytest.raises(ValueError, match=f"exploded past {MAX_ROLLED_DICE} dice"):
            roll.roll()

    def test_the_cap_is_shared_across_terms_and_groups(self, monkeypatch):
        # Each chain alone fits (300 and 199 extra dice) but together they don't.
        patch_dice(monkeypatch, [6] * 300 + [3] + [6] * 199 + [3])
        roll = BasicRoll()
        roll.new_roll("1d6!,1d6!")

        with pytest.raises(ValueError, match="exploded past"):
            roll.roll()

    def test_reroll_never_keeps_a_matching_value_and_records_the_replaced(
        self, monkeypatch
    ):
        patch_dice(monkeypatch, [1, 1, 4, 3])
        roll = BasicRoll()
        roll.new_roll("2d6r1")
        term = roll.roll().groups[0].terms[0]

        assert term.rolls == [4, 3]
        assert term.rerolled == [[1, 1], []]
        assert term.subtotal == 7

    def test_reroll_once_keeps_the_second_value_even_if_it_matches(self, monkeypatch):
        patch_dice(monkeypatch, [1, 1])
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
        patch_dice(monkeypatch, [1, 6, 2])
        roll = BasicRoll()
        roll.new_roll("1d6r1!")
        term = roll.roll().groups[0].terms[0]

        assert term.rerolled == [[1]]
        assert term.rolls == [[6, 2]]

    def test_success_count_is_the_subtotal(self, monkeypatch):
        patch_dice(monkeypatch, [10, 8, 7, 3, 9, 1])
        roll = BasicRoll()
        roll.new_roll("6d10>=8+1")
        result = roll.roll()

        term = result.groups[0].terms[0]
        assert term.hits == [0, 1, 4]
        assert term.successes == 3
        assert result.total == 4

    def test_success_count_ignores_dropped_dice(self, monkeypatch):
        patch_dice(monkeypatch, [10, 9, 2, 1])
        roll = BasicRoll()
        roll.new_roll("4d10kl2>=8")
        term = roll.roll().groups[0].terms[0]

        assert term.successes == 0

    def test_success_target_compares_against_a_compounded_chain_total(
        self, monkeypatch
    ):
        patch_dice(monkeypatch, [6, 6, 2, 3])
        roll = BasicRoll()
        roll.new_roll("2d6!!>=8")
        term = roll.roll().groups[0].terms[0]

        assert term.rolls == [[6, 6, 2], 3]
        assert term.hits == [0]  # 6 + 6 + 2 = 14 meets 8; the 3 doesn't
        assert term.chain_hits == [[], []]
        assert term.successes == 1

    def test_each_die_of_an_exploded_chain_counts_its_own_success(self, monkeypatch):
        patch_dice(monkeypatch, [6, 6, 2, 5, 1])
        roll = BasicRoll()
        roll.new_roll("3d6!>=5")
        term = roll.roll().groups[0].terms[0]

        assert term.rolls == [[6, 6, 2], 5, 1]
        assert term.chain_hits == [[0, 1], [], []]
        assert term.hits == [0, 1]
        assert (term.successes, term.subtotal) == (3, 3)

    def test_a_chain_with_no_succeeding_die_is_not_a_hit(self, monkeypatch):
        patch_dice(monkeypatch, [6, 2])
        roll = BasicRoll()
        roll.new_roll("1d6!>=7")
        term = roll.roll().groups[0].terms[0]

        assert term.chain_hits == [[]]
        assert (term.hits, term.successes) == ([], 0)

    def test_a_dropped_explode_chain_counts_nothing(self, monkeypatch):
        patch_dice(monkeypatch, [6, 6, 2, 5])
        roll = BasicRoll()
        roll.new_roll("2d6!kl1>=5")
        term = roll.roll().groups[0].terms[0]

        assert term.dropped == [0]
        assert term.chain_hits == [[], []]
        assert (term.hits, term.successes) == ([1], 1)

    @pytest.mark.parametrize(
        ("target", "hits"),
        [("=5", [1]), ("<5", [0, 2]), ("<=5", [0, 1, 2]), (">5", [3]), (">=6", [3])],
    )
    def test_success_comparators(self, monkeypatch, target, hits):
        patch_dice(monkeypatch, [2, 5, 4, 6])
        roll = BasicRoll()
        roll.new_roll(f"4d6{target}")

        assert roll.roll().groups[0].terms[0].hits == hits
