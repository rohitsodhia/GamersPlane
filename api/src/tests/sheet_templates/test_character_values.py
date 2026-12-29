import re

import pytest

from app.exceptions import ValidationError
from app.sheet_templates.character_values import (
    character_name,
    hidden_values,
    set_live_value,
    validate_character_values,
)

LAYOUT = {
    "schema_version": 1,
    "elements": [
        {"type": "input", "name": "hp", "id": "hp1"},
        {"type": "text", "name": "total", "id": "tot1", "formula": {"ref": "hp"}},
        {
            "type": "repeater",
            "name": "classes",
            "id": "cls1",
            "header": [{"type": "input", "name": "notes", "id": "not1"}],
            "content": [{"type": "input", "name": "level", "id": "lvl1"}],
        },
        {
            "type": "template_grid",
            "name": "stats",
            "id": "sts1",
            "items": [
                {"key": "str", "label": "STR", "id": "str1"},
                {"key": "dex", "label": "DEX", "id": "dex1"},
            ],
            "template": [{"type": "input", "name": "score", "id": "scr1"}],
        },
        {
            "type": "grid",
            "name": "saves",
            "id": "svs1",
            "content": [
                {
                    "type": "grid_row",
                    "key": "fort",
                    "id": "frt1",
                    "content": [{"type": "input", "name": "bonus", "id": "bns1"}],
                }
            ],
        },
    ],
}


class TestCharacterName:
    LAYOUT = {
        "elements": [
            {
                "type": "section",
                "content": [{"type": "input", "name": "name", "id": "nm1"}],
            },
            {
                "type": "repeater",
                "name": "allies",
                "id": "al1",
                "content": [{"type": "input", "name": "name", "id": "nm2"}],
            },
        ]
    }

    def test_reads_the_root_name_field_by_its_id(self):
        # A section is still the root scope; the repeater's `name` isn't.
        values = {"nm1": "  Aria  ", "al1": [{"nm2": "Bran"}]}

        assert character_name(values, self.LAYOUT) == "Aria"

    def test_reads_a_whole_number_name_as_text(self):
        assert character_name({"nm1": 0}, self.LAYOUT) == "0"

    @pytest.mark.parametrize(
        "values", [None, {"nm1": "   "}, {"nm1": True}, {"name": "Aria"}]
    )
    def test_is_none_without_a_usable_value(self, values):
        assert character_name(values, self.LAYOUT) is None

    def test_is_none_when_the_layout_has_no_name_field(self):
        layout = {"elements": [{"type": "input", "name": "hp", "id": "hp1"}]}

        assert character_name({"hp1": "Aria"}, layout) is None


class TestValidateCharacterValues:
    def test_accepts_values_in_every_kind_of_scope(self):
        validate_character_values(
            {
                "hp1": 10,
                "tot1": 10,
                "not1": "header field, root scope",
                "cls1": [{"lvl1": 3}, None, {}],
                "sts1": {"str1": {"scr1": 16}, "dex1": None},
                "svs1": {"frt1": {"bns1": 2}},
            },
            LAYOUT,
            stored=None,
        )

    def test_accepts_a_null_repeater_or_grid(self):
        validate_character_values({"cls1": None, "sts1": None}, LAYOUT, stored=None)

    def test_falls_back_to_the_name_for_a_field_without_an_id(self):
        layout = {"elements": [{"type": "input", "name": "hp"}]}

        validate_character_values({"hp": 10}, layout, stored=None)

    @pytest.mark.parametrize(
        ("values", "message"),
        [
            ({"lvl1": 1}, "Unknown field id 'lvl1' in values"),
            ({"cls1": [{"hp1": 1}]}, "Unknown field id 'hp1' in values.cls1[0]"),
            ({"sts1": {"con1": {}}}, "Unknown grid row id 'con1' in values.sts1"),
            (
                {"svs1": {"frt1": {"scr1": 1}}},
                "Unknown field id 'scr1' in values.svs1.frt1",
            ),
        ],
        ids=["row-field-at-root", "root-field-in-row", "grid-row", "grid"],
    )
    def test_rejects_keys_the_template_doesnt_define_in_that_scope(
        self, values, message
    ):
        with pytest.raises(ValidationError, match=re.escape(message)):
            validate_character_values(values, LAYOUT, stored=None)

    @pytest.mark.parametrize(
        ("values", "message"),
        [
            ({"cls1": {"lvl1": 1}}, "must be a list of rows"),
            ({"cls1": [3]}, r"values\.cls1\[0\] must be an object"),
            ({"sts1": [1]}, "must be an object of rows"),
            ({"sts1": {"str1": 16}}, r"values\.sts1\.str1 must be an object"),
        ],
        ids=["repeater", "repeater-row", "grid", "grid-row"],
    )
    def test_rejects_containers_of_the_wrong_shape(self, values, message):
        with pytest.raises(ValidationError, match=message):
            validate_character_values(values, LAYOUT, stored=None)

    def test_keeps_keys_already_stored_at_the_same_spot(self):
        stored = {
            "old1": {"anything": 1},
            "cls1": [{}, {"oldlvl": 2}],
            "sts1": {"oldrow": {"scr1": 1}},
        }

        validate_character_values(
            {
                "old1": {"anything": 2},
                # A removed row shifts the rest down, so any stored row counts.
                "cls1": [{"oldlvl": 2}],
                "sts1": {"oldrow": {"scr1": 1}},
            },
            LAYOUT,
            stored=stored,
        )

    def test_a_stored_key_only_counts_where_it_was_stored(self):
        with pytest.raises(ValidationError, match="Unknown field id 'old1'"):
            validate_character_values(
                {"cls1": [{"old1": 1}]}, LAYOUT, stored={"old1": 1}
            )


class TestSetLiveValue:
    LAYOUT = {
        "elements": [
            {"type": "input", "name": "hp", "id": "hp1", "live": True},
            {"type": "input", "name": "ac", "id": "ac1"},
            {"type": "checkbox", "name": "luck", "id": "lck1", "live": True},
            {
                "type": "select",
                "name": "mood",
                "id": "md1",
                "live": True,
                "values": ["calm", {"value": "angry", "label": "Angry"}],
            },
            {
                "type": "repeater",
                "name": "items",
                "id": "itm1",
                "content": [
                    {"type": "input", "name": "qty", "id": "qty1", "live": True}
                ],
            },
            {
                "type": "template_grid",
                "name": "stats",
                "id": "sts1",
                "items": [{"key": "str", "label": "STR", "id": "str1"}],
                "template": [
                    {"type": "input", "name": "score", "id": "scr1", "live": True}
                ],
            },
        ]
    }

    def test_writes_into_a_copy_creating_missing_containers(self):
        stored = {"hp1": "5"}

        updated = set_live_value(stored, self.LAYOUT, ["sts1", "str1", "scr1"], "16")

        assert updated == {"hp1": "5", "sts1": {"str1": {"scr1": "16"}}}
        assert stored == {"hp1": "5"}

    def test_writes_into_an_existing_repeater_row(self):
        updated = set_live_value(
            {"itm1": [{"qty1": "1"}, {}]}, self.LAYOUT, ["itm1", 1, "qty1"], "4"
        )

        assert updated == {"itm1": [{"qty1": "1"}, {"qty1": "4"}]}

    @pytest.mark.parametrize(
        ("path", "message"),
        [
            (["itm1", "qty1"], "needs a row index"),
            (["itm1", 0], "ends at the container"),
            (["itm1"], "ends at the container"),
            (["sts1", "nope", "scr1"], "Unknown grid row 'nope'"),
            (["hp1", "extra"], "continues past a value field"),
            ([0], "Unknown field '0'"),
            (["itm1", 1, "qty1"], "repeater row doesn't exist"),
            (["ac1"], "Field 'ac1' isn't live"),
        ],
    )
    def test_rejects_a_path_that_doesnt_name_a_field(self, path, message):
        with pytest.raises(ValidationError, match=message):
            set_live_value({"itm1": [{}]}, self.LAYOUT, path, "1")

    @pytest.mark.parametrize(
        ("stored", "path"),
        [
            ({"itm1": {}}, ["itm1", 0, "qty1"]),
            ({"sts1": []}, ["sts1", "str1", "scr1"]),
        ],
    )
    def test_rejects_stored_values_of_the_wrong_shape(self, stored, path):
        with pytest.raises(ValidationError, match="doesn't exist|doesn't match"):
            set_live_value(stored, self.LAYOUT, path, "1")

    @pytest.mark.parametrize(
        ("path", "value"),
        [
            (["lck1"], "yes"),
            (["md1"], "furious"),
            (["hp1"], True),
        ],
        ids=["checkbox-not-bool", "select-not-an-option", "input-bool"],
    )
    def test_rejects_a_value_the_field_cant_hold(self, path, value):
        with pytest.raises(ValidationError, match="Invalid value"):
            set_live_value({}, self.LAYOUT, path, value)

    @pytest.mark.parametrize("value", ["calm", "angry", ""])
    def test_accepts_a_select_option_or_blank(self, value):
        assert set_live_value({}, self.LAYOUT, ["md1"], value) == {"md1": value}

    def test_accepts_a_number_for_an_input(self):
        assert set_live_value({}, self.LAYOUT, ["hp1"], 12) == {"hp1": 12}

    def test_writes_when_nothing_is_stored_yet(self):
        assert set_live_value(None, self.LAYOUT, ["hp1"], "5") == {"hp1": "5"}


class TestHiddenValues:
    def test_lists_filled_fields_the_target_drops(self):
        # Drops `hp`, the `classes` repeater, the `stats.dex` row and the
        # `saves.fort.bonus` field.
        target = {
            "schema_version": 1,
            "elements": [
                LAYOUT["elements"][1],
                {
                    **LAYOUT["elements"][3],
                    "items": [{"key": "str", "label": "STR", "id": "str1"}],
                },
                {
                    **LAYOUT["elements"][4],
                    "content": [{"type": "grid_row", "key": "fort", "id": "frt1"}],
                },
            ],
        }
        values = {
            "hp1": 10,
            # Reported as the repeater, not field by field.
            "cls1": [{"lvl1": 3}],
            "sts1": {"str1": {"scr1": 15}, "dex1": {"scr1": 12}},
            # Empty, so nothing is lost.
            "svs1": {"frt1": {"bns1": ""}},
            # Already hidden: the current layout doesn't have it either.
            "old1": 5,
        }

        assert hidden_values(values, LAYOUT, target) == [
            ("cls1", "classes"),
            ("hp1", "hp"),
            ("dex1", "stats.dex"),
        ]

    def test_lists_a_field_moved_into_a_repeater_once(self):
        def rows(*content):
            return {
                "type": "repeater",
                "name": "rows",
                "id": "rws1",
                "content": list(content),
            }

        hp = {"type": "input", "name": "hp", "id": "hp1"}
        current = {"elements": [hp, rows()]}
        target = {"elements": [rows(hp)]}

        assert hidden_values({"hp1": "5"}, current, target) == [("hp1", "hp")]
        # And out again, filled in on more than one row.
        assert hidden_values(
            {"rws1": [{"hp1": "5"}, {"hp1": "6"}]}, target, current
        ) == [("hp1", "rows.hp")]

    def test_a_moved_container_is_listed_rather_than_its_fields(self):
        inner = LAYOUT["elements"][2]
        target = {
            "elements": [
                {"type": "repeater", "name": "o", "id": "out1", "content": [inner]}
            ]
        }

        assert hidden_values(
            {"cls1": [{"lvl1": 3}]}, {"elements": [inner]}, target
        ) == [("cls1", "classes")]
