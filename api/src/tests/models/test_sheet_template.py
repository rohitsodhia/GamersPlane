import pytest

from app.models import SheetTemplate

Status = SheetTemplate.Status


class TestIsPublic:
    @pytest.mark.parametrize(
        ("status", "expected"),
        [
            (Status.PRIVATE, False),
            (Status.PUBLIC, True),
            (Status.OFFICIAL, True),
            (Status.RETIRED, False),
        ],
    )
    def test_is_public(self, status, expected):
        assert SheetTemplate(status=status).is_public is expected
