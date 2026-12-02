from unittest.mock import MagicMock, patch
import os
from models import CatalogMovie


def test_health_and_catalog_stats(client):
    health = client.get('/api/health')
    assert health.status_code == 200
    assert health.get_json() == {'status': 'healthy', 'service': 'movie-matcher-api'}

    stats = client.get('/api/room/catalog-stats')
    assert stats.status_code == 200
    data = stats.get_json()
    assert data['total_movies'] == 1282
    assert {'korean', 'indonesian', 'japanese', 'world', 'hollywood', 'bollywood'}.issubset(
        set(data['industries'])
    )


def test_create_and_join_room_validation(client):
    bad_host = client.post('/api/room/create', json={'display_name': 'H' * 55})
    assert bad_host.status_code == 400

    created = client.post('/api/room/create', json={'display_name': '  Varun  '})
    assert created.status_code == 201
    room = created.get_json()
    code = room['room_code']
    assert len(code) == 6
    assert room['display_name'] == 'Varun'

    assert client.post('/api/room/join', json={'room_code': code, 'display_name': ''}).status_code == 400
    assert client.post('/api/room/join', json={'room_code': code, 'display_name': 'A' * 51}).status_code == 400
    assert client.post('/api/room/join', json={'room_code': 'ZZZZZZ', 'display_name': 'Alice'}).status_code == 404

    joined = client.post('/api/room/join', json={'room_code': code.lower(), 'display_name': ' Alice '})
    assert joined.status_code == 200
    assert joined.get_json()['display_name'] == 'Alice'

    players = client.get(f'/api/room/{code}/players').get_json()
    assert players['host_name'] == 'Varun'
    assert players['count'] == 1
    assert players['players'][0]['display_name'] == 'Alice'


def test_settings_validation_and_auth(client):
    room = client.post('/api/room/create').get_json()
    code, host = room['room_code'], room['host_session_id']

    assert client.put(f'/api/room/{code}/settings', data='null', content_type='application/json').status_code == 400
    assert client.put(
        f'/api/room/{code}/settings',
        json={'host_session_id': 'wrong', 'target_recommendations': 10},
    ).status_code == 403
    assert client.put(
        f'/api/room/{code}/settings',
        json={'host_session_id': host, 'target_recommendations': 'not-an-int'},
    ).status_code == 400

    updated = client.put(
        f'/api/room/{code}/settings',
        json={
            'host_session_id': host,
            'target_recommendations': 250,
            'industry_filter': 'korean,indonesian',
            'watch_region': 'US',
            'runtime_limit': True,
        },
    )
    assert updated.status_code == 200
    payload = updated.get_json()
    assert payload['target_recommendations'] == 100
    assert payload['watch_region'] == 'US'
    assert payload['runtime_limit'] is True


def test_korean_indonesian_deck_and_anti_repetition(client):
    r1 = client.post('/api/room/create').get_json()
    c1, h1 = r1['room_code'], r1['host_session_id']
    client.put(
        f'/api/room/{c1}/settings',
        json={'host_session_id': h1, 'target_recommendations': 10, 'industry_filter': 'korean,indonesian'},
    )
    start1 = client.post(f'/api/room/{c1}/start', json={'host_session_id': h1})
    assert start1.status_code == 200
    deck1 = client.get(f'/api/room/{c1}/movies').get_json()
    assert len(deck1) == 10
    assert {m['language'] for m in deck1} == {'ko', 'id'}
    assert all(isinstance(m['cast'], list) and isinstance(m['whereToWatch'], list) for m in deck1)
    assert len({m['tmdb_id'] for m in deck1}) == 10

    # Join blocked once started
    assert client.post('/api/room/join', json={'room_code': c1, 'display_name': 'Late'}).status_code == 403

    # Second room with identical filters avoids repeating Room 1 titles
    r2 = client.post('/api/room/create').get_json()
    c2, h2 = r2['room_code'], r2['host_session_id']
    client.put(
        f'/api/room/{c2}/settings',
        json={'host_session_id': h2, 'target_recommendations': 10, 'industry_filter': 'korean,indonesian'},
    )
    assert client.post(f'/api/room/{c2}/start', json={'host_session_id': h2}).status_code == 200
    deck2 = client.get(f'/api/room/{c2}/movies').get_json()
    assert len({m['tmdb_id'] for m in deck1} & {m['tmdb_id'] for m in deck2}) == 0


def test_empty_filter_returns_400_and_live_tmdb_deduplicates(client):
    r = client.post('/api/room/create').get_json()
    code, host = r['room_code'], r['host_session_id']
    # Impossible combination: Korean language + non-existent provider ID 999999
    client.put(
        f'/api/room/{code}/settings',
        json={'host_session_id': host, 'language_filter': 'ko', 'provider_filter': '999999'},
    )
    res_empty = client.post(f'/api/room/{code}/start', json={'host_session_id': host})
    assert res_empty.status_code == 400

    # Mock live TMDB returning the same tmdb_id across discover pages and verify no duplicate RoomMovie rows
    r2 = client.post('/api/room/create').get_json()
    c2, h2 = r2['room_code'], r2['host_session_id']
    client.put(f'/api/room/{c2}/settings', json={'host_session_id': h2, 'target_recommendations': 5, 'language_filter': 'xx'})

    def fake_get(url, params=None, timeout=6):
        mock = MagicMock()
        mock.status_code = 200
        mock.raise_for_status = lambda: None
        if '/discover/movie' in url:
            mock.json.return_value = {
                'results': [
                    {'id': 900001, 'title': 'Unique Live Test', 'release_date': '2024-05-01', 'poster_path': '/p.jpg', 'overview': 'ov', 'vote_average': 7.8, 'original_language': 'xx', 'genre_ids': [18]},
                ]
            }
        else:
            mock.json.return_value = {
                'id': 900001,
                'title': 'Unique Live Test',
                'release_date': '2024-05-01',
                'poster_path': '/p.jpg',
                'overview': 'ov',
                'tagline': 'Tag',
                'vote_average': 7.8,
                'runtime': 105,
                'original_language': 'xx',
                'genres': [{'id': 18, 'name': 'Drama'}],
                'credits': {'cast': [{'name': 'Lead Actor'}], 'crew': [{'job': 'Director', 'name': 'Dir Name'}]},
                'watch/providers': {'results': {'IN': {'flatrate': [{'provider_id': 8, 'provider_name': 'Netflix'}]}}},
            }
        return mock

    os.environ['TMDB_API_KEY'] = 'test-key'
    try:
        with patch('catalog.requests.get', side_effect=fake_get):
            started = client.post(f'/api/room/{c2}/start', json={'host_session_id': h2})
        assert started.status_code == 200
    finally:
        os.environ['TMDB_API_KEY'] = ''

    movies = client.get(f'/api/room/{c2}/movies').get_json()
    assert len(movies) == 1
    assert movies[0]['cast'] == ['Lead Actor']
    assert movies[0]['director'] == 'Dir Name'
    assert movies[0]['whereToWatch'] == ['Netflix']
    with client.application.app_context():
        assert CatalogMovie.query.filter_by(tmdb_id=900001).count() == 1


def test_solo_mode_starts_immediately_without_lobby(client, socketio_app):
    app, socketio = socketio_app
    res = client.post(
        '/api/room/solo',
        json={'target_recommendations': 6, 'industry_filter': 'korean'},
    )
    assert res.status_code == 201
    data = res.get_json()
    assert data['is_solo'] is True
    assert len(data['movies']) == 6
    assert all(m['language'] == 'ko' for m in data['movies'])

    code, sid = data['room_code'], data['session_id']
    assert client.get(f'/api/room/{code}/status').get_json()['status'] == 'swiping'

    sc = socketio.test_client(app)
    sc.emit('join_room', {'room_code': code, 'session_id': sid})
    sc.get_received()
    sc.emit('swipe', {'room_code': code, 'session_id': sid, 'movie_id': data['movies'][0]['id'], 'action': 'right'})
    sc.emit('deck_empty', {'room_code': code, 'session_id': sid})
    events = [e['name'] for e in sc.get_received()]
    assert 'show_leaderboard' in events


def test_legacy_schema_migration_handles_reserved_cast_column(tmp_path):
    from sqlalchemy import create_engine, inspect, text
    from sqlalchemy.dialects import postgresql
    import app as app_mod

    db_file = tmp_path / 'legacy.db'
    engine = create_engine(f'sqlite:///{db_file}')
    with engine.begin() as conn:
        conn.execute(text('CREATE TABLE rooms (id INTEGER PRIMARY KEY, room_code VARCHAR(6), host_session_id VARCHAR(36), status VARCHAR(20))'))
        conn.execute(text('CREATE TABLE users (id INTEGER PRIMARY KEY, session_id VARCHAR(36), display_name VARCHAR(50), room_id INTEGER)'))
        conn.execute(text('CREATE TABLE room_movies (id INTEGER PRIMARY KEY, room_id INTEGER, tmdb_id INTEGER, title VARCHAR(255))'))

    app_mod._ensure_schema_columns(target_engine=engine)
    cols = {c['name'] for c in inspect(engine).get_columns('room_movies')}
    assert {'cast', 'genres', 'where_to_watch', 'is_vetoed', 'deck_order'}.issubset(cols)
    room_cols = {c['name'] for c in inspect(engine).get_columns('rooms')}
    assert {'is_solo', 'watch_region', 'round_number'}.issubset(room_cols)
    assert postgresql.dialect().identifier_preparer.quote('cast') == '"cast"'
