from flask import request
from flask_socketio import SocketIO, join_room, emit
from sqlalchemy.exc import IntegrityError
from models import db, Room, RoomMovie, User, SwipeVote

socketio = SocketIO()

MAX_VETOS_PER_USER = 3

# Maps socket.sid -> (room_code_upper, session_id) for presence tracking
_sid_sessions = {}


def _check_room_completion(room):
    """Emit show_leaderboard if every active user in the room has finished."""
    users = User.query.filter_by(room_id=room.id).all()
    if not users:
        return False
    connected_users = [u for u in users if u.is_connected]
    target_users = connected_users if connected_users else users
    if all(u.is_finished for u in target_users):
        emit('show_leaderboard', {'room_code': room.room_code}, to=room.room_code.upper())
        return True
    return False


def register_socket_events(sio):
    @sio.on('join_room')
    def handle_join_room(data):
        data = data or {}
        room_code = (data.get('room_code') or '').strip().upper()
        session_id = (data.get('session_id') or '').strip()
        if not room_code:
            return

        join_room(room_code)

        if session_id:
            _sid_sessions[request.sid] = (room_code, session_id)
            room = Room.query.filter_by(room_code=room_code).first()
            if room:
                user = User.query.filter_by(room_id=room.id, session_id=session_id).first()
                if user and not user.is_connected:
                    user.is_connected = True
                    try:
                        db.session.commit()
                        emit('player_joined', user.to_dict(), to=room_code)
                    except Exception:
                        db.session.rollback()

    @sio.on('disconnect')
    def handle_disconnect():
        entry = _sid_sessions.pop(request.sid, None)
        if not entry:
            return
        room_code, session_id = entry
        # Only mark disconnected if no other socket holds the same session_id
        still_online = any(
            sid_rc == room_code and sid_sess == session_id
            for sid_rc, sid_sess in _sid_sessions.values()
        )
        if still_online:
            return

        room = Room.query.filter_by(room_code=room_code).first()
        if not room:
            return
        user = User.query.filter_by(room_id=room.id, session_id=session_id).first()
        if user:
            user.is_connected = False
            try:
                db.session.commit()
                if room.status in ('swiping', 'tiebreaker'):
                    _check_room_completion(room)
            except Exception:
                db.session.rollback()

    @sio.on('start_swiping')
    def handle_start_swiping(data):
        """Authorized relay only if host already started the room via REST."""
        data = data or {}
        room_code = (data.get('room_code') or '').strip().upper()
        session_id = (data.get('session_id') or '').strip()
        if not room_code or not session_id:
            return

        room = Room.query.filter_by(room_code=room_code).first()
        if not room or room.host_session_id != session_id or room.status != 'swiping':
            return

        emit('game_started', {'status': 'swiping'}, to=room_code)

    @sio.on('swipe')
    def handle_swipe(data):
        data = data or {}
        room_code = (data.get('room_code') or '').strip().upper()
        session_id = (data.get('session_id') or '').strip()
        action = (data.get('action') or '').strip()
        try:
            movie_id = int(data.get('movie_id'))
        except (TypeError, ValueError):
            return

        if not room_code or not session_id or action not in ('right', 'left', 'veto'):
            return

        room = Room.query.filter_by(room_code=room_code).first()
        if not room or room.status not in ('swiping', 'tiebreaker'):
            return

        user = User.query.filter_by(room_id=room.id, session_id=session_id).first()
        if not user:
            return

        movie = RoomMovie.query.filter_by(id=movie_id, room_id=room.id).first()
        if not movie:
            return

        # Enforce tiebreaker & per-user veto rules server-side
        if action == 'veto':
            if room.status == 'tiebreaker' or user.vetos_used >= MAX_VETOS_PER_USER:
                return

        # Idempotent vote check: each user votes at most once per movie per round
        existing = SwipeVote.query.filter_by(
            room_movie_id=movie.id,
            user_session_id=session_id,
        ).first()
        if existing:
            return

        vote = SwipeVote(
            room_id=room.id,
            room_movie_id=movie.id,
            user_session_id=session_id,
            action=action,
        )

        try:
            db.session.add(vote)
            if action == 'right':
                RoomMovie.query.filter_by(id=movie.id).update(
                    {RoomMovie.score: RoomMovie.score + 1},
                    synchronize_session=False,
                )
            elif action == 'veto':
                RoomMovie.query.filter_by(id=movie.id).update(
                    {
                        RoomMovie.score: RoomMovie.score - 1,
                        RoomMovie.veto_count: RoomMovie.veto_count + 1,
                        RoomMovie.is_vetoed: True,
                    },
                    synchronize_session=False,
                )
                User.query.filter_by(id=user.id).update(
                    {User.vetos_used: User.vetos_used + 1},
                    synchronize_session=False,
                )
            db.session.commit()
        except IntegrityError:
            db.session.rollback()
        except Exception as exc:
            db.session.rollback()
            print(f"Error recording swipe: {exc}")

    @sio.on('deck_empty')
    def handle_deck_empty(data):
        data = data or {}
        room_code = (data.get('room_code') or '').strip().upper()
        session_id = (data.get('session_id') or '').strip()

        if not room_code or not session_id:
            return

        room = Room.query.filter_by(room_code=room_code).first()
        if not room or room.status not in ('swiping', 'tiebreaker'):
            return

        user = User.query.filter_by(session_id=session_id, room_id=room.id).first()
        if not user:
            return

        user.is_finished = True
        try:
            db.session.commit()
        except Exception as exc:
            db.session.rollback()
            print(f"Error updating user finished state: {exc}")
            return

        _check_room_completion(room)

    @sio.on('return_to_lobby')
    def handle_return_to_lobby(data):
        data = data or {}
        room_code = (data.get('room_code') or '').strip().upper()
        session_id = (data.get('session_id') or '').strip()
        if not room_code or not session_id:
            return

        room = Room.query.filter_by(room_code=room_code).first()
        if not room or room.host_session_id != session_id:
            return

        room.status = 'waiting'
        room.round_number = 1

        for u in User.query.filter_by(room_id=room.id).all():
            u.is_finished = False
            u.vetos_used = 0

        SwipeVote.query.filter_by(room_id=room.id).delete()
        RoomMovie.query.filter_by(room_id=room.id).delete()

        try:
            db.session.commit()
            emit('lobby_restarted', {'room_code': room_code}, to=room_code)
        except Exception as exc:
            db.session.rollback()
            print(f"Error resetting to lobby: {exc}")

    @sio.on('start_tiebreaker')
    def handle_start_tiebreaker(data):
        data = data or {}
        room_code = (data.get('room_code') or '').strip().upper()
        session_id = (data.get('session_id') or '').strip()
        if not room_code or not session_id:
            return

        room = Room.query.filter_by(room_code=room_code).first()
        if not room or room.host_session_id != session_id:
            return
        if room.status not in ('swiping', 'tiebreaker'):
            return

        contenders = RoomMovie.query.filter_by(room_id=room.id, is_vetoed=False).all()
        if len(contenders) < 2:
            return

        max_score = max(m.score for m in contenders)
        tied_ids = {m.id for m in contenders if m.score == max_score}
        if len(tied_ids) < 2:
            return

        SwipeVote.query.filter_by(room_id=room.id).delete()

        all_movies = RoomMovie.query.filter_by(room_id=room.id).all()
        order = 0
        for m in all_movies:
            if m.id not in tied_ids:
                db.session.delete(m)
            else:
                m.score = 0
                m.deck_order = order
                order += 1

        room.status = 'tiebreaker'
        room.round_number = (room.round_number or 1) + 1

        for u in User.query.filter_by(room_id=room.id).all():
            u.is_finished = False
            u.vetos_used = 0

        try:
            db.session.commit()
            emit('tiebreaker_started', {'status': 'tiebreaker'}, to=room_code)
        except Exception as exc:
            db.session.rollback()
            print(f"Error starting tiebreaker: {exc}")

    @sio.on('leave_room')
    def handle_leave_room(data):
        data = data or {}
        room_code = (data.get('room_code') or '').strip().upper()
        session_id = (data.get('session_id') or '').strip()

        if not room_code or not session_id:
            return

        room = Room.query.filter_by(room_code=room_code).first()
        if not room:
            return

        if room.host_session_id == session_id:
            try:
                db.session.delete(room)
                db.session.commit()
                emit('room_closed', {'room_code': room_code}, to=room_code)
            except Exception as exc:
                db.session.rollback()
                print(f"Error deleting room: {exc}")
        else:
            user = User.query.filter_by(session_id=session_id, room_id=room.id).first()
            if user:
                try:
                    db.session.delete(user)
                    db.session.commit()
                    emit('player_left', {'session_id': session_id}, to=room_code)
                    if room.status in ('swiping', 'tiebreaker'):
                        _check_room_completion(room)
                except Exception as exc:
                    db.session.rollback()
                    print(f"Error deleting user: {exc}")
