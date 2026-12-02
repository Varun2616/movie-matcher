import { useState, useEffect } from 'react';
import { motion } from 'framer-motion';
import { Trophy, Star, Loader2, Play, ShieldAlert, RotateCcw, Swords } from 'lucide-react';
import { fetchLeaderboard } from '../api';
import { socket } from '../socket';

function formatRuntime(minutes) {
  if (!minutes || minutes <= 0) return null;
  const hrs = Math.floor(minutes / 60);
  const mins = minutes % 60;
  return hrs ? `${hrs}h ${mins.toString().padStart(2, '0')}m` : `${mins}m`;
}

export default function Leaderboard({ roomCode, sessionId, isHost, isSolo = false, onExitSolo }) {
  const [movies, setMovies] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    const loadData = async () => {
      try {
        const data = await fetchLeaderboard(roomCode);
        setMovies(data);
      } catch (err) {
        setError(err.message);
      } finally {
        setLoading(false);
      }
    };

    loadData();
    const interval = setInterval(loadData, 3000);
    return () => clearInterval(interval);
  }, [roomCode]);

  const contenders = movies.filter((m) => !m.is_vetoed);
  const vetoed = movies.filter((m) => m.is_vetoed);
  const topScore = contenders.length > 0 ? contenders[0].score : 0;
  const tiedTopCount = contenders.filter((m) => m.score === topScore).length;
  const isTie = contenders.length > 1 && tiedTopCount > 1;
  const winner = !isTie && contenders.length > 0 ? contenders[0] : null;
  const runnersUp = winner ? contenders.slice(1) : contenders;

  if (loading) {
    return (
      <div className="min-h-[100dvh] flex flex-col items-center justify-center px-6">
        <Loader2 size={36} className="animate-spin text-amber mb-3" aria-hidden="true" />
        <p className="text-ink-muted text-sm font-medium">Tallying room ballots...</p>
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

  return (
    <div className="min-h-[100dvh] w-full max-w-lg mx-auto px-5 py-8 flex flex-col gap-6">
      <header className="flex items-end justify-between border-b border-ink/10 pb-4">
        <div>
          <h1 className="font-display text-3xl font-semibold text-ink tracking-tight">
            {isTie ? 'Deadlock at the top' : isSolo ? 'Your Solo Pick' : 'Tonight’s Pick'}
          </h1>
          <p className="font-mono text-xs text-ink-muted mt-1 tabular-nums">
            {isSolo ? 'Solo session' : `Room ${roomCode}`}
          </p>
        </div>
        <div className="w-10 h-10 rounded-full bg-amber/15 border border-amber/35 text-amber flex items-center justify-center">
          <Trophy size={18} aria-hidden="true" />
        </div>
      </header>

      {/* Spotlight Winner Card (when unambiguous) */}
      {winner && (
        <motion.section
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.28 }}
          aria-label="Winning film"
          className="ticket-panel-raised border-amber/40 rounded-2xl overflow-hidden"
        >
          <div className="p-5 flex gap-4">
            <div className="w-24 aspect-[2/3] rounded-xl overflow-hidden bg-cinema shrink-0 border border-ink/10">
              {winner.thumbnail ? (
                <img
                  src={winner.thumbnail}
                  alt={`${winner.title} poster`}
                  className="w-full h-full object-cover"
                />
              ) : (
                <div className="w-full h-full flex items-center justify-center text-xs text-ink-subtle p-2 text-center">
                  No poster
                </div>
              )}
            </div>

            <div className="flex flex-col min-w-0 flex-grow">
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono text-[11px] uppercase tracking-wider text-amber font-semibold">
                  #1 Consensus
                </span>
                <span className="font-mono text-sm font-semibold text-ink bg-cinema border border-ink/15 px-2 py-0.5 rounded tabular-nums">
                  {winner.score} {Math.abs(winner.score) === 1 ? 'vote' : 'votes'}
                </span>
              </div>

              <h2 className="font-display text-2xl font-semibold text-ink leading-tight mt-1.5">
                {winner.title}
              </h2>

              <p className="font-mono text-xs text-ink-muted mt-1 tabular-nums flex flex-wrap items-center gap-2">
                <span>{winner.year || 'N/A'}</span>
                {formatRuntime(winner.runtime) && <span>{formatRuntime(winner.runtime)}</span>}
                {winner.vote_average > 0 && (
                  <span className="inline-flex items-center gap-1 text-amber">
                    <Star size={12} fill="currentColor" aria-hidden="true" />
                    {winner.vote_average.toFixed(1)}
                  </span>
                )}
              </p>

              {winner.director && (
                <p className="text-xs text-ink-muted mt-2">Directed by {winner.director}</p>
              )}

              {winner.whereToWatch && winner.whereToWatch.length > 0 && (
                <div className="flex flex-wrap gap-1.5 mt-auto pt-3">
                  {winner.whereToWatch.slice(0, 3).map((platform) => (
                    <span
                      key={platform}
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-cinema border border-ink/15 text-[11px] text-ink"
                    >
                      <Play size={10} className="fill-amber text-amber" aria-hidden="true" />
                      {platform}
                    </span>
                  ))}
                </div>
              )}
            </div>
          </div>
        </motion.section>
      )}

      {/* Tie Notice */}
      {isTie && (
        <div
          role="status"
          className="px-4 py-3 rounded-xl ticket-panel border-amber/35 text-sm text-ink flex items-center justify-between gap-3"
        >
          <span>
            <strong className="text-amber">{tiedTopCount} films</strong> tied at {topScore} {Math.abs(topScore) === 1 ? 'vote' : 'votes'}.
          </span>
          {!isHost && <span className="text-xs text-ink-muted">Host can run a tiebreaker.</span>}
        </div>
      )}

      {/* Ranked Contenders */}
      {runnersUp.length > 0 && (
        <section aria-label="Full standings" className="flex flex-col gap-2.5">
          <h2 className="text-xs font-semibold text-ink-muted uppercase tracking-wider">
            {winner ? 'Rest of the slate' : 'Tied & ranked films'}
          </h2>
          {runnersUp.map((movie, idx) => {
            const rank = winner ? idx + 2 : idx + 1;
            const isTiedTop = isTie && movie.score === topScore;
            return (
              <div
                key={movie.id}
                className={`flex items-center gap-3.5 p-3 rounded-xl ticket-panel ${
                  isTiedTop ? 'border-amber/40' : ''
                }`}
              >
                <span className="font-mono text-xs text-ink-subtle w-6 text-center tabular-nums shrink-0">
                  #{rank}
                </span>

                <div className="w-11 aspect-[2/3] rounded-md overflow-hidden bg-cinema shrink-0 border border-ink/10">
                  {movie.thumbnail ? (
                    <img
                      src={movie.thumbnail}
                      alt={`${movie.title} poster`}
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <div className="w-full h-full flex items-center justify-center text-[10px] text-ink-subtle">
                      N/A
                    </div>
                  )}
                </div>

                <div className="min-w-0 flex-grow">
                  <h3 className="text-sm font-semibold text-ink truncate">{movie.title}</h3>
                  <p className="font-mono text-xs text-ink-muted tabular-nums flex items-center gap-2 mt-0.5">
                    <span>{movie.year || 'N/A'}</span>
                    {movie.vote_average > 0 && (
                      <span className="inline-flex items-center gap-1 text-amber">
                        <Star size={11} fill="currentColor" aria-hidden="true" />
                        {movie.vote_average.toFixed(1)}
                      </span>
                    )}
                  </p>
                </div>

                <div className="text-right px-1 shrink-0">
                  <span className="font-mono text-lg font-semibold text-ink tabular-nums block leading-none">
                    {movie.score}
                  </span>
                  <span className="text-[10px] text-ink-subtle">votes</span>
                </div>
              </div>
            );
          })}
        </section>
      )}

      {/* Vetoed Films */}
      {vetoed.length > 0 && (
        <section aria-label="Vetoed films" className="flex flex-col gap-2">
          <h2 className="text-xs font-semibold text-veto uppercase tracking-wider flex items-center gap-1.5">
            <ShieldAlert size={13} aria-hidden="true" />
            Vetoed from contention
          </h2>
          {vetoed.map((movie) => (
            <div
              key={movie.id}
              className="flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-xl bg-surface/50 border border-ink/10 opacity-75"
            >
              <div className="min-w-0">
                <p className="text-sm font-medium text-ink truncate">{movie.title}</p>
                <p className="font-mono text-[11px] text-ink-subtle tabular-nums">
                  {movie.year || 'N/A'}
                </p>
              </div>
              <span className="font-mono text-[11px] text-veto border border-veto/35 px-2 py-0.5 rounded shrink-0">
                Vetoed ({movie.veto_count || 1})
              </span>
            </div>
          ))}
        </section>
      )}

      {movies.length === 0 && (
        <div className="ticket-panel rounded-2xl p-6 text-center text-sm text-ink-muted">
          No films recorded for this room yet.
        </div>
      )}

      {/* Host Actions */}
      {isHost && (
        <div className="mt-auto pt-2 flex flex-col gap-3">
          {isTie && (
            <button
              type="button"
              onClick={() => socket.emit('start_tiebreaker', { room_code: roomCode, session_id: sessionId })}
              className="w-full min-h-[52px] px-5 rounded-xl bg-amber hover:bg-amber-hover text-[#14100c] font-bold text-base flex items-center justify-center gap-2 transition-colors"
            >
              <Swords size={18} aria-hidden="true" />
              Run tiebreaker ({tiedTopCount} films)
            </button>
          )}

          {isSolo && onExitSolo ? (
            <button
              type="button"
              onClick={() => {
                socket.emit('leave_room', { room_code: roomCode, session_id: sessionId });
                onExitSolo();
              }}
              className="w-full min-h-[48px] px-5 rounded-xl ticket-panel hover:bg-surface-raised text-ink font-semibold text-sm flex items-center justify-center gap-2 transition-colors"
            >
              <RotateCcw size={16} aria-hidden="true" />
              New solo deck
            </button>
          ) : (
            <button
              type="button"
              onClick={() => socket.emit('return_to_lobby', { room_code: roomCode, session_id: sessionId })}
              className="w-full min-h-[48px] px-5 rounded-xl ticket-panel hover:bg-surface-raised text-ink font-semibold text-sm flex items-center justify-center gap-2 transition-colors"
            >
              <RotateCcw size={16} aria-hidden="true" />
              Back to lobby
            </button>
          )}
        </div>
      )}
    </div>
  );
}
