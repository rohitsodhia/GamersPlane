import pytest

from app.autocomplete.terms import (
    collect_terms,
    has_autocomplete_fields,
    normalize_search_name,
)


class TestNormalizeSearchName:
    @pytest.mark.parametrize(
        "value, expected",
        [
            ("Éowyn's Café", "eowyns cafe"),
            ("Thieves’ Tools", "thieves tools"),
            ("  Sleight-of_Hand (DEX)!  ", "sleight of hand dex"),
            ("Straße", "strasse"),
            ("Ловкий 2", "ловкий 2"),
            ("की", "की"),
            (" -- !? ", ""),
        ],
        ids=[
            "accents-and-apostrophe",
            "curly-apostrophe",
            "punctuation-runs",
            "casefold",
            "non-latin-composed-letter",
            "non-latin-vowel-sign",
            "nothing-left",
        ],
    )
    def test_normalizes(self, value, expected):
        assert normalize_search_name(value) == expected


def _skill(name, field_id):
    return {"type": "input", "name": name, "id": field_id, "autocomplete": "skills"}


LAYOUT = {
    "schema_version": 1,
    "elements": [
        {"type": "section", "content": [_skill("best", "bst1")]},
        {"type": "input", "name": "plain", "id": "pln1"},
        {
            "type": "repeater",
            "name": "gear",
            "id": "ger1",
            "content": [
                {
                    "type": "input",
                    "name": "item",
                    "id": "itm1",
                    "autocomplete": "items",
                }
            ],
        },
        {
            "type": "grid",
            "name": "saves",
            "id": "sav1",
            "content": [
                {
                    "type": "grid_row",
                    "key": "str",
                    "id": "str1",
                    "content": [_skill("save", "sve1")],
                }
            ],
        },
        {
            "type": "template_grid",
            "name": "trained",
            "id": "trn1",
            "items": [{"key": "a", "id": "rowa"}, {"key": "b", "id": "rowb"}],
            "template": [_skill("skill", "skl1")],
        },
    ],
}


class TestHasAutocompleteFields:
    @pytest.mark.parametrize(
        "element",
        LAYOUT["elements"][2:],
        ids=["repeater-row", "grid-row", "template-grid-row"],
    )
    def test_finds_a_field_nested_in_rows(self, element):
        assert has_autocomplete_fields({"elements": [element]})

    def test_is_false_without_one(self):
        assert not has_autocomplete_fields({"elements": [LAYOUT["elements"][1]]})


class TestCollectTerms:
    def test_collects_from_the_root_repeater_rows_and_grid_rows(self):
        values = {
            "bst1": "Stealth",
            "pln1": "Not a term",
            "ger1": [{"itm1": "Rope"}, {"itm1": "Torch"}],
            "sav1": {"str1": {"sve1": "Athletics"}},
            "trn1": {"rowa": {"skl1": "Arcana"}, "rowb": {"skl1": "History"}},
        }

        assert collect_terms(values, LAYOUT) == {
            ("skills", "stealth"): "Stealth",
            ("items", "rope"): "Rope",
            ("items", "torch"): "Torch",
            ("skills", "athletics"): "Athletics",
            ("skills", "arcana"): "Arcana",
            ("skills", "history"): "History",
        }

    def test_merges_spellings_within_a_list_keeping_the_first(self):
        values = {
            "bst1": "  Thieves'   Tools ",
            "sav1": {"str1": {"sve1": "thieves tools"}},
            "ger1": [{"itm1": "Thieves Tools"}],
        }

        assert collect_terms(values, LAYOUT) == {
            ("skills", "thieves tools"): "Thieves' Tools",
            ("items", "thieves tools"): "Thieves Tools",
        }

    @pytest.mark.parametrize(
        "values",
        [
            None,
            {"ger1": "Rope", "sav1": [], "trn1": None},
            {"ger1": [None, "Rope", []], "sav1": {"str1": "x"}, "trn1": {"rowa": None}},
            {"bst1": 7, "ger1": [{"itm1": {"a": 1}}], "sav1": {"str1": {"sve1": None}}},
        ],
        ids=[
            "no-values",
            "wrong-containers",
            "wrong-rows",
            "non-strings",
        ],
    )
    def test_skips_missing_and_malformed_values(self, values):
        assert collect_terms(values, LAYOUT) == {}

    @pytest.mark.parametrize(
        "value",
        [
            "?!",
            "a" + "!" * 100,
            # One character that decomposes into eighteen.
            "\ufdfa" * 6,
        ],
        ids=["nothing-to-search-by", "name-too-long", "search-name-too-long"],
    )
    def test_skips_unstorable_terms(self, value):
        assert collect_terms({"bst1": value}, LAYOUT) == {}

    def test_drops_characters_postgres_cannot_store(self):
        assert collect_terms({"bst1": "Ste\x00al\ud800th"}, LAYOUT) == {
            ("skills", "stealth"): "Stealth"
        }
