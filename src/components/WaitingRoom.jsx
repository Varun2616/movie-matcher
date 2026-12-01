import { useState, useEffect, useRef } from 'react';
import { motion } from 'framer-motion';
import { Check, Play, Users, Sliders, Loader2, Crown, Share2, X } from 'lucide-react';
import { fetchPlayers, fetchRoomStatus, updateRoomSettings, startRoom } from '../api';
import { socket } from '../socket';

const INDUSTRIES = [
  { id: 'hollywood', label: 'Hollywood', code: 'US' },
  { id: 'bollywood', label: 'Bollywood', code: 'HI' },
  { id: 'kollywood', label: 'Kollywood', code: 'TA' },
  { id: 'malayalam', label: 'Malayalam', code: 'ML' },
  { id: 'tollywood', label: 'Tollywood', code: 'TE' },
  { id: 'korean', label: 'Korean', code: 'KR' },
  { id: 'indonesian', label: 'Indonesian', code: 'ID' },
  { id: 'japanese', label: 'Japanese', code: 'JP' },
  { id: 'world', label: 'World Cinema', code: 'EU' },
];

const LANGUAGES = [
  { id: 'en', label: 'English' },
  { id: 'hi', label: 'Hindi' },
  { id: 'ta', label: 'Tamil' },
  { id: 'ml', label: 'Malayalam' },
  { id: 'te', label: 'Telugu' },
  { id: 'ko', label: 'Korean' },
  { id: 'id', label: 'Indonesian' },
  { id: 'ja', label: 'Japanese' },
  { id: 'fr', label: 'French' },
  { id: 'es', label: 'Spanish' },
];

const PROVIDERS = [
  { id: '8', label: 'Netflix' },
  { id: '119', label: 'Prime Video' },
  { id: '337', label: 'Disney+' },
  { id: '1899', label: 'Max' },
  { id: '15', label: 'Hulu' },
  { id: '350', label: 'Apple TV+' },
];

const GENRES = [
  { id: '28', label: 'Action' },
  { id: '35', label: 'Comedy' },
  { id: '18', label: 'Drama' },
  { id: '53', label: 'Thriller' },
  { id: '27', label: 'Horror' },
  { id: '878', label: 'Sci-Fi' },
  { id: '10749', label: 'Romance' },
  { id: '80', label: 'Crime' },
  { id: '16', label: 'Animation' },
  { id: '9648', label: 'Mystery' },
];

function splitCsv(value) {
  return (value || '').split(',').map((s) => s.trim()).filter(Boolean);
}

export default function WaitingRoom({ roomCode, sessionId, isHost, displayName, onStartSwiping, onLeaveRoom }) {
  const [hostName, setHostName] = useState('Host');
  const [players, setPlayers] = useState([]);
  const [isCopied, setIsCopied] = useState(false);
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState('');

  // Room settings state (hydrated from backend and synced via socket)
  const [targetRecs, setTargetRecs] = useState(12);
  const [selectedIndustries, setSelectedIndustries] = useState([]);
  const [selectedLanguages, setSelectedLanguages] = useState([]);
  const [selectedProviders, setSelectedProviders] = useState([]);
  const [selectedGenres, setSelectedGenres] = useState([]);
  const [runtimeLimit, setRuntimeLimit] = useState(false);
  const [watchRegion, setWatchRegion] = useState('IN');

  const endDialogRef = useRef(null);

  const applyRoomSettings = (room) => {
    if (!room) return;
    if (typeof room.target_recommendations === 'number') {
      setTargetRecs(room.target_recommendations);
    }
    setSelectedIndustries(splitCsv(room.industry_filter));
    setSelectedLanguages(splitCsv(room.language_filter));
    setSelectedProviders(splitCsv(room.provider_filter));
    setSelectedGenres(splitCsv(room.genre_filter));
    setRuntimeLimit(Boolean(room.runtime_limit));
    if (room.watch_region) {
      setWatchRegion(room.watch_region);
    }
  };

  // Load initial players & room settings
  useEffect(() => {
    const loadPlayers = async () => {
      try {
        const data = await fetchPlayers(roomCode);
        setPlayers(data.players || []);
        if (data.host_name) setHostName(data.host_name);
      } catch (err) {
        console.error('Failed to fetch players:', err);
      }
    };

    const loadStatus = async () => {
      try {
        const statusData = await fetchRoomStatus(roomCode);
        applyRoomSettings(statusData);
        if (!isHost && (statusData.status === 'swiping' || statusData.status === 'tiebreaker')) {
          onStartSwiping();
        }
      } catch (err) {
        console.error('Failed to fetch room status:', err);
      }
    };

    loadPlayers();
    loadStatus();

    socket.on('player_left', loadPlayers);
    socket.on('player_joined', loadPlayers);
    socket.on('settings_updated', applyRoomSettings);

    const interval = setInterval(loadPlayers, 4000);
    return () => {
      clearInterval(interval);
      socket.off('player_left', loadPlayers);
      socket.off('player_joined', loadPlayers);
      socket.off('settings_updated', applyRoomSettings);
    };
  }, [roomCode, isHost, onStartSwiping]);

  // Non-host listens for game_started
  useEffect(() => {
    if (isHost) return;
    const onGameStarted = () => onStartSwiping();
    socket.on('game_started', onGameStarted);
    return () => socket.off('game_started', onGameStarted);
  }, [isHost, onStartSwiping]);

  // Fallback light-dismiss for browsers without <dialog closedby="any">
  useEffect(() => {
    const dialog = endDialogRef.current;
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

  const handleShareCode = async () => {
    const shareText = `Join my Movie Matcher room. Code: ${roomCode}`;
    const copyCode = () => {
      navigator.clipboard.writeText(roomCode).then(() => {
        setIsCopied(true);
        setTimeout(() => setIsCopied(false), 2000);
      }).catch(() => {});
    };

    if (navigator.share) {
      try {
        await navigator.share({ title: 'Movie Matcher', text: shareText });
      } catch (err) {
        if (err.name !== 'AbortError') copyCode();
      }
    } else {
      copyCode();
    }
  };

  const toggleSelection = (id, setter) => {
    setter((prev) => (prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]));
  };

  const handleStart = async () => {
    setStarting(true);
    setError('');
    try {
      await updateRoomSettings(roomCode, sessionId, {
        target_recommendations: targetRecs,
        industry_filter: selectedIndustries.join(','),
        language_filter: selectedLanguages.join(','),
        provider_filter: selectedProviders.join(','),
        genre_filter: selectedGenres.join(','),
        runtime_limit: runtimeLimit,
        watch_region: watchRegion,
      });
      await startRoom(roomCode, sessionId);
      onStartSwiping();
    } catch (err) {
      setError(err.message);
    } finally {
      setStarting(false);
    }
  };

  const handleLeaveClick = () => {
    socket.emit('leave_room', { room_code: roomCode, session_id: sessionId });
    onLeaveRoom();
  };

  const confirmEndSession = () => {
    endDialogRef.current?.close();
    socket.emit('leave_room', { room_code: roomCode, session_id: sessionId });
    onLeaveRoom();
  };

  const activeFiltersSummary = [
    ...selectedIndustries.map((id) => INDUSTRIES.find((i) => i.id === id)?.label || id),
    ...selectedGenres.map((id) => GENRES.find((g) => g.id === id)?.label || id),
    ...(runtimeLimit ? ['Under 2h'] : []),
  ];

  return (
    <div className="min-h-[100dvh] w-full max-w-lg mx-auto px-5 py-8 flex flex-col gap-5">
      <header className="flex items-end justify-between border-b border-ink/10 pb-4">
        <div>
          <h1 className="font-display text-2xl font-semibold text-ink tracking-tight">
            Screening Lobby
          </h1>
          <p className="text-sm text-ink-muted mt-0.5">
            {isHost ? `Hosting as ${displayName}` : `Joined as ${displayName}`}
          </p>
        </div>
        <span className="font-mono text-xs uppercase tracking-[0.16em] text-amber border border-amber/35 bg-amber/10 px-2.5 py-1 rounded-md">
          Waiting
        </span>
      </header>

      {/* Room Ticket Stub */}
      <motion.section
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.25 }}
        aria-label="Room code"
        className="ticket-panel rounded-2xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
      >
        <div>
          <span className="text-xs font-medium text-ink-muted block">Pass this code to friends</span>
          <span className="font-mono text-4xl font-semibold tracking-[0.22em] text-ink tabular-nums mt-1 block">
            {roomCode}
          </span>
        </div>

        <button
          type="button"
          onClick={handleShareCode}
          className={`min-h-[46px] px-4 rounded-xl font-semibold text-sm inline-flex items-center justify-center gap-2 transition-colors ${
            isCopied
              ? 'bg-approve/20 text-approve border border-approve/40'
              : 'bg-surface-raised hover:bg-ink/10 text-ink border border-ink/15'
          }`}
        >
          {isCopied ? <Check size={17} aria-hidden="true" /> : <Share2 size={17} aria-hidden="true" />}
          {isCopied ? 'Code copied' : 'Share code'}
        </button>
      </motion.section>

      {/* Attendees */}
      <section aria-label="Attendees" className="ticket-panel rounded-2xl p-5">
        <div className="flex items-center justify-between mb-4">
          <div className="flex items-center gap-2 text-ink">
            <Users size={17} className="text-amber" aria-hidden="true" />
            <h2 className="text-sm font-semibold">Audience in room</h2>
          </div>
          <span className="font-mono text-xs text-ink-muted tabular-nums">
            {players.length + 1} joined
          </span>
        </div>

        <ul className="flex flex-col gap-2">
          <li className="flex items-center gap-3 px-3.5 py-2.5 rounded-xl bg-amber/10 border border-amber/25">
            <div className="w-8 h-8 rounded-full bg-amber text-[#14100c] flex items-center justify-center font-bold text-xs shrink-0">
              <Crown size={15} aria-hidden="true" />
            </div>
            <span className="text-sm font-semibold text-ink flex-grow truncate">
              {isHost ? `${hostName} (You)` : hostName}
            </span>
            <span className="font-mono text-[11px] uppercase tracking-wider text-amber">
              Host
            </span>
          </li>

          {players.map((player) => (
            <li
              key={player.session_id}
              className="flex items-center gap-3 px-3.5 py-2.5 rounded-xl bg-cinema/60 border border-ink/10"
            >
              <div className="w-8 h-8 rounded-full bg-surface-raised border border-ink/15 text-ink flex items-center justify-center font-semibold text-xs shrink-0">
                {player.display_name.charAt(0).toUpperCase()}
              </div>
              <span className="text-sm text-ink flex-grow truncate">
                {player.display_name}
                {player.session_id === sessionId && !isHost ? ' (You)' : ''}
              </span>
              {!player.is_connected && (
                <span className="text-xs text-ink-subtle">Offline</span>
              )}
            </li>
          ))}
        </ul>

        {players.length === 0 && (
          <p className="text-xs text-ink-subtle mt-3">
            Solo screening works too, or wait for others to enter the code.
          </p>
        )}
      </section>

      {/* Host Controls or Guest Read-Only Program */}
      {isHost ? (
        <section aria-label="Deck filters" className="ticket-panel rounded-2xl p-5 flex flex-col gap-6">
          <div className="flex items-center gap-2 text-ink">
            <Sliders size={17} className="text-amber" aria-hidden="true" />
            <h2 className="text-sm font-semibold">Program & filters</h2>
          </div>

          {/* Deck Size */}
          <div>
            <div className="flex items-center justify-between mb-2">
              <label htmlFor="target-recs" className="text-xs font-semibold text-ink-muted">
                Deck size
              </label>
              <span className="font-mono text-base font-semibold text-amber tabular-nums">
                {targetRecs} films
              </span>
            </div>
            <input
              id="target-recs"
              type="range"
              min={5}
              max={60}
              value={targetRecs}
              onChange={(e) => setTargetRecs(Number(e.target.value))}
              className="w-full h-2 bg-cinema rounded-full appearance-none cursor-pointer accent-amber"
            />
            <div className="flex justify-between font-mono text-[11px] text-ink-subtle mt-1.5 tabular-nums">
              <span>5</span>
              <span>30</span>
              <span>60</span>
            </div>
          </div>

          {/* Industries */}
          <div>
            <span id="industries-label" className="text-xs font-semibold text-ink-muted block mb-2.5">
              Cinema industries
            </span>
            <div role="group" aria-labelledby="industries-label" className="flex flex-wrap gap-2">
              {INDUSTRIES.map((ind) => {
                const active = selectedIndustries.includes(ind.id);
                return (
                  <button
                    key={ind.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => toggleSelection(ind.id, setSelectedIndustries)}
                    className={`min-h-[38px] px-3 py-1.5 rounded-lg text-xs font-semibold border inline-flex items-center gap-1.5 transition-colors ${
                      active
                        ? 'bg-amber text-[#14100c] border-amber'
                        : 'bg-cinema/70 border-ink/15 text-ink-muted hover:text-ink hover:border-ink/30'
                    }`}
                  >
                    <span aria-hidden="true" className={`font-mono text-[10px] ${active ? 'text-[#14100c]/75' : 'text-ink-subtle'}`}>
                      {ind.code}
                    </span>
                    {ind.label}
                  </button>
                );
              })}
            </div>
            {selectedIndustries.length === 0 && (
              <p className="text-xs text-ink-subtle mt-2">
                Leave unselected to mix across all 9 industries.
              </p>
            )}
          </div>

          {/* Genres */}
          <div>
            <span className="text-xs font-semibold text-ink-muted block mb-2.5">
              Genres
            </span>
            <div className="flex flex-wrap gap-2">
              {GENRES.map((genre) => {
                const active = selectedGenres.includes(genre.id);
                return (
                  <button
                    key={genre.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => toggleSelection(genre.id, setSelectedGenres)}
                    className={`min-h-[38px] px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors ${
                      active
                        ? 'bg-ink text-cinema border-ink'
                        : 'bg-cinema/70 border-ink/15 text-ink-muted hover:text-ink hover:border-ink/30'
                    }`}
                  >
                    {genre.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Languages */}
          <div>
            <span className="text-xs font-semibold text-ink-muted block mb-2.5">
              Spoken languages
            </span>
            <div className="flex flex-wrap gap-2">
              {LANGUAGES.map((lang) => {
                const active = selectedLanguages.includes(lang.id);
                return (
                  <button
                    key={lang.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => toggleSelection(lang.id, setSelectedLanguages)}
                    className={`min-h-[38px] px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors ${
                      active
                        ? 'bg-ink text-cinema border-ink'
                        : 'bg-cinema/70 border-ink/15 text-ink-muted hover:text-ink hover:border-ink/30'
                    }`}
                  >
                    {lang.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Streaming Platforms & Region */}
          <div>
            <div className="flex items-center justify-between mb-2.5">
              <span className="text-xs font-semibold text-ink-muted">
                Streaming platforms
              </span>
              <div className="flex items-center gap-1 text-xs">
                <label htmlFor="watch-region" className="text-ink-subtle">Region:</label>
                <select
                  id="watch-region"
                  value={watchRegion}
                  onChange={(e) => setWatchRegion(e.target.value)}
                  className="bg-cinema border border-ink/15 rounded-md px-2 py-1 text-xs text-ink font-mono"
                >
                  <option value="IN">IN</option>
                  <option value="US">US</option>
                </select>
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              {PROVIDERS.map((prov) => {
                const active = selectedProviders.includes(prov.id);
                return (
                  <button
                    key={prov.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => toggleSelection(prov.id, setSelectedProviders)}
                    className={`min-h-[38px] px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors ${
                      active
                        ? 'bg-amber/20 text-amber border-amber/50'
                        : 'bg-cinema/70 border-ink/15 text-ink-muted hover:text-ink hover:border-ink/30'
                    }`}
                  >
                    {prov.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Runtime Limit */}
          <div className="pt-1 border-t border-ink/10">
            <label htmlFor="runtime-limit" className="inline-flex items-center gap-3 min-h-[44px]">
              <input
                id="runtime-limit"
                type="checkbox"
                checked={runtimeLimit}
                onChange={(e) => setRuntimeLimit(e.target.checked)}
                className="w-4 h-4 accent-amber rounded"
              />
              <span className="text-sm font-medium text-ink">
                Keep runtime under 2 hours (120 min)
              </span>
            </label>
          </div>
        </section>
      ) : (
        <section aria-label="Current program" className="ticket-panel rounded-2xl p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-ink">Tonight&apos;s program</h2>
            <span className="font-mono text-xs text-amber tabular-nums">{targetRecs} films</span>
          </div>
          {activeFiltersSummary.length > 0 ? (
            <div className="flex flex-wrap gap-1.5">
              {activeFiltersSummary.map((item) => (
                <span
                  key={item}
                  className="px-2.5 py-1 rounded-md bg-cinema border border-ink/10 text-xs text-ink-muted"
                >
                  {item}
                </span>
              ))}
            </div>
          ) : (
            <p className="text-xs text-ink-muted">
              Open mix across industries and genres. Waiting for {hostName} to roll the deck.
            </p>
          )}
        </section>
      )}

      {error && (
        <div
          role="alert"
          aria-live="polite"
          className="px-4 py-3 rounded-xl bg-pass/15 border border-pass/40 text-ink text-sm"
        >
          {error}
        </div>
      )}

      {/* Footer Actions */}
      <div className="mt-auto pt-2 flex flex-col gap-3">
        {isHost ? (
          <>
            <button
              type="button"
              onClick={handleStart}
              disabled={starting}
              className="w-full min-h-[54px] px-5 rounded-xl bg-amber hover:bg-amber-hover text-[#14100c] font-bold text-base flex items-center justify-center gap-2.5 disabled:opacity-60 transition-colors"
            >
              {starting ? (
                <Loader2 size={20} className="animate-spin" aria-hidden="true" />
              ) : (
                <Play size={18} fill="currentColor" aria-hidden="true" />
              )}
              {starting ? 'Building deck...' : 'Roll the deck'}
            </button>

            <button
              type="button"
              onClick={() => endDialogRef.current?.showModal()}
              className="w-full min-h-[46px] px-4 rounded-xl border border-pass/35 text-pass hover:bg-pass/10 font-semibold text-sm transition-colors"
            >
              End screening
            </button>
          </>
        ) : (
          <>
            <div
              role="status"
              aria-live="polite"
              className="w-full min-h-[50px] px-4 rounded-xl ticket-panel text-ink-muted text-sm flex items-center justify-center gap-2.5"
            >
              <Loader2 size={17} className="animate-spin text-amber" aria-hidden="true" />
              <span>Waiting for {hostName} to start swiping...</span>
            </div>

            <button
              type="button"
              onClick={handleLeaveClick}
              className="w-full min-h-[46px] px-4 rounded-xl border border-ink/15 text-ink-muted hover:text-ink hover:bg-surface-raised font-semibold text-sm transition-colors"
            >
              Leave room
            </button>
          </>
        )}
      </div>

      {/* Native confirmation modal for ending the room */}
      <dialog
        ref={endDialogRef}
        closedby="any"
        aria-labelledby="end-dialog-title"
        className="m-auto w-[min(92vw,24rem)] rounded-2xl p-6"
      >
        <div className="flex items-start justify-between gap-4 mb-3">
          <h2 id="end-dialog-title" className="font-display text-xl font-semibold text-ink">
            Close screening room?
          </h2>
          <button
            type="button"
            onClick={() => endDialogRef.current?.close()}
            aria-label="Close confirmation"
            className="p-1.5 rounded-lg text-ink-muted hover:text-ink hover:bg-surface-raised"
          >
            <X size={18} aria-hidden="true" />
          </button>
        </div>
        <p className="text-sm text-ink-muted mb-6">
          This disconnects everyone currently in room <span className="font-mono text-ink">{roomCode}</span>.
        </p>
        <div className="flex items-center justify-end gap-3">
          <button
            type="button"
            autoFocus
            onClick={() => endDialogRef.current?.close()}
            className="min-h-[44px] px-4 rounded-xl border border-ink/15 text-sm font-semibold text-ink hover:bg-surface-raised"
          >
            Keep open
          </button>
          <button
            type="button"
            onClick={confirmEndSession}
            className="min-h-[44px] px-4 rounded-xl bg-pass text-ink text-sm font-semibold hover:opacity-90"
          >
            Close room
          </button>
        </div>
      </dialog>
    </div>
  );
}
