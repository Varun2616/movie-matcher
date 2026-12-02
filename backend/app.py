import gevent.monkey
gevent.monkey.patch_all()

import os
from dotenv import load_dotenv
from flask import Flask, jsonify
from flask_cors import CORS
from sqlalchemy import inspect, text

from catalog import seed_catalog_if_needed
from models import db
from routes.room import room_bp
from sockets import socketio, register_socket_events

load_dotenv()


def _ensure_schema_columns(target_engine=None):
    """Add new columns idempotently on existing SQLite/PostgreSQL tables."""
    engine = target_engine or db.engine
    inspector = inspect(engine)
    dialect = engine.dialect.name
    preparer = engine.dialect.identifier_preparer
    json_type = 'JSONB' if dialect == 'postgresql' else 'JSON'

    migrations = {
        'rooms': [
            ('watch_region', "VARCHAR(10) NOT NULL DEFAULT 'IN'"),
            ('round_number', "INTEGER NOT NULL DEFAULT 1"),
            ('is_solo', "BOOLEAN NOT NULL DEFAULT FALSE"),
        ],
        'users': [
            ('vetos_used', "INTEGER NOT NULL DEFAULT 0"),
            ('is_connected', "BOOLEAN NOT NULL DEFAULT TRUE"),
        ],
        'room_movies': [
            ('backdrop_path', "VARCHAR(255)"),
            ('tagline', "VARCHAR(500) DEFAULT ''"),
            ('runtime', "INTEGER"),
            ('original_language', "VARCHAR(20) DEFAULT ''"),
            ('industry', "VARCHAR(50) DEFAULT ''"),
            ('genres', f"{json_type}"),
            ('cast', f"{json_type}"),
            ('director', "VARCHAR(255) DEFAULT ''"),
            ('where_to_watch', f"{json_type}"),
            ('veto_count', "INTEGER NOT NULL DEFAULT 0"),
            ('is_vetoed', "BOOLEAN NOT NULL DEFAULT FALSE"),
            ('deck_order', "INTEGER NOT NULL DEFAULT 0"),
        ],
    }

    existing_tables = set(inspector.get_table_names())
    with engine.begin() as conn:
        for table_name, cols in migrations.items():
            if table_name not in existing_tables:
                continue
            existing_cols = {col['name'] for col in inspector.get_columns(table_name)}
            q_table = preparer.quote(table_name)
            for col_name, col_def in cols:
                if col_name not in existing_cols:
                    q_col = preparer.quote(col_name)
                    stmt = text(f'ALTER TABLE {q_table} ADD COLUMN {q_col} {col_def}')
                    conn.execute(stmt)


def create_app():
    app = Flask(__name__)

    frontend_url = os.environ.get('FRONTEND_URL', 'http://localhost:5173')
    allowed_origins = [origin.strip() for origin in frontend_url.split(',') if origin.strip()]
    if 'http://localhost:5173' not in allowed_origins:
        allowed_origins.append('http://localhost:5173')

    CORS(app, resources={r"/api/*": {"origins": allowed_origins}})

    database_url = os.environ.get('DATABASE_URL') or 'sqlite:///movie_matcher.db'
    app.config['SQLALCHEMY_DATABASE_URI'] = database_url
    app.config['SQLALCHEMY_TRACK_MODIFICATIONS'] = False

    db.init_app(app)
    socketio.init_app(app, cors_allowed_origins=allowed_origins, async_mode='gevent')
    register_socket_events(socketio)

    app.register_blueprint(room_bp)

    @app.route('/api/health', methods=['GET'])
    def health_check():
        return jsonify({"status": "healthy", "service": "movie-matcher-api"}), 200

    with app.app_context():
        try:
            db.create_all()
        except Exception as exc:
            db.session.rollback()
            print(f"Database create_all error: {exc}")

        try:
            _ensure_schema_columns()
        except Exception as exc:
            db.session.rollback()
            print(f"Database schema migration error: {exc}")

        try:
            seeded = seed_catalog_if_needed()
            if seeded:
                print(f"Seeded {seeded} movies into catalog_movies.")
        except Exception as exc:
            db.session.rollback()
            print(f"Catalog seeding error: {exc}")

    return app


app = create_app()

if __name__ == '__main__':
    socketio.run(app, debug=True, use_reloader=False, host='0.0.0.0', port=5000)
