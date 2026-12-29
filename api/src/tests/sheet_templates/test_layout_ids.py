import copy
import re

import pytest

from app.exceptions import ValidationError
from app.sheet_templates.defaults import default_template_layout
from app.sheet_templates.layout_scopes import moved_ids
from app.sheet_templates.layout_ids import (
    collect_ids,
    field_labels,
    mint_ids,
    validate_publish_ids,
)

_ID_RE = re.compile(r"^[0-9a-f]{8}$")


def _layout(*elements, classes=None):
    return {"schema_version": 1, "classes": classes or {}, "elements": list(elements)}


class TestMintIds:
    def test_leaves_decorative_nodes_without_an_id(self):
        layout = mint_ids(
            _layout(
                {"type": "section", "content": [{"type": "label", "text": "Name"}]},
                {"type": "text", "text": "hi"},
            )
        )

        section, literal_text = layout["elements"]
        label = section["content"][0]
        assert "id" not in section
        assert "id" not in label
        assert "id" not in literal_text

    def test_mints_ids_for_every_value_bearing_type(self):
        layout = mint_ids(
            _layout(
                {"type": "input", "name": "a"},
                {"type": "textarea", "name": "b"},
                {"type": "select", "name": "c", "values": ["x"]},
                {"type": "checkbox", "name": "d"},
                {"type": "text", "name": "e", "formula": {"lit": 1}},
                {"type": "repeater", "name": "f", "content": []},
                {"type": "grid", "name": "g", "content": []},
                {"type": "template_grid", "name": "t", "items": [], "template": []},
            )
        )

        ids = [node["id"] for node in layout["elements"]]
        assert all(_ID_RE.match(node_id) for node_id in ids)
        assert len(set(ids)) == len(ids)

    def test_leaves_an_existing_id_alone(self):
        layout = mint_ids(_layout({"type": "input", "name": "a", "id": "deadbeef"}))

        assert layout["elements"][0]["id"] == "deadbeef"

    def test_regenerates_a_duplicate_id(self):
        layout = mint_ids(
            _layout(
                {"type": "input", "name": "a", "id": "deadbeef"},
                {"type": "input", "name": "b", "id": "deadbeef"},
            )
        )

        first, second = (node["id"] for node in layout["elements"])
        assert first == "deadbeef"
        assert second != "deadbeef"
        assert _ID_RE.match(second)

    @pytest.mark.parametrize(
        ("container", "template_key"),
        [
            (
                {
                    "type": "repeater",
                    "name": "rows",
                    "header": [{"type": "input", "name": "h", "id": "cafebabe"}],
                },
                "content",
            ),
            (
                {
                    "type": "template_grid",
                    "name": "stats",
                    "items": [{"key": "str", "id": "bbbbbbbb"}],
                },
                "template",
            ),
        ],
    )
    def test_a_copy_pasted_container_gets_fresh_inner_ids(
        self, container, template_key
    ):
        # Pasting a repeater/grid duplicates its row-template ids too. They'd be
        # unique within each container's own scope, but publish checks the
        # whole document, so they have to be re-minted here or publish is
        # blocked.
        container = {
            **container,
            "id": "aaaaaaaa",
            template_key: [{"type": "input", "name": "b", "id": "deadbeef"}],
        }
        layout = mint_ids(_layout(container, copy.deepcopy(container)))

        validate_publish_ids(None, layout)
        original, pasted = layout["elements"]
        assert original[template_key][0]["id"] == "deadbeef"
        assert _ID_RE.match(pasted[template_key][0]["id"])
        assert pasted[template_key][0]["id"] != "deadbeef"
        if "header" in container:
            assert original["header"][0]["id"] == "cafebabe"
            assert _ID_RE.match(pasted["header"][0]["id"])
            assert pasted["header"][0]["id"] != "cafebabe"

    def test_mints_ids_for_template_grid_items_and_template(self):
        layout = mint_ids(
            _layout(
                {
                    "type": "template_grid",
                    "name": "stats",
                    "items": [
                        {"key": "str", "label": "STR"},
                        {"key": "dex", "label": "DEX"},
                    ],
                    "template": [{"type": "input", "name": "score"}],
                }
            )
        )

        grid = layout["elements"][0]
        item_ids = [item["id"] for item in grid["items"]]
        assert all(_ID_RE.match(i) for i in item_ids)
        assert len(set(item_ids)) == 2
        assert _ID_RE.match(grid["template"][0]["id"])

    def test_mints_ids_for_grid_rows(self):
        layout = mint_ids(
            _layout(
                {
                    "type": "grid",
                    "name": "stats",
                    "content": [
                        {
                            "type": "grid_header",
                            "content": [{"type": "text", "text": "Score"}],
                        },
                        {
                            "type": "grid_row",
                            "key": "str",
                            "content": [{"type": "input", "name": "score"}],
                        },
                    ],
                },
            )
        )

        grid_header, grid_row = layout["elements"][0]["content"]
        assert "id" not in grid_header
        assert _ID_RE.match(grid_row["id"])

    def test_is_idempotent(self):
        layout = mint_ids(default_template_layout())
        ids_before = _first_types(collect_ids(layout))

        mint_ids(layout)
        ids_after = _first_types(collect_ids(layout))

        assert ids_before == ids_after


def _first_types(occurrences):
    return {node_id: entries[0][1] for node_id, entries in occurrences.items()}


class TestCollectIds:
    def test_collects_template_grid_items_as_grid_row_type(self):
        layout = _layout(
            {
                "type": "template_grid",
                "name": "stats",
                "items": [{"id": "aaaaaaaa", "key": "str", "label": "STR"}],
                "template": [],
            }
        )

        found = collect_ids(layout)
        assert found["aaaaaaaa"] == [("elements[0].items[0]", "grid_row")]

    def test_collects_grid_content_rows_as_grid_row_type(self):
        layout = _layout(
            {
                "type": "grid",
                "name": "saves",
                "content": [{"type": "grid_row", "key": "fort", "id": "bbbbbbbb"}],
            }
        )

        found = collect_ids(layout)
        assert found["bbbbbbbb"] == [("elements[0].content[0]", "grid_row")]


class TestFieldLabels:
    def test_labels_a_field_by_name_through_unnamed_wrappers(self):
        layout = _layout(
            {
                "type": "section",
                "content": [{"type": "input", "name": "hp", "id": "aaaaaaaa"}],
            }
        )

        assert field_labels(layout) == {"aaaaaaaa": "hp"}

    def test_labels_fields_inside_a_repeater_under_its_name(self):
        layout = _layout(
            {
                "type": "repeater",
                "name": "skills",
                "id": "aaaaaaaa",
                "content": [{"type": "input", "name": "bonus", "id": "bbbbbbbb"}],
            }
        )

        assert field_labels(layout) == {
            "aaaaaaaa": "skills",
            "bbbbbbbb": "skills.bonus",
        }

    def test_labels_template_grid_items_by_key_and_the_template_by_name(self):
        layout = _layout(
            {
                "type": "template_grid",
                "name": "stats",
                "id": "aaaaaaaa",
                "items": [{"id": "bbbbbbbb", "key": "str", "label": "STR"}],
                "template": [{"type": "input", "name": "score", "id": "cccccccc"}],
            }
        )

        assert field_labels(layout) == {
            "aaaaaaaa": "stats",
            "bbbbbbbb": "stats.str",
            "cccccccc": "stats.score",
        }

    def test_labels_cells_of_a_grid_row_under_its_key(self):
        layout = _layout(
            {
                "type": "grid",
                "name": "saves",
                "id": "aaaaaaaa",
                "content": [
                    {
                        "type": "grid_row",
                        "key": "fort",
                        "id": "bbbbbbbb",
                        "content": [
                            {"type": "input", "name": "base", "id": "cccccccc"}
                        ],
                    }
                ],
            }
        )

        assert field_labels(layout) == {
            "aaaaaaaa": "saves",
            "bbbbbbbb": "saves.fort",
            "cccccccc": "saves.fort.base",
        }


class TestValidatePublishIds:
    def test_accepts_a_layout_with_no_previous_version(self):
        layout = mint_ids(_layout({"type": "input", "name": "a"}))

        diff = validate_publish_ids(None, layout)

        assert diff.added == [layout["elements"][0]["id"]]
        assert diff.removed == []

    def test_rejects_a_kept_id_that_changed_type(self):
        previous = mint_ids(_layout({"type": "input", "name": "a"}))
        node_id = previous["elements"][0]["id"]
        new = _layout({"type": "select", "name": "a", "id": node_id, "values": ["x"]})

        with pytest.raises(
            ValidationError, match="changed from a 'input' to a 'select'"
        ):
            validate_publish_ids(previous, new)

    def test_treats_switching_between_grid_and_template_grid_as_the_same_kind(self):
        previous = mint_ids(
            _layout(
                {
                    "type": "template_grid",
                    "name": "stats",
                    "items": [{"key": "str", "label": "STR"}],
                    "template": [],
                }
            )
        )
        grid_id = previous["elements"][0]["id"]
        row_id = previous["elements"][0]["items"][0]["id"]
        new = _layout(
            {
                "type": "grid",
                "name": "stats",
                "id": grid_id,
                "content": [{"type": "grid_row", "key": "str", "id": row_id}],
            }
        )

        diff = validate_publish_ids(previous, new)

        assert diff.added == []
        assert diff.removed == []

    def test_rejects_a_hand_authored_id_on_a_new_field(self):
        new = _layout({"type": "input", "name": "a", "id": "not-server-minted"})

        with pytest.raises(ValidationError, match="wasn't assigned by the server"):
            validate_publish_ids(None, new)

    def test_rejects_a_duplicate_id(self):
        new = _layout(
            {"type": "input", "name": "a", "id": "aaaaaaaa"},
            {"type": "input", "name": "b", "id": "aaaaaaaa"},
        )

        with pytest.raises(ValidationError, match="used more than once"):
            validate_publish_ids(None, new)

    def test_reports_added_and_removed_ids(self):
        previous = mint_ids(
            _layout({"type": "input", "name": "a"}, {"type": "input", "name": "b"})
        )
        kept_id = previous["elements"][0]["id"]
        new = mint_ids(
            _layout(
                {"type": "input", "name": "a", "id": kept_id},
                {"type": "input", "name": "c"},
            )
        )

        diff = validate_publish_ids(previous, new)

        removed_id = previous["elements"][1]["id"]
        added_id = new["elements"][1]["id"]
        assert diff.added == [added_id]
        assert diff.removed == [removed_id]


def _field(field_id):
    return {"type": "input", "name": field_id, "id": field_id}


def _repeater(field_id, *content):
    return {
        "type": "repeater",
        "name": field_id,
        "id": field_id,
        "content": list(content),
    }


def _rows_grid(**rows):
    return {
        "type": "grid",
        "name": "g",
        "id": "g",
        "content": [
            {"type": "grid_row", "key": key, "id": key, "content": cells}
            for key, cells in rows.items()
        ],
    }


def _item_grid(*items):
    return {
        "type": "template_grid",
        "name": "g",
        "id": "g",
        "items": [{"key": item, "id": item} for item in items],
        "template": [_field("t")],
    }


class TestMovedIds:
    @pytest.mark.parametrize(
        ("old", "new", "moved"),
        [
            ([_field("a"), _repeater("r")], [_repeater("r", _field("a"))], {"a"}),
            ([_field("a")], [{"type": "section", "content": [_field("a")]}], set()),
            ([_repeater("r", _field("a"))], [_field("a")], {"a"}),
            (
                [_repeater("r", _field("a")), _repeater("o")],
                [_repeater("o", _repeater("r", _field("a")))],
                {"r"},
            ),
            (
                [_rows_grid(x=[_field("a")]), _repeater("o")],
                [_repeater("o", _rows_grid(x=[_field("a")]))],
                {"g"},
            ),
            ([_item_grid("x", "y")], [_item_grid("x")], set()),
            ([_item_grid("x")], [_item_grid()], set()),
            ([_rows_grid(x=[], y=[])], [_item_grid("x", "y")], set()),
            # The removed row is reported itself.
            ([_rows_grid(x=[_field("a")], y=[])], [_rows_grid(y=[_field("a")])], set()),
            (
                [_rows_grid(x=[_field("a")], y=[])],
                [_rows_grid(x=[], y=[_field("a")])],
                {"a"},
            ),
            ([_rows_grid(x=[_field("a")])], [_rows_grid(), _field("a")], {"a"}),
        ],
        ids=[
            "into-repeater",
            "between-sections",
            "out-of-removed-repeater",
            "whole-repeater",
            "whole-grid",
            "one-item-removed",
            "every-item-removed",
            "grid-to-template-grid",
            "between-rows-from-a-removed-row",
            "between-rows",
            "out-of-removed-row",
        ],
    )
    def test_lists_what_left_its_place(self, old, new, moved):
        layouts = [{"elements": old}, {"elements": new}]

        assert moved_ids(*layouts, collect_ids(layouts[1])) == moved
