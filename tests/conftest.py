from pathlib import Path

import pytest

from ontheplay import db
from ontheplay.formats import get_format
from ontheplay.scryfall import load_bulk_file, seed_cards

FIXTURES = Path(__file__).parent / "fixtures"
CACHE_FIXTURE = FIXTURES / "cache"
SCRYFALL_FIXTURE = FIXTURES / "scryfall" / "oracle_cards_mini.json"


@pytest.fixture
def pauper():
    return get_format("pauper")


@pytest.fixture
def conn():
    connection = db.connect(":memory:")
    yield connection
    connection.close()


@pytest.fixture
def seeded(conn, pauper):
    seed_cards(conn, load_bulk_file(SCRYFALL_FIXTURE), pauper)
    return conn
