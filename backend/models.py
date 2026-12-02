from datetime import datetime, timezone
from flask_sqlalchemy import SQLAlchemy

db = SQLAlchemy()


def utcnow():
    return datetime.now(timezone.utc).replace(tzinfo=None)


class CatalogMovie(db.Model):
    __tablename__ = 'catalog_movies'

    id = db.Column(db.Integer, primary_key=True)
    tmdb_id = db.Column(db.Integer, unique=True, index=True, nullable=False)
    title = db.Column(db.String(255), nullable=False)
    release_year = db.Column(db.Integer, index=True)
    poster_path = db.Column(db.String(255))
    backdrop_path = db.Column(db.String(255))
    overview = db.Column(db.Text, default='')
    tagline = db.Column(db.String(500), default='')
    vote_average = db.Column(db.Float, default=0.0)
    popularity = db.Column(db.Float, default=0.0)
    runtime = db.Column(db.Integer)
    original_language = db.Column(db.String(20), default='', index=True)
    industry = db.Column(db.String(50), default='', index=True)
    genre_ids = db.Column(db.JSON, default=list)
    genres = db.Column(db.JSON, default=list)
    cast = db.Column(db.JSON, default=list)
    director = db.Column(db.String(255), default='')
    where_to_watch = db.Column(db.JSON, default=list)
    provider_ids = db.Column(db.JSON, default=list)
    times_shown = db.Column(db.Integer, default=0, nullable=False)
    last_shown_at = db.Column(db.DateTime)

    def to_movie_payload(self):
        return {
            'tmdb_id': self.tmdb_id,
            'title': self.title,
            'release_year': self.release_year,
            'poster_path': self.poster_path,
            'backdrop_path': self.backdrop_path,
            'overview': self.overview or '',
            'tagline': self.tagline or '',
            'vote_average': self.vote_average,
            'popularity': self.popularity or 0.0,
            'runtime': self.runtime,
            'original_language': self.original_language or '',
            'industry': self.industry or '',
            'genre_ids': self.genre_ids or [],
            'genres': self.genres or [],
            'cast': self.cast or [],
            'director': self.director or '',
            'where_to_watch': self.where_to_watch or [],
        }


class Room(db.Model):
    __tablename__ = 'rooms'

    id = db.Column(db.Integer, primary_key=True)
    room_code = db.Column(db.String(6), unique=True, index=True, nullable=False)
    host_session_id = db.Column(db.String(36), nullable=False)
    status = db.Column(db.String(20), default='waiting', nullable=False)
    target_recommendations = db.Column(db.Integer, default=10, nullable=False)
    industry_filter = db.Column(db.String(255), default='', nullable=False)
    language_filter = db.Column(db.String(255), default='', nullable=False)
    provider_filter = db.Column(db.String(255), default='', nullable=False)
    genre_filter = db.Column(db.String(255), default='', nullable=False)
    runtime_limit = db.Column(db.Boolean, default=False, nullable=False)
    watch_region = db.Column(db.String(10), default='IN', nullable=False)
    round_number = db.Column(db.Integer, default=1, nullable=False)
    is_solo = db.Column(db.Boolean, default=False, nullable=False)
    created_at = db.Column(db.DateTime, default=utcnow, nullable=False)

    users = db.relationship('User', backref='room', lazy=True, cascade="all, delete-orphan")
    movies = db.relationship('RoomMovie', backref='room', lazy=True, cascade="all, delete-orphan")
    votes = db.relationship('SwipeVote', backref='room', lazy=True, cascade="all, delete-orphan")

    def to_dict(self):
        return {
            'id': self.id,
            'room_code': self.room_code,
            'host_session_id': self.host_session_id,
            'status': self.status,
            'target_recommendations': self.target_recommendations,
            'industry_filter': self.industry_filter,
            'language_filter': self.language_filter,
            'provider_filter': self.provider_filter,
            'genre_filter': self.genre_filter,
            'runtime_limit': self.runtime_limit,
            'watch_region': self.watch_region,
            'round_number': self.round_number,
            'is_solo': self.is_solo,
            'created_at': self.created_at.isoformat()
        }


class User(db.Model):
    __tablename__ = 'users'

    id = db.Column(db.Integer, primary_key=True)
    session_id = db.Column(db.String(36), unique=True, nullable=False)
    display_name = db.Column(db.String(50), nullable=False)
    room_id = db.Column(db.Integer, db.ForeignKey('rooms.id'), nullable=False)
    joined_at = db.Column(db.DateTime, default=utcnow, nullable=False)
    is_finished = db.Column(db.Boolean, default=False, nullable=False)
    vetos_used = db.Column(db.Integer, default=0, nullable=False)
    is_connected = db.Column(db.Boolean, default=True, nullable=False)

    def to_dict(self):
        return {
            'id': self.id,
            'session_id': self.session_id,
            'display_name': self.display_name,
            'room_id': self.room_id,
            'is_finished': self.is_finished,
            'vetos_used': self.vetos_used,
            'is_connected': self.is_connected,
            'joined_at': self.joined_at.isoformat()
        }


class RoomMovie(db.Model):
    __tablename__ = 'room_movies'
    __table_args__ = (
        db.UniqueConstraint('room_id', 'tmdb_id', name='uq_room_movie_tmdb'),
    )

    id = db.Column(db.Integer, primary_key=True)
    room_id = db.Column(db.Integer, db.ForeignKey('rooms.id'), nullable=False)
    tmdb_id = db.Column(db.Integer, nullable=False)
    title = db.Column(db.String(255), nullable=False)
    release_year = db.Column(db.Integer)
    poster_path = db.Column(db.String(255))
    backdrop_path = db.Column(db.String(255))
    overview = db.Column(db.Text)
    tagline = db.Column(db.String(500), default='')
    vote_average = db.Column(db.Float)
    runtime = db.Column(db.Integer)
    original_language = db.Column(db.String(20), default='')
    industry = db.Column(db.String(50), default='')
    genres = db.Column(db.JSON, default=list)
    cast = db.Column(db.JSON, default=list)
    director = db.Column(db.String(255), default='')
    where_to_watch = db.Column(db.JSON, default=list)
    score = db.Column(db.Integer, default=0, nullable=False)
    veto_count = db.Column(db.Integer, default=0, nullable=False)
    is_vetoed = db.Column(db.Boolean, default=False, nullable=False)
    deck_order = db.Column(db.Integer, default=0, nullable=False)

    votes = db.relationship('SwipeVote', backref='room_movie', lazy=True, cascade="all, delete-orphan")

    def to_dict(self):
        return {
            'id': self.id,
            'tmdb_id': self.tmdb_id,
            'title': self.title,
            'year': self.release_year,
            'poster_path': self.poster_path,
            'thumbnail': f"https://image.tmdb.org/t/p/w780{self.poster_path}" if self.poster_path else None,
            'backdrop': f"https://image.tmdb.org/t/p/w1280{self.backdrop_path}" if self.backdrop_path else None,
            'overview': self.overview or '',
            'tagline': self.tagline or '',
            'vote_average': self.vote_average,
            'runtime': self.runtime,
            'language': self.original_language or '',
            'industry': self.industry or '',
            'genres': self.genres or [],
            'cast': self.cast or [],
            'director': self.director or '',
            'whereToWatch': self.where_to_watch or [],
            'score': self.score,
            'veto_count': self.veto_count,
            'is_vetoed': self.is_vetoed,
            'deck_order': self.deck_order,
        }


class SwipeVote(db.Model):
    __tablename__ = 'swipe_votes'
    __table_args__ = (
        db.UniqueConstraint('room_movie_id', 'user_session_id', name='uq_vote_movie_user'),
    )

    id = db.Column(db.Integer, primary_key=True)
    room_id = db.Column(db.Integer, db.ForeignKey('rooms.id'), nullable=False, index=True)
    room_movie_id = db.Column(db.Integer, db.ForeignKey('room_movies.id'), nullable=False, index=True)
    user_session_id = db.Column(db.String(36), nullable=False, index=True)
    action = db.Column(db.String(10), nullable=False)
    created_at = db.Column(db.DateTime, default=utcnow, nullable=False)
