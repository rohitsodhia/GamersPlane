import re

import pytest

from app.exceptions import ValidationError
from app.sheet_templates.defaults import default_template_layout
from app.sheet_templates.layout_validation import (
    validate_publishable_layout,
    validate_template_layout,
)


def _layout(*elements):
    return {"schema_version": 1, "elements": list(elements)}


NAME = {"type": "input", "name": "name"}
NOTES = {"type": "textarea", "name": "notes"}


class TestValidatePublishableLayout:
    def test_accepts_the_default_layout(self):
        validate_publishable_layout(default_template_layout())

    @pytest.mark.parametrize("container", ["section", "group", "list", "collapsible"])
    def test_accepts_required_fields_inside_value_transparent_containers(
        self, container
    ):
        validate_publishable_layout(
            _layout(
                {
                    "type": container,
                    "content": [NAME, {"type": "group", "content": [NOTES]}],
                }
            )
        )

    def test_still_runs_the_shape_check(self):
        with pytest.raises(ValidationError, match="unknown type"):
            validate_publishable_layout(_layout(NAME, NOTES, {"type": "bogus"}))

    @pytest.mark.parametrize(
        "elements, missing",
        [([NOTES], "name"), ([NAME], "notes")],
        ids=["no-name", "no-notes"],
    )
    def test_rejects_a_missing_required_field(self, elements, missing):
        with pytest.raises(ValidationError, match=f"named '{missing}'"):
            validate_publishable_layout(_layout(*elements))

    @pytest.mark.parametrize(
        "elements",
        [
            [{"type": "textarea", "name": "name"}, NOTES],
            [NAME, {"type": "input", "name": "notes"}],
        ],
        ids=["name-wrong-type", "notes-wrong-type"],
    )
    def test_rejects_a_required_field_of_the_wrong_type(self, elements):
        with pytest.raises(ValidationError, match="must be a"):
            validate_publishable_layout(_layout(*elements))

    @pytest.mark.parametrize(
        "elements, duplicated",
        [
            ([NAME, NAME, NOTES], "name"),
            ([NAME, NOTES, {"type": "section", "content": [NOTES]}], "notes"),
        ],
        ids=["flat", "nested"],
    )
    def test_rejects_a_duplicate_required_field(self, elements, duplicated):
        with pytest.raises(ValidationError, match=f"more than one '{duplicated}'"):
            validate_publishable_layout(_layout(*elements))

    @pytest.mark.parametrize(
        "container",
        [
            {"type": "repeater", "name": "rows", "content": [NAME]},
            {
                "type": "grid",
                "name": "rows",
                "content": [{"type": "grid_row", "key": "k", "content": [NAME]}],
            },
            {"type": "template_grid", "name": "rows", "items": [], "template": [NAME]},
            {"type": "loop", "name": "rows", "content": [NAME]},
        ],
        ids=["repeater", "grid", "template-grid", "loop"],
    )
    def test_ignores_required_fields_inside_per_row_or_repeating_containers(
        self, container
    ):
        with pytest.raises(ValidationError, match="named 'name'"):
            validate_publishable_layout(_layout(container, NOTES))


def _input(name):
    return {"type": "input", "name": name}


def _keyed_grid(key):
    return {
        "type": "grid",
        "name": "levels",
        "content": [{"type": "grid_row", "key": key, "content": []}],
    }


class TestPublishableNames:
    @pytest.mark.parametrize(
        "element, path",
        [
            (_input("hit-points"), r"elements\[2\]\.name"),
            (_input("2d"), r"elements\[2\]\.name"),
            (_input("true"), r"elements\[2\]\.name"),
            (
                {"type": "repeater", "name": "r", "header": [_input("a b")]},
                r"elements\[2\]\.header\[0\]\.name",
            ),
            (_keyed_grid("a.b"), r"elements\[2\]\.content\[0\]\.key"),
            (
                {
                    "type": "template_grid",
                    "name": "stats",
                    "items": [{"key": "a-b", "label": "A"}],
                    "template": [],
                },
                r"elements\[2\]\.items\[0\]\.key",
            ),
            (
                {"type": "loop", "items": [{"max-hp": 1}], "content": []},
                r"elements\[2\]\.items\[0\]",
            ),
        ],
        ids=[
            "hyphen",
            "leading-digit",
            "reserved",
            "nested-header",
            "grid-row-key",
            "item-key",
            "loop-item-key",
        ],
    )
    def test_rejects_a_bad_name_or_key(self, element, path):
        with pytest.raises(ValidationError, match=f"Invalid (name|key) .* at {path}:"):
            validate_publishable_layout(_layout(NAME, NOTES, element))

    def test_accepts_a_row_key_that_starts_with_a_digit(self):
        validate_publishable_layout(_layout(NAME, NOTES, _keyed_grid("1")))

    def test_a_draft_may_still_hold_a_bad_name(self):
        validate_template_layout(_layout(_input("hit-points")))


class TestValidateTemplateLayoutAccepts:
    def test_accepts_deeply_nested_containers_and_child_array_keys(self):
        layout = {
            "schema_version": 1,
            "classes": {"bubble": {"width": "30px"}},
            "elements": [
                {
                    "type": "section",
                    "content": [
                        {
                            "type": "template_grid",
                            "name": "stats",
                            "header": [{"type": "text", "text": "Score"}],
                            "template": [{"type": "input", "name": "score"}],
                        },
                        {
                            "type": "repeater",
                            "name": "skills",
                            "header": [{"type": "text", "text": "Skill"}],
                            "content": [{"type": "input", "name": "skill"}],
                        },
                    ],
                }
            ],
        }

        validate_template_layout(layout)

    def test_ignores_non_element_array_keys(self):
        # `items` (loop entries) and `values` (select options) are not element
        # arrays -- their bare-object entries must not be walked as nodes.
        layout = {
            "schema_version": 1,
            "elements": [
                {
                    "type": "select",
                    "name": "size",
                    "values": [{"value": "s", "label": "Small"}],
                },
                {
                    "type": "loop",
                    "items": [{"label": "a"}, {"label": "b"}],
                    "content": [{"type": "text", "text": "x"}],
                },
                {
                    "type": "template_grid",
                    "name": "stats",
                    "items": [{"key": "a", "label": "A"}],
                    "template": [],
                },
            ],
        }

        validate_template_layout(layout)


class TestValidateTemplateLayoutRejects:
    def test_rejects_a_non_object_layout(self):
        with pytest.raises(ValidationError):
            validate_template_layout([{"type": "section"}])

    @pytest.mark.parametrize(
        "layout",
        [{"elements": []}, {"schema_version": 2, "elements": []}],
        ids=["missing", "unsupported"],
    )
    def test_rejects_a_bad_version(self, layout):
        with pytest.raises(ValidationError, match="version"):
            validate_template_layout(layout)

    def test_rejects_elements_that_is_not_an_array(self):
        with pytest.raises(ValidationError, match="elements"):
            validate_template_layout({"schema_version": 1, "elements": {}})

    def test_rejects_classes_that_is_not_an_object(self):
        with pytest.raises(ValidationError, match="classes"):
            validate_template_layout(
                {"schema_version": 1, "classes": [], "elements": []}
            )

    def test_rejects_an_element_that_is_not_an_object(self):
        with pytest.raises(ValidationError, match=r"elements\[0\]"):
            validate_template_layout({"schema_version": 1, "elements": ["header"]})

    @pytest.mark.parametrize(
        "node", [{"text": "hi"}, {"type": ""}], ids=["absent", "empty-string"]
    )
    def test_rejects_an_element_without_a_usable_type(self, node):
        with pytest.raises(ValidationError, match="missing a 'type'"):
            validate_template_layout({"schema_version": 1, "elements": [node]})

    def test_rejects_a_nested_unknown_type_with_its_path(self):
        layout = {
            "schema_version": 1,
            "elements": [
                {"type": "section", "content": [{"type": "bogus"}]},
            ],
        }

        with pytest.raises(
            ValidationError,
            match=r"elements\[0\]\.content\[0\] has unknown type 'bogus'",
        ):
            validate_template_layout(layout)

    def test_rejects_a_child_array_key_that_is_not_an_array(self):
        layout = {
            "schema_version": 1,
            "elements": [{"type": "section", "content": {"type": "header"}}],
        }

        with pytest.raises(ValidationError, match="content must be an array"):
            validate_template_layout(layout)

    def test_rejects_elements_nested_past_the_limit(self):
        node = {"type": "section", "content": []}
        root = node
        for _ in range(70):
            child = {"type": "section", "content": []}
            node["content"].append(child)
            node = child

        with pytest.raises(ValidationError, match="nests too deeply"):
            validate_template_layout({"schema_version": 1, "elements": [root]})

    @pytest.mark.parametrize(
        "node, match",
        [
            ({"type": "grid", "name": "g", "items": []}, "'items' at .* a 'grid'"),
            (
                {"type": "grid", "name": "g", "template": []},
                "'template' at .* a 'grid'",
            ),
            (
                {"type": "template_grid", "name": "g", "content": []},
                "'content' at .* a 'template_grid'",
            ),
            ({"type": "grid", "name": "g", "header": []}, "'header' at .* a 'grid'"),
            ({"type": "grid", "name": "g", "row": []}, "old grid shape"),
        ],
        ids=[
            "grid-items",
            "grid-template",
            "template-grid-content",
            "grid-header",
            "old-row-key",
        ],
    )
    def test_rejects_the_other_grid_types_keys(self, node, match):
        with pytest.raises(ValidationError, match=match):
            validate_template_layout({"schema_version": 1, "elements": [node]})


def _grid(*rows):
    return {"type": "grid", "name": "g", "content": list(rows)}


def _grid_row(key):
    return {"type": "grid_row", "key": key, "content": []}


class TestValidateGridRowKeys:
    @pytest.mark.parametrize(
        "row",
        [{"type": "grid_row", "content": []}, _grid_row(3), _grid_row("  ")],
        ids=["missing", "non-string", "blank"],
    )
    def test_rejects_a_row_without_a_usable_key(self, row):
        layout = _layout(_grid({"type": "grid_header", "content": []}, row))
        with pytest.raises(
            ValidationError,
            match=r"grid_row at elements\[0\]\.content\[1\] needs a 'key'",
        ):
            validate_template_layout(layout)

    def test_rejects_a_key_repeated_within_one_grid(self):
        layout = _layout(_grid(_grid_row("fort"), _grid_row("ref"), _grid_row("fort")))
        with pytest.raises(
            ValidationError,
            match=r"grid_row at elements\[0\]\.content\[2\]: key 'fort' is already "
            r"used by another row of this grid at elements\[0\]\.content\[0\]",
        ):
            validate_template_layout(layout)

    def test_accepts_distinct_keys_and_the_same_key_in_different_grids(self):
        validate_template_layout(
            _layout(
                _grid(_grid_row("fort"), _grid_row("ref")),
                _grid(_grid_row("fort")),
            )
        )


def _row(*children):
    return _layout(
        {"type": "section", "orient_children": "horizontal", "content": list(children)}
    )


def _sized(**keys):
    return {"type": "section", "content": [], **keys}


class TestValidateSectionSizing:
    @pytest.mark.parametrize("width", ["12rem", "200px", "1.5em", "0", " 8rem "])
    def test_accepts_a_length_width(self, width):
        validate_template_layout(_row(_sized(width=width)))

    @pytest.mark.parametrize(
        "width",
        ["1fr", "50%", "-1rem", 3, None],
        ids=["fr", "percent", "negative", "number", "null"],
    )
    def test_rejects_a_bad_width(self, width):
        with pytest.raises(ValidationError, match=r"elements\[0\].content\[0\].width"):
            validate_template_layout(_row(_sized(width=width)))

    @pytest.mark.parametrize("grow", [0, 1, 2.5])
    def test_accepts_a_non_negative_grow(self, grow):
        validate_template_layout(_row(_sized(grow=grow)))

    @pytest.mark.parametrize(
        "grow",
        [-1, "2", True, None],
        ids=["negative", "string", "boolean", "null"],
    )
    def test_rejects_a_bad_grow(self, grow):
        with pytest.raises(ValidationError, match=r"elements\[0\].content\[0\].grow"):
            validate_template_layout(_row(_sized(grow=grow)))


class TestValidateOrientChildren:
    @pytest.mark.parametrize("value", ["horizontal", "vertical"])
    def test_accepts_each_value_on_a_section(self, value):
        validate_template_layout(
            _layout({"type": "section", "content": [], "orient_children": value})
        )

    @pytest.mark.parametrize("value", ["diagonal", None])
    def test_rejects_a_value_outside_the_set(self, value):
        with pytest.raises(
            ValidationError, match=r"elements\[0\]\.orient_children.*one of"
        ):
            validate_template_layout(
                _layout({"type": "section", "content": [], "orient_children": value})
            )

    def test_rejects_the_key_on_other_types(self):
        with pytest.raises(ValidationError, match="isn't allowed on a 'group'"):
            validate_template_layout(
                _layout(
                    {"type": "group", "content": [], "orient_children": "horizontal"}
                )
            )


class TestValidateSize:
    @pytest.mark.parametrize("size", ["xs", "sm", "md", "lg", "full"])
    def test_accepts_each_token_on_the_sized_types(self, size):
        validate_template_layout(
            _layout(
                {"type": "input", "name": "a", "size": size},
                {"type": "select", "name": "b", "values": ["x"], "size": size},
                {"type": "text", "name": "c", "formula": 1, "size": size},
            )
        )

    @pytest.mark.parametrize("size", ["huge", None])
    def test_rejects_a_value_outside_the_set(self, size):
        with pytest.raises(ValidationError, match=r"elements\[0\]\.size.*one of"):
            validate_template_layout(
                _layout({"type": "input", "name": "a", "size": size})
            )

    def test_rejects_size_on_other_types(self):
        with pytest.raises(ValidationError, match="isn't allowed on a 'checkbox'"):
            validate_template_layout(
                _layout({"type": "checkbox", "name": "a", "size": "xs"})
            )

    def test_rejects_size_on_a_literal_text(self):
        with pytest.raises(ValidationError, match="only allowed on a computed text"):
            validate_template_layout(
                _layout({"type": "text", "text": "hi", "size": "xs"})
            )


class TestValidateValueType:
    def test_accepts_both_types_and_negatives(self):
        validate_template_layout(
            _layout(
                {
                    "type": "input",
                    "name": "a",
                    "value_type": "int",
                    "allow_negative": True,
                },
                {"type": "input", "name": "b", "value_type": "text"},
            )
        )

    def test_rejects_an_unknown_type(self):
        with pytest.raises(ValidationError, match="'value_type'.* must be one of"):
            validate_template_layout(
                _layout({"type": "input", "name": "x", "value_type": "decimal"})
            )

    def test_rejects_a_non_boolean_allow_negative(self):
        with pytest.raises(ValidationError, match="'allow_negative'.* boolean"):
            validate_template_layout(
                _layout({"type": "input", "name": "x", "allow_negative": "yes"})
            )

    @pytest.mark.parametrize(
        "key, value", [("value_type", "int"), ("allow_negative", True)]
    )
    def test_rejects_the_keys_on_other_types(self, key, value):
        with pytest.raises(ValidationError, match="isn't allowed on a 'textarea'"):
            validate_template_layout(
                _layout({"type": "textarea", "name": "x", key: value})
            )


class TestValidateAutocomplete:
    @pytest.mark.parametrize("key", ["s", "class_features_2", "a" * 30])
    def test_accepts_a_list_key_on_a_text_input(self, key):
        validate_template_layout(
            _layout(
                {
                    "type": "input",
                    "name": "x",
                    "value_type": "text",
                    "autocomplete": key,
                }
            )
        )

    @pytest.mark.parametrize(
        "key",
        ["", 1, "Skills", "2nd", "a-b", "a" * 31],
        ids=[
            "empty",
            "number",
            "uppercase",
            "leading-digit",
            "hyphen",
            "too-long",
        ],
    )
    def test_rejects_a_bad_list_key(self, key):
        with pytest.raises(ValidationError, match="must be a list key"):
            validate_template_layout(
                _layout({"type": "input", "name": "x", "autocomplete": key})
            )

    def test_rejects_it_on_other_types(self):
        with pytest.raises(ValidationError, match="isn't allowed on a 'textarea'"):
            validate_template_layout(
                _layout({"type": "textarea", "name": "x", "autocomplete": "skills"})
            )

    def test_rejects_it_on_a_whole_number_input(self):
        with pytest.raises(ValidationError, match="whole number input"):
            validate_template_layout(
                _layout(
                    {
                        "type": "input",
                        "name": "x",
                        "value_type": "int",
                        "autocomplete": "skills",
                    }
                )
            )


class TestValidateInputFormat:
    @pytest.mark.parametrize("value", ["number", "signed"])
    def test_accepts_each_format(self, value):
        validate_template_layout(
            _layout({"type": "input", "name": "x", "format": value})
        )

    def test_rejects_any_other_value(self):
        with pytest.raises(ValidationError, match="'format'.* must be one of"):
            validate_template_layout(
                _layout({"type": "input", "name": "x", "format": "text"})
            )

    def test_leaves_a_computed_text_format_alone(self):
        validate_template_layout(
            _layout({"type": "text", "name": "x", "formula": 1, "format": "text"})
        )


class TestValidateLive:
    @pytest.mark.parametrize("node_type", ["input", "textarea", "select", "checkbox"])
    def test_accepts_live_on_value_controls(self, node_type):
        validate_template_layout(
            _layout({"type": node_type, "name": "x", "values": ["a"], "live": True})
        )

    def test_accepts_an_explicit_false_even_where_true_is_rejected(self):
        validate_template_layout(
            _layout({"type": "textarea", "name": "x", "richtext": True, "live": False})
        )

    def test_rejects_live_on_other_types(self):
        with pytest.raises(ValidationError, match="isn't allowed on a 'text'"):
            validate_template_layout(
                _layout({"type": "text", "content": [], "live": True})
            )

    def test_rejects_a_non_boolean(self):
        with pytest.raises(ValidationError, match="'live'.* must be a boolean"):
            validate_template_layout(
                _layout({"type": "input", "name": "x", "live": "yes"})
            )

    def test_rejects_live_on_a_richtext_textarea(self):
        with pytest.raises(ValidationError, match="richtext"):
            validate_template_layout(
                _layout(
                    {"type": "textarea", "name": "x", "richtext": True, "live": True}
                )
            )


def _roll_layout(roll, node_type="text"):
    return _layout({"type": node_type, "text": "Athletics", "roll": roll})


class TestValidateRoll:
    @pytest.mark.parametrize("node_type", ["text", "label", "group"])
    def test_accepts_a_roll_on_rollable_types(self, node_type):
        node = {"type": node_type, "roll": {"dice": "1d20"}}
        if node_type == "group":
            node["content"] = []
        validate_template_layout(_layout(node))

    def test_accepts_a_full_roll(self):
        validate_template_layout(
            _roll_layout(
                {
                    "dice": "1d20+${str_mod}+${$row.prof}, ${n}d6",
                    "reason": "Check ${name}",
                    "advantage": True,
                    "mode": "add",
                    "icon": {"x": "end", "y": "start"},
                }
            )
        )

    @pytest.mark.parametrize(
        "roll",
        [
            {"dice": "1d${die}"},
            {"dice": "${a}d${b}kh${c}"},
            {"dice": "1d20adv+${m}"},
            {"dice": "${n}d10>=8"},
            # A ref's value is unknown at publish time, so value-dependent rules wait.
            {"dice": "1d6dl${n}"},
            {"dice": "d6r${x}"},
            {"dice": "${n}d20adv"},
            {"dice": "1d20+-${m}"},
            {"dice": "1d20 + ${m}"},
            {"dice": "1d20+${stats.$(pick).mod}"},
            {"dice": "1d8,1d6"},
            # Advantage only needs one d20 term somewhere in the expression.
            {"dice": "${a}d6,1d20", "advantage": True},
            {"dice": "1d20 vs ${dc}", "advantage": True},
        ],
    )
    def test_accepts_dice_templates_whose_shape_is_valid(self, roll):
        validate_template_layout(_roll_layout(roll))

    def test_rejects_a_roll_on_another_type(self):
        with pytest.raises(ValidationError, match="isn't allowed on a 'input'"):
            validate_template_layout(
                _layout({"type": "input", "name": "x", "roll": {"dice": "1d20"}})
            )

    def test_label_roll_is_allowed_only_on_a_template_grid(self):
        grid = {
            "type": "template_grid",
            "name": "abilities",
            "items": [{"key": "str", "label": "Strength"}],
            "template": [{"type": "input", "name": "mod"}],
            "label_roll": {"dice": "1d20+${$row.mod}"},
        }
        validate_template_layout(_layout(grid))

    def test_label_roll_is_rejected_on_other_types(self):
        node = {"type": "grid", "name": "abilities", "label_roll": {"dice": "1d20"}}

        with pytest.raises(ValidationError, match="'label_roll'.*only template_grid"):
            validate_template_layout(_layout(node))

    def test_label_roll_is_validated_like_a_roll(self):
        grid = {
            "type": "template_grid",
            "name": "abilities",
            "items": [],
            "template": [],
            "label_roll": {"dice": "0d6"},
        }
        with pytest.raises(ValidationError, match="Invalid dice count: 0"):
            validate_template_layout(_layout(grid))

    @pytest.mark.parametrize(
        ("roll", "match"),
        [
            ("1d20", "must be an object"),
            ({}, "'roll.dice'.* must be a string"),
            ({"dice": "1d20", "modifier": "+3"}, "unknown key 'modifier'"),
            ({"dice": "1d${x"}, "unterminated"),
            ({"dice": "1d20+${a}x"}, "may only contain digits"),
            ({"dice": ""}, "Nothing to roll"),
            ({"dice": "${n}d6!!!"}, "Only one explode option"),
            ({"dice": "1d20", "reason": ["x"]}, "'roll.reason'.* must be a string"),
            ({"dice": "1d20", "reason": "oops ${x"}, "'roll.reason'.* unterminated"),
            ({"dice": "1d20", "advantage": "yes"}, "must be a boolean"),
            ({"dice": "1d8", "advantage": True}, "needs a single d20"),
            ({"dice": "${n}d20", "advantage": True}, "needs a single d20"),
            ({"dice": "1d20", "mode": "append"}, "'new' or 'add'"),
            ({"dice": "1d20", "mode": []}, "'new' or 'add'"),
            ({"dice": "1d20", "icon": {"y": {}}}, "start, middle or end"),
            ({"dice": "1d20", "icon": "start"}, "must be an object"),
            ({"dice": "1d20", "icon": {"x": "left"}}, "start, middle or end"),
            ({"dice": "1d20", "icon": {"z": "start"}}, "unknown key 'z'"),
            (
                {"dice": "1d20", "icon": {"x": "middle", "y": "middle"}},
                "middle/middle",
            ),
            ({"dice": "1d20", "icon": {"x": "middle"}}, "middle/middle"),
        ],
    )
    def test_rejects_a_malformed_roll(self, roll, match):
        with pytest.raises(ValidationError, match=match):
            validate_template_layout(_roll_layout(roll))


class TestPublishableValueFields:
    @pytest.mark.parametrize(
        ("element", "what"),
        [
            ({"type": "input"}, "input"),
            ({"type": "repeater", "content": []}, "repeater"),
            ({"type": "text", "formula": 1}, "computed text"),
        ],
    )
    def test_needs_a_name_to_publish_but_not_to_save(self, element, what):
        layout = _layout(NAME, NOTES, element)

        validate_template_layout(layout)
        with pytest.raises(
            ValidationError, match=rf"{what} at elements\[2\] needs a 'name'"
        ):
            validate_publishable_layout(layout)

    @pytest.mark.parametrize(
        "select",
        [
            {"type": "select", "name": "s"},
            {"type": "select", "name": "s", "values": None},
        ],
        ids=["missing", "null"],
    )
    def test_a_select_needs_values_to_publish_but_not_to_save(self, select):
        layout = _layout(
            NAME, NOTES, {"type": "repeater", "name": "r", "content": [select]}
        )

        validate_template_layout(layout)
        with pytest.raises(
            ValidationError,
            match=r"select at elements\[2\]\.content\[0\] needs 'values'",
        ):
            validate_publishable_layout(layout)

    def test_literal_text_needs_no_name(self):
        validate_publishable_layout(
            _layout(NAME, NOTES, {"type": "text", "text": "hi"})
        )

    @pytest.mark.parametrize(
        ("items", "message"),
        [
            ([{"label": "A"}], r"items\[0\] needs a 'key'"),
            ([{"key": " "}], r"items\[0\] needs a 'key'"),
            (
                [{"key": "a"}, {"key": "a"}],
                r"items\[1\]: key 'a' is already used .*items\[0\]",
            ),
        ],
        ids=["missing", "blank", "repeated"],
    )
    def test_template_grid_items_need_their_own_key_to_publish(self, items, message):
        layout = _layout(
            NAME,
            NOTES,
            {"type": "template_grid", "name": "g", "items": items, "template": []},
        )

        validate_template_layout(layout)
        with pytest.raises(ValidationError, match=message):
            validate_publishable_layout(layout)


class TestPublishableUniqueNames:
    @pytest.mark.parametrize(
        ("element", "first", "second"),
        [
            (
                {"type": "section", "content": [_input("hp"), _input("hp")]},
                r"elements\[2\]\.content\[0\]",
                r"elements\[2\]\.content\[1\]",
            ),
            (
                {
                    "type": "repeater",
                    "name": "hp",
                    "header": [_input("hp")],
                    "content": [],
                },
                r"elements\[2\]",
                r"elements\[2\]\.header\[0\]",
            ),
            (
                {
                    "type": "grid",
                    "name": "g",
                    "content": [
                        {
                            "type": "grid_row",
                            "key": "x",
                            "content": [_input("hp"), _input("hp")],
                        }
                    ],
                },
                r"elements\[2\]\.content\[0\]\.content\[0\]",
                r"elements\[2\]\.content\[0\]\.content\[1\]",
            ),
            (
                {
                    "type": "grid",
                    "name": "hp",
                    "content": [{"type": "grid_header", "content": [_input("hp")]}],
                },
                r"elements\[2\]",
                r"elements\[2\]\.content\[0\]\.content\[0\]",
            ),
            (
                {
                    "type": "template_grid",
                    "name": "g",
                    "items": [],
                    "template": [_input("hp"), _input("hp")],
                },
                r"elements\[2\]\.template\[0\]",
                r"elements\[2\]\.template\[1\]",
            ),
            (
                {
                    "type": "repeater",
                    "name": "r",
                    "content": [_input("hp"), _input("hp")],
                },
                r"elements\[2\]\.content\[0\]",
                r"elements\[2\]\.content\[1\]",
            ),
            (
                {
                    "type": "template_grid",
                    "name": "hp",
                    "items": [],
                    "header": [_input("hp")],
                    "template": [],
                },
                r"elements\[2\]",
                r"elements\[2\]\.header\[0\]",
            ),
        ],
        ids=[
            "transparent-container",
            "header",
            "row",
            "grid-header",
            "template",
            "repeater-row",
            "template-grid-header",
        ],
    )
    def test_rejects_a_repeated_name_in_one_scope(self, element, first, second):
        layout = _layout(NAME, NOTES, element)

        validate_template_layout(layout)
        with pytest.raises(
            ValidationError, match=rf"at {second}: name 'hp' is already .*at {first}$"
        ):
            validate_publishable_layout(layout)

    def test_accepts_one_name_in_separate_scopes(self):
        def repeater(name):
            return {"type": "repeater", "name": name, "content": [_input("hp")]}

        validate_publishable_layout(
            _layout(
                NAME,
                NOTES,
                _input("hp"),
                repeater("a"),
                repeater("b"),
                {"type": "collapsible", "name": "hp", "content": []},
            )
        )


class TestValidateShapes:
    @pytest.mark.parametrize(
        ("node", "key"),
        [
            ({"type": "input", "name": 5}, "name"),
            ({"type": "text", "text": {}}, "text"),
            ({"type": "input", "styles": "red"}, "styles"),
            ({"type": "input", "styles": {"width": True}}, "styles.width"),
            ({"type": "input", "style_when": {}}, "style_when"),
            ({"type": "input", "style_when": [{"styles": {}}]}, "style_when[0]"),
            (
                {"type": "input", "style_when": [{"when": 1, "styles": []}]},
                "style_when[0].styles",
            ),
            ({"type": "input", "class_when": []}, "class_when"),
            ({"type": "input", "col": True}, "col"),
            ({"type": "textarea", "richtext": "yes"}, "richtext"),
            ({"type": "grid", "columns": "1fr"}, "columns"),
            ({"type": "template_grid", "items": "a"}, "items"),
            ({"type": "loop", "items": [None]}, "items[0]"),
            ({"type": "template_grid", "items": [{"label": 1}]}, "items[0].label"),
            ({"type": "loop", "count": "3"}, "count"),
            ({"type": "select", "values": {}}, "values"),
            ({"type": "select", "values": [1]}, "values[0]"),
            ({"type": "select", "values": [{"value": "a"}]}, "values[0]"),
            ({"type": "button", "on_click": "add"}, "on_click"),
            ({"type": "button", "on_click": {"row": "clear"}}, "on_click"),
            ({"type": "button", "on_click": {"set": "a"}}, "on_click"),
            ({"type": "input", "default": {}}, "default"),
            ({"type": "textarea", "default": {"a": 1}}, "default"),
        ],
    )
    def test_rejects_a_value_of_the_wrong_type_on_save(self, node, key):
        with pytest.raises(ValidationError, match=re.escape(f"elements[0].{key} ")):
            validate_template_layout(_layout(node))

    @pytest.mark.parametrize(
        "node",
        [
            {"type": "select", "name": "", "values": []},
            {"type": "select", "values": ["", {"value": "", "label": ""}]},
            {"type": "template_grid", "items": [{}], "template": []},
            {"type": "input", "default": None, "class": None, "unknown": {}},
            {"type": "input", "default": 0, "styles": {"width": None, "bogus": 1}},
            {"type": "textarea", "default": {"type": "doc", "content": []}},
            {"type": "button", "on_click": {"set": "", "to": 0}},
            {"type": "loop", "count": {"ref": "a"}},
        ],
    )
    def test_accepts_unfinished_and_unknown_values(self, node):
        validate_template_layout(_layout(node))

    def test_checks_the_top_level_classes(self):
        layout = {**_layout(), "classes": {"bubble": "red"}}

        with pytest.raises(ValidationError, match=r"classes\.bubble must be an object"):
            validate_template_layout(layout)


def _nested(levels):
    value = []
    for _ in range(levels - 1):
        value = [value]
    return value


class TestValidateJson:
    def test_limits_how_deeply_any_value_nests(self):
        # The layout object is itself one level.
        validate_template_layout({**_layout(), "extra": _nested(199)})

        with pytest.raises(ValidationError, match="nests too deeply at extra"):
            validate_template_layout({**_layout(), "extra": _nested(200)})

    def test_rejects_a_number_that_isnt_finite_anywhere(self):
        formula = {"op": "+", "args": [float("nan")]}
        node = {"type": "text", "name": "x", "formula": formula}

        with pytest.raises(
            ValidationError,
            match=re.escape("isn't finite at elements[0].formula.args[0]"),
        ):
            validate_template_layout(_layout(node))
