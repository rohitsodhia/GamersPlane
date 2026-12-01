from unittest.mock import AsyncMock

import pytest


@pytest.fixture
def sent(monkeypatch):
    mock = AsyncMock()
    monkeypatch.setattr("app.contact.routes.send_email", mock)
    return mock
