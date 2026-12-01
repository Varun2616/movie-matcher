import json
import os
import random
from concurrent.futures import ThreadPoolExecutor, as_completed
import requests
from models import db, CatalogMovie, Room, RoomMovie, utcnow

TMDB_BASE_URL = 'https://api.themoviedb.org/3'

INDUSTRY_TMDB_PARAMS = {
    'hollywood': {'with_original_language': 'en', 'region': 'US'},
    'bollywood': {'with_original_language': 'hi', 'region': 'IN'},
    'kollywood': {'with_original_language': 'ta', 'region': 'IN'},
    'malayalam': {'with_original_language': 'ml', 'region': 'IN'},
    'tollywood': {'with_original_language': 'te', 'region': 'IN'},
    'korean': {'with_original_language': 'ko', 'region': 'KR'},
    'indonesian': {'with_original_language': 'id', 'region': 'ID'},
    'japanese': {'with_original_language': 'ja', 'region': 'JP'},
    'world': {'with_original_language': 'fr|es|it|de'},
}

GENRE_ID_TO_NAME = {
    28: 'Action',
    12: 'Adventure',
    16: 'Animation',
    35: 'Comedy',
    80: 'Crime',
    99: 'Documentary',
    18: 'Drama',
    10751: 'Family',
    14: 'Fantasy',
    36: 'History',
    27: 'Horror',
    10402: 'Music',
    9648: 'Mystery',
    10749: 'Romance',
    878: 'Science Fiction',
    53: 'Thriller',
    10752: 'War',
    37: 'Western',
}

ERA_WINDOWS = [
    ('1980-01-01', '1999-12-31'),
    ('2000-01-01', '2012-12-31'),
    ('2013-01-01', '2020-12-31'),
    ('2021-01-01', '2026-12-31'),
]


def _parse_csv(value):
    return [item.strip() for item in (value or '').split(',') if item.strip()]


def seed_catalog_if_needed():
    """Seed CatalogMovie from backend/data/movies_catalog.json idempotently."""
    seed_path = os.path.join(os.path.dirname(__file__), 'data', 'movies_catalog.json')
    if not os.path.exists(seed_path):
        return 0

    with open(seed_path, 'r', encoding='utf-8') as f:
        rows = json.load(f)

    existing_ids = {
        row[0] for row in db.session.query(CatalogMovie.tmdb_id).all()
    }

    added = 0
    for item in rows:
        tid = item.get('tmdb_id')
        if not tid or tid in existing_ids:
            continue
        existing_ids.add(tid)
        db.session.add(CatalogMovie(
            tmdb_id=tid,
            title=item.get('title', 'Untitled'),
            release_year=item.get('release_year'),
            poster_path=item.get('poster_path'),
            backdrop_path=item.get('backdrop_path'),
            overview=item.get('overview', ''),
            tagline=item.get('tagline', ''),
            vote_average=item.get('vote_average', 0.0),
            popularity=item.get('popularity', 0.0),
            runtime=item.get('runtime'),
            original_language=item.get('original_language', ''),
            industry=item.get('industry', ''),
            genre_ids=item.get('genre_ids', []),
            genres=item.get('genres', []),
            cast=item.get('cast', []),
            director=item.get('director', ''),
            where_to_watch=item.get('where_to_watch', []),
            provider_ids=item.get('provider_ids', []),
        ))
        added += 1

    if added:
        db.session.commit()
    return added


def _matches_catalog_filters(movie, industries, languages, provider_ids, genre_ids, runtime_limit):
    if industries and movie.industry not in industries:
        # Also allow matching by language when industry tag differs (e.g. cached global films)
        industry_langs = set()
        for ind in industries:
            lang_spec = INDUSTRY_TMDB_PARAMS.get(ind, {}).get('with_original_language', '')
            industry_langs.update(lang_spec.split('|'))
        if movie.original_language not in industry_langs:
            return False

    if languages and movie.original_language not in languages:
        return False

    if genre_ids:
        movie_genres = set(movie.genre_ids or [])
        if not movie_genres.intersection(genre_ids):
            return False

    if provider_ids:
        movie_providers = set(movie.provider_ids or [])
        if not movie_providers.intersection(provider_ids):
            return False

    if runtime_limit and movie.runtime and movie.runtime > 120:
        return False

    return True


def _fetch_tmdb_discover(api_key, industry=None, language='', providers='', genres='', runtime_limit=False, watch_region='IN'):
    """Fetch diverse TMDB candidates across popularity, acclaim, and era slices."""
    strategies = [
        {'sort_by': 'popularity.desc', 'page': random.randint(1, 12), 'vote_count.gte': 60},
        {'sort_by': 'vote_average.desc', 'page': random.randint(1, 6), 'vote_count.gte': 200 if industry in (None, 'hollywood') else 30},
    ]
    era_start, era_end = random.choice(ERA_WINDOWS)
    strategies.append({
        'sort_by': 'popularity.desc',
        'page': random.randint(1, 4),
        'primary_release_date.gte': era_start,
        'primary_release_date.lte': era_end,
        'vote_count.gte': 40,
    })

    results = []
    seen = set()
    for strat in strategies:
        params = {
            'api_key': api_key,
            'include_adult': 'false',
            'include_video': 'false',
            **strat,
        }
        if industry and industry in INDUSTRY_TMDB_PARAMS:
            params.update(INDUSTRY_TMDB_PARAMS[industry])
        if language:
            params['with_original_language'] = language.replace(',', '|')
        if providers:
            params['with_watch_providers'] = providers.replace(',', '|')
            params['watch_region'] = watch_region or 'IN'
        if genres:
            params['with_genres'] = genres.replace(',', '|')
        if runtime_limit:
            params['with_runtime.lte'] = 120

        try:
            resp = requests.get(f'{TMDB_BASE_URL}/discover/movie', params=params, timeout=6)
            resp.raise_for_status()
            for item in resp.json().get('results', []):
                tid = item.get('id')
                if not tid or tid in seen or not item.get('poster_path'):
                    continue
                seen.add(tid)
                rd = item.get('release_date') or ''
                year = int(rd[:4]) if len(rd) >= 4 and rd[:4].isdigit() else None
                gids = item.get('genre_ids') or []
                results.append({
                    'tmdb_id': tid,
                    'title': item.get('title', 'Unknown'),
                    'release_year': year,
                    'poster_path': item.get('poster_path'),
                    'backdrop_path': item.get('backdrop_path'),
                    'overview': (item.get('overview') or '').strip(),
                    'tagline': '',
                    'vote_average': round(float(item.get('vote_average') or 0.0), 2),
                    'popularity': round(float(item.get('popularity') or 0.0), 2),
                    'runtime': None,
                    'original_language': item.get('original_language', ''),
                    'industry': industry or '',
                    'genre_ids': gids,
                    'genres': [GENRE_ID_TO_NAME[g] for g in gids if g in GENRE_ID_TO_NAME],
                    'cast': [],
                    'director': '',
                    'where_to_watch': [],
                    'provider_ids': [],
                    '_needs_enrichment': True,
                })
        except requests.RequestException as exc:
            print(f"TMDB discover error: {exc}")

    return results


def _enrich_single_tmdb_movie(api_key, candidate, watch_region='IN'):
    tid = candidate['tmdb_id']
    try:
        resp = requests.get(
            f'{TMDB_BASE_URL}/movie/{tid}',
            params={'api_key': api_key, 'append_to_response': 'credits,watch/providers'},
            timeout=6,
        )
        if resp.status_code != 200:
            return candidate
        d = resp.json()
        cast = [c['name'] for c in d.get('credits', {}).get('cast', [])[:4] if c.get('name')]
        directors = [c['name'] for c in d.get('credits', {}).get('crew', []) if c.get('job') == 'Director' and c.get('name')]
        genres = [{'id': g['id'], 'name': g['name']} for g in d.get('genres', [])]
        wp_results = d.get('watch/providers', {}).get('results', {})
        reg_wp = wp_results.get(watch_region or 'IN', {}) or wp_results.get('US', {})
        providers = [p['provider_name'] for p in reg_wp.get('flatrate', []) if p.get('provider_name')]
        provider_ids = [p['provider_id'] for p in reg_wp.get('flatrate', []) if p.get('provider_id')]
        rd = d.get('release_date') or ''
        year = int(rd[:4]) if len(rd) >= 4 and rd[:4].isdigit() else candidate.get('release_year')

        enriched = {
            **candidate,
            'title': d.get('title') or candidate['title'],
            'release_year': year,
            'poster_path': d.get('poster_path') or candidate.get('poster_path'),
            'backdrop_path': d.get('backdrop_path') or candidate.get('backdrop_path'),
            'overview': (d.get('overview') or candidate.get('overview') or '').strip(),
            'tagline': (d.get('tagline') or '').strip(),
            'vote_average': round(float(d.get('vote_average') or candidate.get('vote_average') or 0.0), 2),
            'popularity': round(float(d.get('popularity') or candidate.get('popularity') or 0.0), 2),
            'runtime': d.get('runtime'),
            'original_language': d.get('original_language') or candidate.get('original_language', ''),
            'genre_ids': [g['id'] for g in genres] or candidate.get('genre_ids', []),
            'genres': [g['name'] for g in genres] or candidate.get('genres', []),
            'cast': cast,
            'director': directors[0] if directors else '',
            'where_to_watch': list(dict.fromkeys(providers))[:5],
            'provider_ids': list(dict.fromkeys(provider_ids)),
            '_needs_enrichment': False,
        }
        return enriched
    except requests.RequestException:
        return candidate


def _decade(year):
    if not year:
        return None
    return (year // 10) * 10


def _order_with_diversity(candidates, target_count, recent_tmdb_ids, times_shown_map):
    """Score candidates against repetition and interleave to prevent genre/era/industry clusters."""
    scored = []
    for c in candidates:
        tid = c['tmdb_id']
        recent_penalty = -100.0 if tid in recent_tmdb_ids else 0.0
        repeat_penalty = -min(times_shown_map.get(tid, 0), 10) * 4.5
        rating_boost = float(c.get('vote_average') or 6.5) * 1.1
        jitter = random.uniform(0.0, 7.5)
        base_score = recent_penalty + repeat_penalty + rating_boost + jitter
        scored.append((base_score, c))

    scored.sort(key=lambda pair: pair[0], reverse=True)
    shortlist = [pair for pair in scored[:max(target_count * 3, 45)]]

    selected = []
    while shortlist and len(selected) < target_count:
        best_idx = 0
        best_adjusted = float('-inf')

        prev1 = selected[-1] if len(selected) >= 1 else None
        prev2 = selected[-2] if len(selected) >= 2 else None

        for idx, (base_score, cand) in enumerate(shortlist):
            penalty = 0.0
            cand_genres = cand.get('genres') or []
            cand_primary_genre = cand_genres[0] if cand_genres else None
            cand_decade = _decade(cand.get('release_year'))
            cand_lang = cand.get('original_language')

            if prev1:
                p1_genres = prev1.get('genres') or []
                if cand_primary_genre and p1_genres and cand_primary_genre == p1_genres[0]:
                    penalty += 5.5
                if cand_decade and cand_decade == _decade(prev1.get('release_year')):
                    penalty += 2.5
                if cand_lang and cand_lang == prev1.get('original_language'):
                    penalty += 2.0
            if prev2:
                p2_genres = prev2.get('genres') or []
                if cand_primary_genre and p2_genres and cand_primary_genre == p2_genres[0]:
                    penalty += 2.0

            adjusted = base_score - penalty
            if adjusted > best_adjusted:
                best_adjusted = adjusted
                best_idx = idx

        _, chosen = shortlist.pop(best_idx)
        selected.append(chosen)

    return selected


def build_diverse_deck(room, api_key=None):
    """Build a deduplicated, non-repetitive, metadata-rich deck for a room."""
    industries = _parse_csv(room.industry_filter)
    languages = _parse_csv(room.language_filter)
    provider_ids = [int(p) for p in _parse_csv(room.provider_filter) if p.isdigit()]
    genre_ids = [int(g) for g in _parse_csv(room.genre_filter) if g.isdigit()]
    runtime_limit = bool(room.runtime_limit)
    watch_region = room.watch_region or ('US' if industries == ['hollywood'] else 'IN')

    # 1. Pull matching films from the persistent CatalogMovie table
    catalog_rows = CatalogMovie.query.all()
    by_tmdb_id = {}
    times_shown_map = {}

    for row in catalog_rows:
        times_shown_map[row.tmdb_id] = row.times_shown or 0
        if _matches_catalog_filters(row, industries, languages, provider_ids, genre_ids, runtime_limit):
            payload = row.to_movie_payload()
            payload['_needs_enrichment'] = not bool(payload['cast'] or payload['where_to_watch'])
            by_tmdb_id[row.tmdb_id] = payload

    # 2. Optionally blend in live TMDB discovery when TMDB_API_KEY is configured
    if api_key:
        if industries:
            for ind in industries:
                live = _fetch_tmdb_discover(
                    api_key,
                    industry=ind,
                    language=room.language_filter,
                    providers=room.provider_filter,
                    genres=room.genre_filter,
                    runtime_limit=runtime_limit,
                    watch_region=watch_region,
                )
                for m in live:
                    if m['tmdb_id'] not in by_tmdb_id:
                        by_tmdb_id[m['tmdb_id']] = m
        else:
            live = _fetch_tmdb_discover(
                api_key,
                industry=None,
                language=room.language_filter,
                providers=room.provider_filter,
                genres=room.genre_filter,
                runtime_limit=runtime_limit,
                watch_region=watch_region,
            )
            for m in live:
                if m['tmdb_id'] not in by_tmdb_id:
                    by_tmdb_id[m['tmdb_id']] = m

    candidates = list(by_tmdb_id.values())
    if not candidates:
        return []

    # 3. Identify movies dealt in the last 5 rooms so new sessions avoid repeating them
    recent_rooms = (
        Room.query.filter(Room.id != room.id)
        .order_by(Room.created_at.desc())
        .limit(5)
        .all()
    )
    recent_room_ids = [r.id for r in recent_rooms]
    recent_tmdb_ids = set()
    if recent_room_ids:
        recent_tmdb_ids = {
            row[0]
            for row in db.session.query(RoomMovie.tmdb_id)
            .filter(RoomMovie.room_id.in_(recent_room_ids))
            .all()
        }

    target_count = max(1, min(100, int(room.target_recommendations or 10)))
    selected = _order_with_diversity(candidates, target_count, recent_tmdb_ids, times_shown_map)

    # 4. Enrich any live-only TMDB picks and persist them into CatalogMovie
    if api_key:
        to_enrich = [m for m in selected if m.get('_needs_enrichment')]
        if to_enrich:
            enriched_map = {}
            with ThreadPoolExecutor(max_workers=6) as executor:
                futures = {
                    executor.submit(_enrich_single_tmdb_movie, api_key, item, watch_region): item['tmdb_id']
                    for item in to_enrich
                }
                for fut in as_completed(futures):
                    res = fut.result()
                    enriched_map[res['tmdb_id']] = res
            selected = [enriched_map.get(m['tmdb_id'], m) for m in selected]

    # 5. Update CatalogMovie cache & recency counters
    now = utcnow()
    existing_catalog = {
        row.tmdb_id: row
        for row in CatalogMovie.query.filter(
            CatalogMovie.tmdb_id.in_([m['tmdb_id'] for m in selected])
        ).all()
    }
    for m in selected:
        tid = m['tmdb_id']
        cat_row = existing_catalog.get(tid)
        if cat_row is None:
            cat_row = CatalogMovie(
                tmdb_id=tid,
                title=m['title'],
                release_year=m.get('release_year'),
                poster_path=m.get('poster_path'),
                backdrop_path=m.get('backdrop_path'),
                overview=m.get('overview', ''),
                tagline=m.get('tagline', ''),
                vote_average=m.get('vote_average', 0.0),
                popularity=m.get('popularity', 0.0),
                runtime=m.get('runtime'),
                original_language=m.get('original_language', ''),
                industry=m.get('industry', ''),
                genre_ids=m.get('genre_ids', []),
                genres=m.get('genres', []),
                cast=m.get('cast', []),
                director=m.get('director', ''),
                where_to_watch=m.get('where_to_watch', []),
                provider_ids=m.get('provider_ids', []),
                times_shown=1,
                last_shown_at=now,
            )
            db.session.add(cat_row)
        else:
            cat_row.times_shown = (cat_row.times_shown or 0) + 1
            cat_row.last_shown_at = now
            if m.get('cast') and not cat_row.cast:
                cat_row.cast = m['cast']
            if m.get('where_to_watch') and not cat_row.where_to_watch:
                cat_row.where_to_watch = m['where_to_watch']
            if m.get('director') and not cat_row.director:
                cat_row.director = m['director']
            if m.get('runtime') and not cat_row.runtime:
                cat_row.runtime = m['runtime']

    return selected
