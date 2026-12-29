from pydantic import ConfigDict

from app.schema_base import SchemaBase, filtered_str, required_str, strip_whitespace


class UserDetails(SchemaBase):
    model_config = ConfigDict(from_attributes=True)

    id: int
    username: str
    read: bool


class PM(SchemaBase):
    model_config = ConfigDict(from_attributes=True)

    id: int
    recipient: UserDetails
    sender: UserDetails
    title: str = filtered_str()
    message: dict
    datestamp: str
    reply_to_id: int | None


class PMsListResponse(SchemaBase):
    pms: list[PM]
    count: int
    page: int
    limit: int


class PMWithHistory(PM):
    history: list[PM] = list()


class GetPMResponse(SchemaBase):
    pm: PMWithHistory


class NewPM(SchemaBase):
    username: str
    reply_to_id: int | None = None
    title: str = required_str("Title", max_length=100, pipelines=[strip_whitespace])
    message: dict


class NewPMResponse(SchemaBase):
    sent: bool = True


class NoRecipientResponse(SchemaBase):
    noRecipient: bool = True


class PMSelfResponse(SchemaBase):
    messagingSelf: bool = True
