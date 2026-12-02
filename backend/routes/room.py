import os
import random
import string
import uuid
from flask import Blueprint, request, jsonify
from catalog import build_diverse_deck, INDUSTRY_TMDB_PARAMS
from models import db, CatalogMovie, Room, User, RoomMovie, SwipeVote

room_bp = Blueprint('room', __name__, url_prefix='/api/room')

MAX_VETOS_PER_USER = 3


def generate_room_code(length=6):
    """Generate a random uppercase alphanumeric string of fixed length."""
    letters_and_digits = string.ascii_uppercase + string.digits
    return ''.join(random.choice(letters_and_digits) for _ in range(length))


def _broadcast(event, payload, room_code):
    try:
        from sockets import socketio
        socketio.emit(event, payload, to=room_code.upper())
    except Exception as exc:
        print(f"Socket broadcast error ({event}): {exc}")


def _insert_room_movies(room_id, selected_movies):
    """Persist ordered RoomMovie rows from a built deck and return the created ORM objects."""
    inserted = []
    for order_idx, m in enumerate(selected_movies):
        room_movie = RoomMovie(
            room_id=room_id,
            tmdb_id=m['tmdb_id'],
            title=m.get('title', 'Unknown'),
            release_year=m.get('release_year'),
            poster_path=m.get('poster_path'),
            backdrop_path=m.get('backdrop_path'),
            overview=m.get('overview', ''),
            tagline=m.get('tagline', ''),
            vote_average=m.get('vote_average'),
            runtime=m.get('runtime'),
            original_language=m.get('original_language', ''),
            industry=m.get('industry', ''),
            genres=m.get('genres', []),
            cast=m.get('cast', []),
            director=m.get('director', ''),
            where_to_watch=m.get('where_to_watch', []),
            deck_order=order_idx,
        )
        db.session.add(room_movie)
        inserted.append(room_movie)
    return inserted


@room_bp.route('/catalog-stats', methods=['GET'])
def get_catalog_stats():
    """Return real counts from the persistent movie catalog."""
    total = CatalogMovie.query.count()
    return jsonify({
        'total_movies': total,
        'industries': sorted(INDUSTRY_TMDB_PARAMS.keys()),
    }), 200


@room_bp.route('/create', methods=['POST'])
def create_room():
    """Create a room in 'waiting' status."""
    data = request.get_json(silent=True) or {}
    host_name = str(data.get('display_name') or 'Host').strip()
    if not host_name:
        host_name = 'Host'
    if len(host_name) > 50:
        return jsonify({"error": "Display name must be 50 characters or fewer"}), 400

    try:
        while True:
            code = generate_room_code()
            if not Room.query.filter_by(room_code=code).first():
                break

        host_session_id = str(uuid.uuid4())
        new_room = Room(
            room_code=code,
            host_session_id=host_session_id,
            status='waiting',
        )
        db.session.add(new_room)
        db.session.commit()

        host_user = User(
            session_id=host_session_id,
            display_name=host_name,
            room_id=new_room.id,
        )
        db.session.add(host_user)
        db.session.commit()

        return jsonify({
            "room_code": code,
            "host_session_id": host_session_id,
            "display_name": host_name,
            "message": "Room created successfully",
        }), 201
    except Exception as exc:
        db.session.rollback()
        return jsonify({"error": "Failed to create room", "details": str(exc)}), 500


@room_bp.route('/solo', methods=['POST'])
def create_solo_session():
    """Start an instant single-player screening deck without a waiting lobby."""
    data = request.get_json(silent=True)
    if data is None:
        data = {}
    if not isinstance(data, dict):
        return jsonify({"error": "Request body must be a JSON object"}), 400

    try:
        target_recs = int(data.get('target_recommendations', 15))
    except (TypeError, ValueError):
        return jsonify({"error": "target_recommendations must be an integer"}), 400
    target_recs = max(1, min(100, target_recs))

    region = str(data.get('watch_region') or 'IN').strip().upper()[:10]
    if region not in ('IN', 'US', 'GB', 'KR', 'JP'):
        region = 'IN'

    try:
        while True:
            code = generate_room_code()
            if not Room.query.filter_by(room_code=code).first():
                break

        session_id = str(uuid.uuid4())
        solo_room = Room(
            room_code=code,
            host_session_id=session_id,
            status='swiping',
            is_solo=True,
            target_recommendations=target_recs,
            industry_filter=str(data.get('industry_filter') or '')[:255],
            language_filter=str(data.get('language_filter') or '')[:255],
            provider_filter=str(data.get('provider_filter') or '')[:255],
            genre_filter=str(data.get('genre_filter') or '')[:255],
            runtime_limit=bool(data.get('runtime_limit', False)),
            watch_region=region,
            round_number=1,
        )
        db.session.add(solo_room)
        db.session.flush()

        solo_user = User(
            session_id=session_id,
            display_name='Solo',
            room_id=solo_room.id,
        )
        db.session.add(solo_user)

        api_key = os.environ.get('TMDB_API_KEY')
        selected_movies = build_diverse_deck(solo_room, api_key=api_key)
        if not selected_movies:
            db.session.rollback()
            return jsonify({
                "error": "No films matched that combination of filters. Broaden one filter and try again."
            }), 400

        inserted_movies = _insert_room_movies(solo_room.id, selected_movies)

        db.session.commit()
        return jsonify({
            "room_code": code,
            "session_id": session_id,
            "display_name": "Solo",
            "is_host": True,
            "is_solo": True,
            "movies": [m.to_dict() for m in inserted_movies],
            "vetos_left": MAX_VETOS_PER_USER,
        }), 201
    except Exception as exc:
        db.session.rollback()
        return jsonify({"error": "Failed to start solo session", "details": str(exc)}), 500


@room_bp.route('/join', methods=['POST'])
def join_room():
    data = request.get_json(silent=True) or {}

    raw_code = str(data.get('room_code') or '').strip().upper()
    display_name = str(data.get('display_name') or '').strip()

    if not raw_code or not display_name:
        return jsonify({"error": "Enter both a 6-character room code and your name."}), 400
    if len(raw_code) > 6:
        return jsonify({"error": "Room code must be 6 characters."}), 400
    if len(display_name) > 50:
        return jsonify({"error": "Display name must be 50 characters or fewer."}), 400

    room = Room.query.filter_by(room_code=raw_code).first()
    if not room:
        return jsonify({"error": "Room not found. Check the code with your host."}), 404

    if room.status != 'waiting':
        return jsonify({"error": "This screening has already started."}), 403

    user_session_id = str(uuid.uuid4())
    new_user = User(
        session_id=user_session_id,
        display_name=display_name,
        room_id=room.id,
    )

    try:
        db.session.add(new_user)
        db.session.commit()
        _broadcast('player_joined', new_user.to_dict(), raw_code)
        return jsonify({
            "status": "success",
            "session_id": user_session_id,
            "display_name": display_name,
            "room_code": raw_code,
            "message": "Successfully joined the room",
        }), 200
    except Exception as exc:
        db.session.rollback()
        return jsonify({"error": "Failed to join room", "details": str(exc)}), 500


@room_bp.route('/<room_code>/state', methods=['GET'])
def get_room_state(room_code):
    """Restore full room, user, deck, and remaining votes for refresh/reconnect."""
    room = Room.query.filter_by(room_code=room_code.strip().upper()).first()
    if not room:
        return jsonify({"error": "Room not found"}), 404

    session_id = request.args.get('session_id', '').strip()
    user = None
    if session_id:
        user = User.query.filter_by(room_id=room.id, session_id=session_id).first()
        if not user:
            return jsonify({"error": "Session is no longer active in this room"}), 404

    players = (
        User.query.filter(User.room_id == room.id, User.session_id != room.host_session_id)
        .order_by(User.joined_at.asc())
        .all()
    )
    host_user = User.query.filter_by(room_id=room.id, session_id=room.host_session_id).first()
    all_users = User.query.filter_by(room_id=room.id).all()

    voted_ids = []
    if user:
        voted_ids = [
            v.room_movie_id
            for v in SwipeVote.query.filter_by(room_id=room.id, user_session_id=user.session_id).all()
        ]

    movies = (
        RoomMovie.query.filter_by(room_id=room.id)
        .order_by(RoomMovie.deck_order.asc(), RoomMovie.id.asc())
        .all()
    )

    all_finished = bool(all_users) and all(u.is_finished or not u.is_connected for u in all_users)

    return jsonify({
        "room": room.to_dict(),
        "user": user.to_dict() if user else None,
        "host_name": host_user.display_name if host_user else 'Host',
        "players": [p.to_dict() for p in players],
        "movies": [m.to_dict() for m in movies],
        "voted_movie_ids": voted_ids,
        "vetos_left": max(0, MAX_VETOS_PER_USER - (user.vetos_used if user else 0)),
        "all_finished": all_finished,
    }), 200


@room_bp.route('/<room_code>/players', methods=['GET'])
def get_room_players(room_code):
    """Return the list of players currently in the room."""
    room = Room.query.filter_by(room_code=room_code.strip().upper()).first()
    if not room:
        return jsonify({"error": "Room not found"}), 404

    host_user = User.query.filter_by(room_id=room.id, session_id=room.host_session_id).first()
    users = (
        User.query.filter(User.room_id == room.id, User.session_id != room.host_session_id)
        .order_by(User.joined_at.asc())
        .all()
    )
    return jsonify({
        "host_name": host_user.display_name if host_user else 'Host',
        "players": [u.to_dict() for u in users],
        "count": len(users),
    }), 200


@room_bp.route('/<room_code>/status', methods=['GET'])
def get_room_status(room_code):
    """Return the current status and settings of the room."""
    room = Room.query.filter_by(room_code=room_code.strip().upper()).first()
    if not room:
        return jsonify({"error": "Room not found"}), 404

    return jsonify(room.to_dict()), 200


@room_bp.route('/<room_code>/settings', methods=['PUT'])
def update_room_settings(room_code):
    """Host can update room settings while in 'waiting' status."""
    room = Room.query.filter_by(room_code=room_code.strip().upper()).first()
    if not room:
        return jsonify({"error": "Room not found"}), 404

    data = request.get_json(silent=True)
    if not isinstance(data, dict):
        return jsonify({"error": "Request body must be a JSON object"}), 400

    host_session_id = data.get('host_session_id')
    if host_session_id != room.host_session_id:
        return jsonify({"error": "Only the host can update settings"}), 403

    if room.status != 'waiting':
        return jsonify({"error": "Cannot change settings after swiping has started"}), 403

    if 'target_recommendations' in data:
        try:
            val = int(data['target_recommendations'])
        except (TypeError, ValueError):
            return jsonify({"error": "target_recommendations must be an integer"}), 400
        room.target_recommendations = max(1, min(100, val))

    if 'industry_filter' in data:
        room.industry_filter = str(data['industry_filter'] or '')[:255]
    if 'language_filter' in data:
        room.language_filter = str(data['language_filter'] or '')[:255]
    if 'provider_filter' in data:
        room.provider_filter = str(data['provider_filter'] or '')[:255]
    if 'genre_filter' in data:
        room.genre_filter = str(data['genre_filter'] or '')[:255]
    if 'runtime_limit' in data:
        room.runtime_limit = bool(data['runtime_limit'])
    if 'watch_region' in data:
        region = str(data['watch_region'] or 'IN').strip().upper()[:10]
        if region in ('IN', 'US', 'GB', 'KR', 'JP'):
            room.watch_region = region

    try:
        db.session.commit()
        payload = room.to_dict()
        _broadcast('settings_updated', payload, room.room_code)
        return jsonify(payload), 200
    except Exception as exc:
        db.session.rollback()
        return jsonify({"error": "Failed to update settings", "details": str(exc)}), 500


@room_bp.route('/<room_code>/start', methods=['POST'])
def start_room(room_code):
    """Host triggers the start of swiping using the anti-repetition catalog + TMDB deck builder."""
    room = Room.query.filter_by(room_code=room_code.strip().upper()).first()
    if not room:
        return jsonify({"error": "Room not found"}), 404

    data = request.get_json(silent=True) or {}
    host_session_id = data.get('host_session_id')

    if host_session_id != room.host_session_id:
        return jsonify({"error": "Only the host can start the room"}), 403

    if room.status != 'waiting':
        return jsonify({"error": "Room has already started"}), 400

    try:
        api_key = os.environ.get('TMDB_API_KEY')
        selected_movies = build_diverse_deck(room, api_key=api_key)

        if not selected_movies:
            return jsonify({
                "error": "No films matched that combination of filters. Broaden one filter and try again."
            }), 400

        # Clear any stale movies/votes if restarting cleanly
        SwipeVote.query.filter_by(room_id=room.id).delete()
        RoomMovie.query.filter_by(room_id=room.id).delete()

        _insert_room_movies(room.id, selected_movies)

        for u in User.query.filter_by(room_id=room.id).all():
            u.is_finished = False
            u.vetos_used = 0

        room.status = 'swiping'
        room.round_number = 1
        db.session.commit()

        _broadcast('game_started', {'status': 'swiping', 'count': len(selected_movies)}, room.room_code)
        return jsonify({
            "status": "swiping",
            "count": len(selected_movies),
            "message": "Screening started.",
        }), 200
    except Exception as exc:
        db.session.rollback()
        return jsonify({"error": "Failed to start room", "details": str(exc)}), 500


@room_bp.route('/<room_code>/movies', methods=['GET'])
def get_room_movies(room_code):
    room = Room.query.filter_by(room_code=room_code.strip().upper()).first()
    if not room:
        return jsonify({"error": "Room not found"}), 404

    movies = (
        RoomMovie.query.filter_by(room_id=room.id)
        .order_by(RoomMovie.deck_order.asc(), RoomMovie.id.asc())
        .all()
    )
    return jsonify([m.to_dict() for m in movies]), 200


@room_bp.route('/<room_code>/leaderboard', methods=['GET'])
def get_leaderboard(room_code):
    room = Room.query.filter_by(room_code=room_code.strip().upper()).first()
    if not room:
        return jsonify({"error": "Room not found"}), 404

    # Non-vetoed movies always rank above vetoed movies, then by score DESC, then TMDB rating DESC
    movies = (
        RoomMovie.query.filter_by(room_id=room.id)
        .order_by(RoomMovie.is_vetoed.asc(), RoomMovie.score.desc(), RoomMovie.vote_average.desc())
        .all()
    )
    return jsonify([m.to_dict() for m in movies]), 200
