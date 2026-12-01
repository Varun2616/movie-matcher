def _setup_started_room(client, target=4):
    created = client.post('/api/room/create', json={'display_name': 'Host'}).get_json()
    code, host = created['room_code'], created['host_session_id']
    joined = client.post('/api/room/join', json={'room_code': code, 'display_name': 'Alice'}).get_json()
    alice = joined['session_id']
    client.put(f'/api/room/{code}/settings', json={'host_session_id': host, 'target_recommendations': target})
    assert client.post(f'/api/room/{code}/start', json={'host_session_id': host}).status_code == 200
    movies = client.get(f'/api/room/{code}/movies').get_json()
    return code, host, alice, movies


def test_idempotent_swipes_veto_cap_and_ranking(client, socketio_app):
    app, socketio = socketio_app
    code, host, alice, movies = _setup_started_room(client, target=5)

    sc_host = socketio.test_client(app)
    sc_alice = socketio.test_client(app)
    sc_host.emit('join_room', {'room_code': code, 'session_id': host})
    sc_alice.emit('join_room', {'room_code': code, 'session_id': alice})

    # Repeated swipes by Alice on movie 0 only count once
    for _ in range(4):
        sc_alice.emit('swipe', {'room_code': code, 'session_id': alice, 'movie_id': movies[0]['id'], 'action': 'right'})

    # Host likes movie 1, Alice vetos movie 1 (veto #1), then tries 3 more vetos -> max 3 enforced
    sc_host.emit('swipe', {'room_code': code, 'session_id': host, 'movie_id': movies[1]['id'], 'action': 'right'})
    sc_alice.emit('swipe', {'room_code': code, 'session_id': alice, 'movie_id': movies[1]['id'], 'action': 'veto'})
    sc_alice.emit('swipe', {'room_code': code, 'session_id': alice, 'movie_id': movies[2]['id'], 'action': 'veto'})
    sc_alice.emit('swipe', {'room_code': code, 'session_id': alice, 'movie_id': movies[3]['id'], 'action': 'veto'})
    # 4th veto must be rejected by server
    sc_alice.emit('swipe', {'room_code': code, 'session_id': alice, 'movie_id': movies[4]['id'], 'action': 'veto'})

    lb = client.get(f'/api/room/{code}/leaderboard').get_json()
    by_id = {m['id']: m for m in lb}
    assert by_id[movies[0]['id']]['score'] == 1
    assert by_id[movies[1]['id']]['is_vetoed'] is True
    assert by_id[movies[4]['id']]['is_vetoed'] is False
    # Vetoed films sink below non-vetoed films in leaderboard order
    non_vetoed_indices = [i for i, m in enumerate(lb) if not m['is_vetoed']]
    vetoed_indices = [i for i, m in enumerate(lb) if m['is_vetoed']]
    assert max(non_vetoed_indices) < min(vetoed_indices)

    # State endpoint reflects voted movies and 0 vetos left for Alice
    state = client.get(f'/api/room/{code}/state?session_id={alice}').get_json()
    assert state['vetos_left'] == 0
    assert movies[0]['id'] in state['voted_movie_ids']


def test_socket_authorization_tiebreaker_and_disconnect_completion(client, socketio_app):
    app, socketio = socketio_app
    code, host, alice, movies = _setup_started_room(client, target=4)

    sc_host = socketio.test_client(app)
    sc_alice = socketio.test_client(app)
    sc_stranger = socketio.test_client(app)
    sc_host.emit('join_room', {'room_code': code, 'session_id': host})
    sc_alice.emit('join_room', {'room_code': code, 'session_id': alice})
    sc_host.get_received()
    sc_alice.get_received()

    # Create a tie between movies[0] and movies[1], plus a veto on movies[2]
    sc_host.emit('swipe', {'room_code': code, 'session_id': host, 'movie_id': movies[0]['id'], 'action': 'right'})
    sc_host.emit('swipe', {'room_code': code, 'session_id': host, 'movie_id': movies[1]['id'], 'action': 'right'})
    sc_alice.emit('swipe', {'room_code': code, 'session_id': alice, 'movie_id': movies[2]['id'], 'action': 'veto'})

    # Unauthorized non-host/stranger cannot trigger tiebreaker or lobby reset
    sc_stranger.emit('start_tiebreaker', {'room_code': code, 'session_id': 'fake'})
    sc_alice.emit('return_to_lobby', {'room_code': code, 'session_id': alice})
    assert client.get(f'/api/room/{code}/status').get_json()['status'] == 'swiping'

    # Host triggers tiebreaker -> keeps only tied non-vetoed movies[0] and movies[1], resets scores to 0
    sc_host.emit('start_tiebreaker', {'room_code': code, 'session_id': host})
    assert client.get(f'/api/room/{code}/status').get_json()['status'] == 'tiebreaker'
    tie_movies = client.get(f'/api/room/{code}/movies').get_json()
    assert {m['id'] for m in tie_movies} == {movies[0]['id'], movies[1]['id']}
    assert all(m['score'] == 0 for m in tie_movies)

    # Vetos are ignored during tiebreaker
    sc_alice.emit('swipe', {'room_code': code, 'session_id': alice, 'movie_id': tie_movies[0]['id'], 'action': 'veto'})
    assert client.get(f'/api/room/{code}/movies').get_json()[0]['is_vetoed'] is False

    # Host finishes deck while Alice disconnects -> disconnect triggers show_leaderboard instead of deadlocking
    sc_host.get_received()
    sc_host.emit('deck_empty', {'room_code': code, 'session_id': host})
    assert not any(e['name'] == 'show_leaderboard' for e in sc_host.get_received())

    sc_alice.disconnect()
    assert any(e['name'] == 'show_leaderboard' for e in sc_host.get_received())

    # Host returns to lobby then closes room
    sc_host.emit('return_to_lobby', {'room_code': code, 'session_id': host})
    assert client.get(f'/api/room/{code}/status').get_json()['status'] == 'waiting'
    assert client.get(f'/api/room/{code}/movies').get_json() == []

    sc_host.emit('leave_room', {'room_code': code, 'session_id': host})
    assert client.get(f'/api/room/{code}/status').status_code == 404
