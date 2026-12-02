import { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Film, Users, ArrowRight, Loader2, ArrowLeft, X, Play } from 'lucide-react';
import { createRoom, joinRoom, startSoloSession, fetchCatalogStats } from '../api';
import { INDUSTRIES, GENRES } from '../constants/filters';

export default function Onboarding({ onRoomReady, onSoloReady, notice, onDismissNotice }) {
  const [mode, setMode] = useState(null); // null | 'solo' | 'create' | 'join'
  const [roomCode, setRoomCode] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [hostName, setHostName] = useState('');
  const [soloTarget, setSoloTarget] = useState(15);
  const [soloIndustries, setSoloIndustries] = useState([]);
  const [soloGenres, setSoloGenres] = useState([]);
  const [soloRuntimeLimit, setSoloRuntimeLimit] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [catalogStats, setCatalogStats] = useState(null);

  useEffect(() => {
    let active = true;
    fetchCatalogStats()
      .then((stats) => {
        if (active && stats?.total_movies > 0) {
          setCatalogStats(stats);
        }
      })
      .catch(() => {
        // Optional metadata; omit cleanly if backend is offline
      });
    return () => {
      active = false;
    };
  }, []);

  const toggleItem = (id, setter) => {
    setter((prev) => (prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]));
  };

  const handleSoloStart = async (e) => {
    e.preventDefault();
    setLoading(true);
    setError('');
    try {
      const data = await startSoloSession({
        target_recommendations: soloTarget,
        industry_filter: soloIndustries.join(','),
        genre_filter: soloGenres.join(','),
        runtime_limit: soloRuntimeLimit,
      });
      onSoloReady(data);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  const handleCreate = async (e) => {
    e.preventDefault();
    setLoading(true);
    setError('');
    try {
      const data = await createRoom(hostName.trim() || 'Host');
      onRoomReady({
        roomCode: data.room_code,
        sessionId: data.host_session_id,
        isHost: true,
        displayName: data.display_name || 'Host',
      });
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  const handleJoin = async (e) => {
    e.preventDefault();
    const cleanedCode = roomCode.trim().toUpperCase();
    const cleanedName = displayName.trim();

    if (cleanedCode.length !== 6 || !cleanedName) {
      setError('Enter the 6-character room code and your name.');
      return;
    }

    setLoading(true);
    setError('');
    try {
      const data = await joinRoom(cleanedCode, cleanedName);
      onRoomReady({
        roomCode: data.room_code,
        sessionId: data.session_id,
        isHost: false,
        displayName: data.display_name,
      });
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-[100dvh] w-full flex flex-col justify-between px-6 py-10 max-w-md mx-auto">
      <header className="flex items-center justify-between pt-2">
        <div className="flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-lg bg-amber text-cinema flex items-center justify-center">
            <Film size={19} strokeWidth={2.2} aria-hidden="true" />
          </div>
          <span className="font-display font-bold text-lg tracking-tight text-ink">
            Movie Matcher
          </span>
        </div>
        {catalogStats && (
          <span className="font-mono text-xs text-ink-muted tabular-nums border border-ink/15 px-2.5 py-1 rounded-md">
            {catalogStats.total_movies} films
          </span>
        )}
      </header>

      <div className="my-auto py-8">
        {notice && (
          <div
            role="status"
            aria-live="polite"
            className="mb-6 flex items-center justify-between gap-3 px-4 py-3 rounded-xl ticket-panel text-sm text-amber border-amber/30"
          >
            <span>{notice}</span>
            <button
              type="button"
              onClick={onDismissNotice}
              aria-label="Dismiss notice"
              className="p-1 text-ink-muted hover:text-ink"
            >
              <X size={16} aria-hidden="true" />
            </button>
          </div>
        )}

        <AnimatePresence mode="wait">
          {mode === null && (
            <motion.section
              key="landing"
              initial={{ opacity: 0, y: 14 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -10 }}
              transition={{ duration: 0.2 }}
              className="flex flex-col gap-8"
            >
              <div className="space-y-4">
                <h1 className="font-display text-5xl sm:text-[3.4rem] leading-[1.03] tracking-tight text-ink font-semibold">
                  Tonight&apos;s feature, <span className="italic text-amber font-medium">settled.</span>
                </h1>
                <p className="text-ink-muted text-base leading-relaxed max-w-[36ch]">
                  Swipe solo in seconds, or open a shared screening room until your group lands on one film.
                </p>
              </div>

              <div className="flex flex-col gap-3">
                <button
                  type="button"
                  onClick={() => { setError(''); setMode('solo'); }}
                  className="w-full min-h-[54px] px-5 rounded-xl bg-amber hover:bg-amber-hover text-[#14100c] font-bold text-base flex items-center justify-between transition-colors"
                >
                  <span>Pick solo</span>
                  <Play size={18} fill="currentColor" aria-hidden="true" />
                </button>

                <div className="grid grid-cols-2 gap-3">
                  <button
                    type="button"
                    onClick={() => { setError(''); setMode('create'); }}
                    className="min-h-[50px] px-4 rounded-xl ticket-panel hover:bg-surface-raised text-ink font-semibold text-sm flex items-center justify-between transition-colors"
                  >
                    <span>Host a screening</span>
                    <ArrowRight size={16} className="text-ink-muted shrink-0" aria-hidden="true" />
                  </button>

                  <button
                    type="button"
                    onClick={() => { setError(''); setMode('join'); }}
                    className="min-h-[50px] px-4 rounded-xl ticket-panel hover:bg-surface-raised text-ink font-semibold text-sm flex items-center justify-between transition-colors"
                  >
                    <span>Join with a code</span>
                    <Users size={16} className="text-ink-muted shrink-0" aria-hidden="true" />
                  </button>
                </div>
              </div>
            </motion.section>
          )}

          {mode === 'solo' && (
            <motion.form
              key="solo"
              onSubmit={handleSoloStart}
              initial={{ opacity: 0, y: 14 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -10 }}
              transition={{ duration: 0.2 }}
              className="ticket-panel rounded-2xl p-6 flex flex-col gap-5"
            >
              <div className="space-y-1">
                <h1 className="font-display text-3xl font-semibold text-ink">
                  Solo screening
                </h1>
                <p className="text-sm text-ink-muted">
                  No room code needed. Filter if you want, or deal straight away.
                </p>
              </div>

              {error && (
                <div
                  role="alert"
                  aria-live="polite"
                  className="px-4 py-3 rounded-xl bg-pass/15 border border-pass/40 text-ink text-sm"
                >
                  {error}
                </div>
              )}

              <div>
                <div className="flex items-center justify-between mb-2">
                  <label htmlFor="solo-deck-size" className="text-xs font-semibold text-ink-muted">
                    Deck size
                  </label>
                  <span className="font-mono text-sm font-semibold text-amber tabular-nums">
                    {soloTarget} films
                  </span>
                </div>
                <input
                  id="solo-deck-size"
                  type="range"
                  min={5}
                  max={40}
                  value={soloTarget}
                  onChange={(e) => setSoloTarget(Number(e.target.value))}
                  className="w-full h-2 bg-cinema rounded-full appearance-none cursor-pointer accent-amber"
                />
              </div>

              <div>
                <span className="text-xs font-semibold text-ink-muted block mb-2">
                  Industries (optional)
                </span>
                <div className="flex flex-wrap gap-1.5">
                  {INDUSTRIES.map((ind) => {
                    const active = soloIndustries.includes(ind.id);
                    return (
                      <button
                        key={ind.id}
                        type="button"
                        aria-pressed={active}
                        onClick={() => toggleItem(ind.id, setSoloIndustries)}
                        className={`min-h-[34px] px-2.5 py-1 rounded-lg text-xs font-semibold border transition-colors ${
                          active
                            ? 'bg-amber text-[#14100c] border-amber'
                            : 'bg-cinema/70 border-ink/15 text-ink-muted hover:text-ink'
                        }`}
                      >
                        {ind.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <span className="text-xs font-semibold text-ink-muted block mb-2">
                  Genres (optional)
                </span>
                <div className="flex flex-wrap gap-1.5">
                  {GENRES.map((genre) => {
                    const active = soloGenres.includes(genre.id);
                    return (
                      <button
                        key={genre.id}
                        type="button"
                        aria-pressed={active}
                        onClick={() => toggleItem(genre.id, setSoloGenres)}
                        className={`min-h-[34px] px-2.5 py-1 rounded-lg text-xs font-semibold border transition-colors ${
                          active
                            ? 'bg-ink text-cinema border-ink'
                            : 'bg-cinema/70 border-ink/15 text-ink-muted hover:text-ink'
                        }`}
                      >
                        {genre.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <label htmlFor="solo-runtime" className="inline-flex items-center gap-2.5 min-h-[36px]">
                <input
                  id="solo-runtime"
                  type="checkbox"
                  checked={soloRuntimeLimit}
                  onChange={(e) => setSoloRuntimeLimit(e.target.checked)}
                  className="w-4 h-4 accent-amber rounded"
                />
                <span className="text-xs font-medium text-ink">Under 2 hours (120 min)</span>
              </label>

              <button
                type="submit"
                disabled={loading}
                className="w-full min-h-[52px] px-5 rounded-xl bg-amber hover:bg-amber-hover text-[#14100c] font-bold text-base flex items-center justify-center gap-2.5 disabled:opacity-60 transition-colors"
              >
                {loading ? (
                  <Loader2 size={20} className="animate-spin" aria-hidden="true" />
                ) : (
                  <Play size={18} fill="currentColor" aria-hidden="true" />
                )}
                {loading ? 'Dealing deck...' : 'Start swiping'}
              </button>

              <button
                type="button"
                onClick={() => { setMode(null); setError(''); }}
                className="self-start inline-flex items-center gap-1.5 min-h-[44px] text-sm text-ink-muted hover:text-ink transition-colors"
              >
                <ArrowLeft size={16} aria-hidden="true" />
                Back
              </button>
            </motion.form>
          )}

          {mode === 'create' && (
            <motion.form
              key="create"
              onSubmit={handleCreate}
              initial={{ opacity: 0, y: 14 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -10 }}
              transition={{ duration: 0.2 }}
              className="ticket-panel rounded-2xl p-6 flex flex-col gap-5"
            >
              <div className="space-y-1.5">
                <h1 className="font-display text-3xl font-semibold text-ink">
                  Open a screening room
                </h1>
                <p className="text-sm text-ink-muted">
                  You will get a 6-character code to pass to the group.
                </p>
              </div>

              {error && (
                <div
                  role="alert"
                  aria-live="polite"
                  className="px-4 py-3 rounded-xl bg-pass/15 border border-pass/40 text-ink text-sm"
                >
                  {error}
                </div>
              )}

              <div className="flex flex-col gap-2">
                <label htmlFor="host-name" className="text-xs font-semibold text-ink-muted">
                  Your name (optional)
                </label>
                <input
                  id="host-name"
                  name="hostName"
                  type="text"
                  maxLength={30}
                  autoComplete="name"
                  placeholder="Host"
                  value={hostName}
                  onChange={(e) => setHostName(e.target.value)}
                  className="w-full min-h-[48px] px-4 rounded-xl bg-cinema border border-ink/15 text-ink text-base placeholder:text-ink-subtle"
                />
              </div>

              <button
                type="submit"
                disabled={loading}
                className="w-full min-h-[52px] px-5 rounded-xl bg-amber hover:bg-amber-hover text-[#14100c] font-bold text-base flex items-center justify-center gap-2.5 disabled:opacity-60 transition-colors"
              >
                {loading ? (
                  <Loader2 size={20} className="animate-spin" aria-hidden="true" />
                ) : (
                  <ArrowRight size={20} aria-hidden="true" />
                )}
                {loading ? 'Opening room...' : 'Generate room code'}
              </button>

              <button
                type="button"
                onClick={() => { setMode(null); setError(''); }}
                className="self-start inline-flex items-center gap-1.5 min-h-[44px] text-sm text-ink-muted hover:text-ink transition-colors"
              >
                <ArrowLeft size={16} aria-hidden="true" />
                Back
              </button>
            </motion.form>
          )}

          {mode === 'join' && (
            <motion.form
              key="join"
              onSubmit={handleJoin}
              initial={{ opacity: 0, y: 14 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -10 }}
              transition={{ duration: 0.2 }}
              className="ticket-panel rounded-2xl p-6 flex flex-col gap-5"
            >
              <div className="space-y-1.5">
                <h1 className="font-display text-3xl font-semibold text-ink">
                  Join a screening
                </h1>
                <p className="text-sm text-ink-muted">
                  Enter the room code shared by your host.
                </p>
              </div>

              {error && (
                <div
                  role="alert"
                  aria-live="polite"
                  className="px-4 py-3 rounded-xl bg-pass/15 border border-pass/40 text-ink text-sm"
                >
                  {error}
                </div>
              )}

              <div className="flex flex-col gap-2">
                <label htmlFor="join-room-code" className="text-xs font-semibold text-ink-muted">
                  Room code
                </label>
                <input
                  id="join-room-code"
                  name="roomCode"
                  type="text"
                  maxLength={6}
                  required
                  autoComplete="off"
                  autoCorrect="off"
                  autoCapitalize="characters"
                  spellCheck={false}
                  placeholder="ABC123"
                  value={roomCode}
                  onChange={(e) => setRoomCode(e.target.value.toUpperCase())}
                  className="w-full min-h-[56px] px-4 rounded-xl bg-cinema border border-ink/15 text-ink font-mono text-2xl font-semibold tracking-[0.28em] text-center placeholder:text-ink-subtle/50"
                />
              </div>

              <div className="flex flex-col gap-2">
                <label htmlFor="join-display-name" className="text-xs font-semibold text-ink-muted">
                  Your name
                </label>
                <input
                  id="join-display-name"
                  name="displayName"
                  type="text"
                  maxLength={30}
                  required
                  autoComplete="name"
                  placeholder="Enter your name"
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  className="w-full min-h-[48px] px-4 rounded-xl bg-cinema border border-ink/15 text-ink text-base placeholder:text-ink-subtle"
                />
              </div>

              <button
                type="submit"
                disabled={loading}
                className="w-full min-h-[52px] px-5 rounded-xl bg-amber hover:bg-amber-hover text-[#14100c] font-bold text-base flex items-center justify-center gap-2.5 disabled:opacity-60 transition-colors"
              >
                {loading ? (
                  <Loader2 size={20} className="animate-spin" aria-hidden="true" />
                ) : (
                  <ArrowRight size={20} aria-hidden="true" />
                )}
                {loading ? 'Joining...' : 'Enter waiting room'}
              </button>

              <button
                type="button"
                onClick={() => { setMode(null); setError(''); }}
                className="self-start inline-flex items-center gap-1.5 min-h-[44px] text-sm text-ink-muted hover:text-ink transition-colors"
              >
                <ArrowLeft size={16} aria-hidden="true" />
                Back
              </button>
            </motion.form>
          )}
        </AnimatePresence>
      </div>

      <footer className="pb-2 text-xs text-ink-subtle flex items-center justify-between border-t border-ink/10 pt-4">
        <span>Solo or group screening picker.</span>
        {catalogStats && (
          <span className="font-mono tabular-nums">{catalogStats.industries.length} industries</span>
        )}
      </footer>
    </div>
  );
}
