import os
import sys
import pytest

# Ensure isolated in-memory DB and no accidental external TMDB calls in tests
os.environ['DATABASE_URL'] = 'sqlite:///:memory:'
os.environ['TMDB_API_KEY'] = ''

BACKEND_DIR = os.path.abspath(os.path.join(os.path.dirname(__file__), '..'))
if BACKEND_DIR not in sys.path:
    sys.path.insert(0, BACKEND_DIR)

import app as app_mod  # noqa: E402
from models import db, CatalogMovie, Room, User, RoomMovie, SwipeVote  # noqa: E402
from sockets import _sid_sessions  # noqa: E402


@pytest.fixture(autouse=True)
def reset_db_state():
    """Keep the 509-movie catalog seeded while resetting room/session state per test."""
    with app_mod.app.app_context():
        SwipeVote.query.delete()
        RoomMovie.query.delete()
        User.query.delete()
        Room.query.delete()
        CatalogMovie.query.update({CatalogMovie.times_shown: 0, CatalogMovie.last_shown_at: None})
        db.session.commit()
        _sid_sessions.clear()
    yield
    with app_mod.app.app_context():
        db.session.remove()
        _sid_sessions.clear()


@pytest.fixture()
def client():
    return app_mod.app.test_client()


@pytest.fixture()
def socketio_app():
    return app_mod.app, app_mod.socketio
