from functools import reduce
from typing import Any, Callable, Optional, cast

from pydantic import (
    BaseModel,
    ConfigDict,
    Field,
    ValidationInfo,
    field_validator,
    model_validator,
)
from pydantic.config import JsonDict
from pydantic.fields import FieldInfo


def escape_html(v: str) -> str:
    import html

    return html.escape(v)


def nl2br(v: str) -> str:
    return v.replace("\n", "<br>")


def strip_whitespace(v: str) -> str:
    return v.strip()


# Stored strings are raw: only whitespace stripping and newline-to-<br> run by default,
# so templates must escape on output. escape_html is opt-in per field.
PipelineMap = list[Callable[[str], str]]
DEFAULT_PIPELINES = [strip_whitespace, nl2br]


def filtered_str(
    pipelines: Optional[PipelineMap] = None,
    **kwargs: Any,
) -> Any:
    if pipelines is None:
        pipelines = DEFAULT_PIPELINES
    pipelines = list(dict.fromkeys(pipelines))
    default = kwargs.pop("default", None)
    return Field(
        default=default,
        json_schema_extra=cast(JsonDict, {"pipelines": pipelines}),
        **kwargs,
    )


def not_blank(label: str, max_length: int | None = None) -> Callable[[str], str]:
    """A pipeline step, so it judges the value as it will be stored: list it
    after the steps that transform it."""

    def check(v: str) -> str:
        if not v:
            raise ValueError(f"{label} is required.")
        if max_length is not None and len(v) > max_length:
            raise ValueError(f"{label} must be {max_length} characters or fewer.")
        return v

    return check


def required_str(
    label: str,
    max_length: int | None = None,
    pipelines: Optional[PipelineMap] = None,
) -> Any:
    """A `filtered_str` that reports missing, null, and blank as "{label} is required."."""
    if pipelines is None:
        pipelines = DEFAULT_PIPELINES
    # The default is validated, so a missing value gets the same message as a blank one.
    field = filtered_str(
        [*pipelines, not_blank(label, max_length)],
        default="",
        validate_default=True,
    )
    field.json_schema_extra["null_as_blank"] = True
    return field


class SchemaBase(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    # A model validator because a "*" field validator breaks discriminated unions.
    @model_validator(mode="before")
    @classmethod
    def blank_for_null(cls, data: Any) -> Any:
        """So a null `required_str` reaches its own message rather than a type error."""
        if not isinstance(data, dict):
            return data

        blanks = {
            name: ""
            for name, field in cls.model_fields.items()
            if name in data
            and data[name] is None
            and isinstance(field.json_schema_extra, dict)
            and field.json_schema_extra.get("null_as_blank")
        }
        return {**data, **blanks}

    @field_validator("*", mode="after")
    @classmethod
    def apply_pipelines(cls, value: Any, info: ValidationInfo) -> Any:
        if not isinstance(value, str):
            return value

        field_info: Optional[FieldInfo] = cls.model_fields.get(info.field_name or "")
        if not field_info or not isinstance(field_info.json_schema_extra, dict):
            return value

        if "pipelines" not in field_info.json_schema_extra:
            return value

        pipelines = field_info.json_schema_extra.get("pipelines")
        pipelines = cast(list[Callable], pipelines)

        if not isinstance(pipelines, list):
            return value

        return reduce(lambda val, f: f(val), pipelines, value)
