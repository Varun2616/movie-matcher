import { useState, useRef, useEffect, useCallback } from 'react';
import { Loader2, Star, Clock, Play, X } from 'lucide-react';
import SwipeCard from './SwipeCard';
import ActionButtons from './ActionButtons';
import { fetchRoomState } from '../api';
import { socket } from '../socket';

function formatRuntime(minutes) {
  if (!minutes || minutes <= 0) return null;
  const hrs = Math.floor(minutes / 60);
  const mins = minutes % 60;
  return hrs ? `${hrs}h ${mins.toString().padStart(2, '0')}m` : `${mins}m`;
}

export default function SwipeDeck({ roomCode, sessionId, onDeckEmpty, isTiebreaker, isSolo = false, onExitSolo }) {
  const [movies, setMovies] = useState([]);
  const [totalDeckSize, setTotalDeckSize] = useState(0);
  const [vetosLeft, setVetosLeft] = useState(3);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [waitingForOthers, setWaitingForOthers] = useState(false);
  const [detailMovie, setDetailMovie] = useState(null);

  const activeCardRef = useRef(null);
  const detailDialogRef = useRef(null);

  useEffect(() => {
    const onShowLeaderboard = () => onDeckEmpty();
    socket.on('show_leaderboard', onShowLeaderboard);
    return () => socket.off('show_leaderboard', onShowLeaderboard);
  }, [onDeckEmpty]);

  useEffect(() => {
    let active = true;

    fetchRoomState(roomCode, sessionId)
      .then((state) => {
        if (!active) return;
        const allMovies = state.movies || [];
        const votedSet = new Set(state.voted_movie_ids || []);
        const remaining = allMovies.filter((m) => !votedSet.has(m.id));

        setTotalDeckSize(allMovies.length);
        setMovies(remaining);
        setVetosLeft(typeof state.vetos_left === 'number' ? state.vetos_left : 3);

        if (allMovies.length > 0 && remaining.length === 0) {
          setWaitingForOthers(true);
          socket.emit('deck_empty', { room_code: roomCode, session_id: sessionId });
        }
      })
      .catch((err) => {
        if (active) setError(err.message);
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [roomCode, sessionId]);

  // Open/close native <dialog> when detailMovie changes
  useEffect(() => {
    const dialog = detailDialogRef.current;
    if (!dialog) return;
    if (detailMovie && !dialog.open) {
      dialog.showModal();
    } else if (!detailMovie && dialog.open) {
      dialog.close();
    }
  }, [detailMovie]);

  // Light-dismiss fallback for browsers without <dialog closedby="any">
  useEffect(() => {
    const dialog = detailDialogRef.current;
    if (!dialog || 'closedBy' in HTMLDialogElement.prototype) return;
    let pressedOutside = false;
    const isOutside = (e) => {
      const r = dialog.getBoundingClientRect();
      return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
    };
    const onDown = (e) => { pressedOutside = isOutside(e); };
    const onUp = (e) => { if (pressedOutside && isOutside(e)) dialog.close(); };
    dialog.addEventListener('pointerdown', onDown);
    dialog.addEventListener('pointerup', onUp);
    return () => {
      dialog.removeEventListener('pointerdown', onDown);
      dialog.removeEventListener('pointerup', onUp);
    };
  }, []);

  const handleAction = useCallback((action) => {
    if (movies.length === 0 || detailMovie) return;
    if (action === 'veto') {
      if (isTiebreaker || vetosLeft <= 0) return;
      activeCardRef.current?.triggerSwipe('down');
    } else {
      activeCardRef.current?.triggerSwipe(action);
    }
  }, [movies.length, detailMovie, isTiebreaker, vetosLeft]);

  // Keyboard shortcuts for desktop accessibility
  useEffect(() => {
    const onKeyDown = (e) => {
      if (detailMovie || waitingForOthers || loading || movies.length === 0) return;
      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        handleAction('left');
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        handleAction('right');
      } else if (e.key === 'ArrowDown' && !isTiebreaker && vetosLeft > 0) {
        e.preventDefault();
        handleAction('veto');
      } else if (e.key.toLowerCase() === 'i') {
        e.preventDefault();
        setDetailMovie(movies[0]);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [detailMovie, waitingForOthers, loading, movies, isTiebreaker, vetosLeft, handleAction]);

  const advanceDeck = (movieId, action) => {
    socket.emit('swipe', {
      room_code: roomCode,
      session_id: sessionId,
      movie_id: movieId,
      action,
    });

    setMovies((prev) => {
      const next = prev.slice(1);
      if (next.length === 0) {
        setWaitingForOthers(true);
        socket.emit('deck_empty', { room_code: roomCode, session_id: sessionId });
      }
      return next;
    });
  };

  const handleDragEnd = (direction) => {
    const movie = movies[0];
    if (!movie) return;
    advanceDeck(movie.id, direction === 'right' ? 'right' : 'left');
  };

  const handleVetoUsed = () => {
    if (isTiebreaker || vetosLeft <= 0) return;
    const movie = movies[0];
    if (!movie) return;
    setVetosLeft((prev) => Math.max(0, prev - 1));
    advanceDeck(movie.id, 'veto');
  };

  if (loading) {
    return (
      <div className="min-h-[100dvh] flex flex-col items-center justify-center px-6">
        <Loader2 size={36} className="animate-spin text-amber mb-3" aria-hidden="true" />
        <p className="text-ink-muted text-sm font-medium">Loading screening deck...</p>
      </div>
    );
  }

  if (error) {
    return (
      <div className="min-h-[100dvh] flex flex-col items-center justify-center px-6">
        <div role="alert" className="px-5 py-4 rounded-xl ticket-panel border-pass/40 text-ink text-sm max-w-sm text-center">
          {error}
        </div>
      </div>
    );
  }

  if (waitingForOthers) {
    return (
      <div className="min-h-[100dvh] flex flex-col items-center justify-center px-6 text-center">
        <Loader2 size={36} className="animate-spin text-amber mb-4" aria-hidden="true" />
        <h1 className="font-display text-2xl font-semibold text-ink mb-2">
          Your ballot is in
        </h1>
        <p className="text-ink-muted text-sm max-w-xs" role="status" aria-live="polite">
          Waiting for the rest of room <span className="font-mono text-ink">{roomCode}</span> to finish swiping.
        </p>
      </div>
    );
  }

  const currentNumber = totalDeckSize > 0 ? totalDeckSize - movies.length + 1 : 0;

  return (
    <div className="min-h-[100dvh] w-full max-w-md mx-auto flex flex-col justify-between py-5 px-4">
      {/* Header */}
      <header className="w-full flex items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-xl font-semibold text-ink tracking-tight">
            {isTiebreaker ? 'Tiebreaker Round' : isSolo ? 'Solo Screening' : 'Now Screening'}
          </h1>
          <p className="font-mono text-xs text-ink-muted tabular-nums">
            {isSolo ? 'Just you' : `Room ${roomCode}`}
          </p>
        </div>

        <div className="flex items-center gap-2">
          {isSolo && onExitSolo && (
            <button
              type="button"
              onClick={() => {
                socket.emit('leave_room', { room_code: roomCode, session_id: sessionId });
                onExitSolo();
              }}
              className="ticket-panel hover:bg-surface-raised px-3 py-1.5 rounded-lg text-xs font-medium text-ink-muted hover:text-ink transition-colors"
            >
              Exit
            </button>
          )}
          <div className="ticket-panel px-3 py-1.5 rounded-lg font-mono text-xs text-amber tabular-nums">
            {movies.length > 0 ? `${currentNumber} / ${totalDeckSize}` : '0 / 0'}
          </div>
        </div>
      </header>

      {/* Card Stack */}
      <div className="relative w-full flex-grow my-4 flex items-center justify-center min-h-[420px]">
        {movies.length > 0 ? (
          movies
            .slice(0, 3)
            .map((movie, index) => (
              <SwipeCard
                key={movie.id}
                movie={movie}
                index={index}
                isFront={index === 0}
                isTiebreaker={isTiebreaker}
                ref={index === 0 ? activeCardRef : null}
                onSwipe={handleDragEnd}
                onVeto={handleVetoUsed}
                onOpenDetails={setDetailMovie}
              />
            ))
            .reverse()
        ) : (
          <div className="ticket-panel rounded-2xl p-6 text-center text-ink-muted text-sm">
            No films left in this deck.
          </div>
        )}
      </div>

      {/* Controls */}
      <div className="w-full pb-2 flex flex-col items-center gap-2.5">
        <ActionButtons
          onAction={handleAction}
          vetosLeft={vetosLeft}
          disableVeto={vetosLeft === 0 || isTiebreaker}
          isTiebreaker={isTiebreaker}
        />
        <p className="text-[11px] text-ink-subtle text-center">
          Swipe or use arrow keys. Tap info for cast &amp; synopsis.
        </p>
      </div>

      {/* Native Movie Details Modal */}
      <dialog
        ref={detailDialogRef}
        closedby="any"
        onClose={() => setDetailMovie(null)}
        aria-labelledby="movie-detail-title"
        className="m-auto w-[min(94vw,28rem)] max-h-[85dvh] rounded-2xl p-0 overflow-y-auto"
      >
        {detailMovie && (
          <div className="flex flex-col">
            {detailMovie.backdrop && (
              <div className="relative h-44 w-full bg-surface-raised overflow-hidden">
                <img
                  src={detailMovie.backdrop}
                  alt=""
                  className="w-full h-full object-cover"
                />
                <div
                  className="absolute inset-0"
                  style={{
                    background: 'linear-gradient(180deg, rgba(13,11,10,0.15) 0%, #171412 100%)',
                  }}
                />
              </div>
            )}

            <div className="p-6 space-y-4">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h1 id="movie-detail-title" className="font-display text-2xl font-semibold text-ink leading-tight">
                    {detailMovie.title}
                  </h1>
                  <div className="flex flex-wrap items-center gap-2.5 mt-1.5 font-mono text-xs text-ink-muted tabular-nums">
                    {detailMovie.year && <span>{detailMovie.year}</span>}
                    {formatRuntime(detailMovie.runtime) && (
                      <span className="inline-flex items-center gap-1">
                        <Clock size={12} aria-hidden="true" />
                        {formatRuntime(detailMovie.runtime)}
                      </span>
                    )}
                    {detailMovie.vote_average > 0 && (
                      <span className="inline-flex items-center gap-1 text-amber">
                        <Star size={12} fill="currentColor" aria-hidden="true" />
                        {detailMovie.vote_average.toFixed(1)}
                      </span>
                    )}
                  </div>
                </div>

                <button
                  type="button"
                  autoFocus
                  onClick={() => detailDialogRef.current?.close()}
                  aria-label="Close details"
                  className="w-10 h-10 rounded-full border border-ink/15 text-ink-muted hover:text-ink hover:bg-surface-raised flex items-center justify-center shrink-0"
                >
                  <X size={18} aria-hidden="true" />
                </button>
              </div>

              {detailMovie.tagline && (
                <p className="font-display italic text-sm text-amber">
                  {detailMovie.tagline}
                </p>
              )}

              {detailMovie.overview && (
                <p className="text-sm text-ink-muted leading-relaxed">
                  {detailMovie.overview}
                </p>
              )}

              {detailMovie.director && (
                <div className="text-xs">
                  <span className="text-ink-subtle block">Directed by</span>
                  <span className="text-ink font-medium">{detailMovie.director}</span>
                </div>
              )}

              {detailMovie.cast && detailMovie.cast.length > 0 && (
                <div className="text-xs">
                  <span className="text-ink-subtle block">Cast</span>
                  <span className="text-ink">{detailMovie.cast.join(', ')}</span>
                </div>
              )}

              {detailMovie.genres && detailMovie.genres.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {detailMovie.genres.map((g) => (
                    <span
                      key={g}
                      className="px-2.5 py-1 rounded-md bg-cinema border border-ink/10 text-xs text-ink-muted"
                    >
                      {g}
                    </span>
                  ))}
                </div>
              )}

              {detailMovie.whereToWatch && detailMovie.whereToWatch.length > 0 && (
                <div className="pt-2 border-t border-ink/10">
                  <span className="text-xs text-ink-subtle block mb-2">Available on</span>
                  <div className="flex flex-wrap gap-2">
                    {detailMovie.whereToWatch.map((platform) => (
                      <span
                        key={platform}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-surface-raised border border-ink/15 text-xs font-medium text-ink"
                      >
                        <Play size={11} className="fill-amber text-amber" aria-hidden="true" />
                        {platform}
                      </span>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>
        )}
      </dialog>
    </div>
  );
}
