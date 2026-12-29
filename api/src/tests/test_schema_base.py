import pytest
from pydantic import ValidationError

from app.games.schemas import NewGameInput, UpdateGameInput
from app.pms.schemas import NewPM
from app.posts.schemas import EditPostInput, NewPostInput
from app.schema_base import (
    SchemaBase,
    escape_html,
    filtered_str,
    nl2br,
    required_str,
    strip_whitespace,
)
from app.threads.schemas import NewThreadInput


class DefaultPipelineSchema(SchemaBase):
    text: str = filtered_str()


class CustomPipelineSchema(SchemaBase):
    text: str = filtered_str(pipelines=[nl2br, escape_html])


class ReversedPipelineSchema(SchemaBase):
    text: str = filtered_str(pipelines=[escape_html, nl2br])


class NoPipelineSchema(SchemaBase):
    text: str


class DedupedPipelineSchema(SchemaBase):
    text: str = filtered_str(pipelines=[strip_whitespace, strip_whitespace, nl2br])


class RequiredSchema(SchemaBase):
    title: str = required_str("Title", max_length=10)


def title_errors(model, data):
    """The title's messages; the models' other required fields are left out."""
    try:
        model.model_validate(data)
    except ValidationError as e:
        return [
            str(error.get("ctx", {}).get("error", error["msg"]))
            for error in e.errors()
            if error["loc"] == ("title",)
        ]
    return []


class TestRequiredStr:
    @pytest.mark.parametrize(
        "data", [{}, {"title": None}, {"title": ""}, {"title": " \n "}]
    )
    def test_missing_null_and_blank_are_required(self, data):
        assert title_errors(RequiredSchema, data) == ["Title is required."]

    def test_length_is_measured_after_stripping(self):
        schema = RequiredSchema(title=f"  {'a' * 10}  ")

        assert schema.title == "a" * 10

    def test_length_counts_the_br_a_newline_becomes(self):
        # 8 characters as typed, 11 as stored.
        assert title_errors(RequiredSchema, {"title": "abcd\nefg"}) == [
            "Title must be 10 characters or fewer."
        ]

    @pytest.mark.parametrize(
        ("model", "limit"),
        [
            (NewThreadInput, 100),
            (NewPostInput, 100),
            (EditPostInput, 100),
            (NewGameInput, 50),
            (UpdateGameInput, 50),
            (NewPM, 100),
        ],
    )
    def test_title_inputs_require_a_title_within_their_limit(self, model, limit):
        assert title_errors(model, {}) == ["Title is required."]
        assert title_errors(model, {"title": "   "}) == ["Title is required."]
        assert title_errors(model, {"title": "a" * limit}) == []
        assert title_errors(model, {"title": "a" * (limit + 1)}) == [
            f"Title must be {limit} characters or fewer."
        ]


class TestApplyPipelines:
    def test_default_pipeline_strips_then_applies_nl2br(self):
        # Stripping first means a trailing/leading newline never becomes a
        # <br> that strip_whitespace can't remove.
        schema = DefaultPipelineSchema(text="\n hello\nworld \n")

        assert schema.text == "hello<br>world"

    def test_custom_pipeline_runs_in_declared_order(self):
        # The same two steps in opposite orders differ: <br> is only escaped
        # when nl2br runs first.
        assert CustomPipelineSchema(text="a\nb").text == "a&lt;br&gt;b"
        assert ReversedPipelineSchema(text="a\nb").text == "a<br>b"

    def test_field_without_pipelines_is_untouched(self):
        schema = NoPipelineSchema(text="  raw  ")

        assert schema.text == "  raw  "

    def test_non_string_fields_are_ignored(self):
        class IntSchema(SchemaBase):
            value: int = filtered_str()

        schema = IntSchema(value=5)

        assert schema.value == 5

    def test_duplicate_pipelines_are_deduped(self):
        field_info = DedupedPipelineSchema.model_fields["text"]

        assert field_info.json_schema_extra["pipelines"] == [strip_whitespace, nl2br]
