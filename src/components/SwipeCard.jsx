import { forwardRef, useImperativeHandle, useState } from 'react';
import { motion, useMotionValue, useTransform, animate } from 'framer-motion';
import { Play, Info, Star, Clock } from 'lucide-react';

function formatRuntime(minutes) {
  if (!minutes || minutes <= 0) return null;
  const hrs = Math.floor(minutes / 60);
  const mins = minutes % 60;
  if (!hrs) return `${mins}m`;
  return `${hrs}h ${mins.toString().padStart(2, '0')}m`;
}

const SwipeCard = forwardRef(({ movie, index, isFront, isTiebreaker, onSwipe, onVeto, onOpenDetails }, ref) => {
  const x = useMotionValue(0);
  const y = useMotionValue(0);
  const [imgFailed, setImgFailed] = useState(false);
  const [isAnimatingOut, setIsAnimatingOut] = useState(false);

  const rotate = useTransform(x, [-220, 220], [-9, 9]);
  const likeOpacity = useTransform(x, [20, 120], [0, 1]);
  const nopeOpacity = useTransform(x, [-20, -120], [0, 1]);
  const vetoOpacity = useTransform(y, [30, 150], [0, isTiebreaker ? 0 : 1]);

  useImperativeHandle(ref, () => ({
    triggerSwipe: async (direction) => {
      if (isAnimatingOut) return;
      setIsAnimatingOut(true);

      const duration = 0.28;
      if (direction === 'left') {
        await animate(x, -480, { duration, ease: 'easeOut' });
        onSwipe('left');
      } else if (direction === 'right') {
        await animate(x, 480, { duration, ease: 'easeOut' });
        onSwipe('right');
      } else if (direction === 'down' && !isTiebreaker) {
        await animate(y, 640, { duration, ease: 'easeOut' });
        onVeto();
      } else {
        setIsAnimatingOut(false);
      }
    }
  }), [isAnimatingOut, isTiebreaker, onSwipe, onVeto, x, y]);

  const handleDragEnd = (_event, info) => {
    if (isAnimatingOut) return;
    const swipeThreshold = 100;
    const swipeDownThreshold = 140;

    if (info.offset.x > swipeThreshold) {
      onSwipe('right');
    } else if (info.offset.x < -swipeThreshold) {
      onSwipe('left');
    } else if (!isTiebreaker && info.offset.y > swipeDownThreshold) {
      onVeto();
    } else {
      animate(x, 0, { type: 'spring', stiffness: 360, damping: 26 });
      animate(y, 0, { type: 'spring', stiffness: 360, damping: 26 });
    }
  };

  const scale = isFront ? 1 : 1 - index * 0.04;
  const yOffset = isFront ? 0 : index * -12;
  const runtimeLabel = formatRuntime(movie.runtime);

  return (
    <motion.article
      className="absolute w-full h-[63vh] max-h-[580px] rounded-2xl border border-ink/15 overflow-hidden bg-surface origin-bottom select-none"
      style={{
        x,
        y,
        rotate,
        scale,
        top: yOffset,
        zIndex: 10 - index,
        boxShadow: isFront ? '0 22px 48px rgba(0, 0, 0, 0.58)' : '0 10px 24px rgba(0, 0, 0, 0.35)',
        touchAction: isFront ? 'none' : 'auto',
      }}
      drag={isFront && !isAnimatingOut}
      dragConstraints={{ left: 0, right: 0, top: 0, bottom: 0 }}
      dragElastic={0.75}
      onDragEnd={handleDragEnd}
      whileTap={isFront ? { cursor: 'grabbing' } : undefined}
    >
      {/* Poster Image or Editorial Fallback */}
      {movie.thumbnail && !imgFailed ? (
        <img
          src={movie.thumbnail}
          alt={`${movie.title} poster`}
          draggable={false}
          loading={isFront ? 'eager' : 'lazy'}
          fetchPriority={isFront ? 'high' : 'auto'}
          onError={() => setImgFailed(true)}
          className="absolute inset-0 w-full h-full object-cover pointer-events-none"
        />
      ) : (
        <div className="absolute inset-0 flex flex-col items-center justify-center p-8 text-center bg-surface-raised">
          <span className="font-mono text-xs uppercase tracking-[0.2em] text-amber mb-2">
            {movie.year || 'Feature'}
          </span>
          <span className="font-display text-3xl font-semibold text-ink">{movie.title}</span>
        </div>
      )}

      {/* Cinema Vignette Scrim */}
      <div
        className="absolute inset-0 pointer-events-none"
        style={{
          background:
            'linear-gradient(180deg, rgba(13,11,10,0.35) 0%, rgba(13,11,10,0.12) 34%, rgba(13,11,10,0.72) 66%, rgba(13,11,10,0.97) 100%)',
        }}
      />

      {/* Top Metadata Strip */}
      <div className="absolute top-3.5 left-3.5 right-3.5 flex items-center justify-between gap-2 z-10 pointer-events-none">
        <div className="flex items-center gap-1.5 flex-wrap">
          {movie.vote_average > 0 && (
            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-cinema/85 border border-ink/15 text-xs font-mono font-semibold text-amber tabular-nums">
              <Star size={12} fill="currentColor" aria-hidden="true" />
              {movie.vote_average.toFixed(1)}
            </span>
          )}
          {runtimeLabel && (
            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-cinema/85 border border-ink/15 text-xs font-mono text-ink tabular-nums">
              <Clock size={12} aria-hidden="true" />
              {runtimeLabel}
            </span>
          )}
        </div>

        {isFront && (
          <button
            type="button"
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation();
              onOpenDetails(movie);
            }}
            aria-label={`View screening details for ${movie.title}`}
            className="pointer-events-auto w-11 h-11 rounded-full bg-cinema/85 hover:bg-amber hover:text-[#14100c] border border-ink/20 text-ink flex items-center justify-center transition-colors"
          >
            <Info size={19} aria-hidden="true" />
          </button>
        )}
      </div>

      {/* Swipe Feedback Stamps */}
      <motion.div
        aria-hidden="true"
        className="absolute inset-0 bg-approve/25 flex items-center justify-center pointer-events-none z-20"
        style={{ opacity: likeOpacity }}
      >
        <div className="border-4 border-approve text-approve font-display font-bold text-4xl py-2 px-5 rounded-xl -rotate-12 tracking-wide bg-cinema/80">
          SHORTLIST
        </div>
      </motion.div>

      <motion.div
        aria-hidden="true"
        className="absolute inset-0 bg-pass/25 flex items-center justify-center pointer-events-none z-20"
        style={{ opacity: nopeOpacity }}
      >
        <div className="border-4 border-pass text-pass font-display font-bold text-4xl py-2 px-5 rounded-xl rotate-12 tracking-wide bg-cinema/80">
          PASS
        </div>
      </motion.div>

      {!isTiebreaker && (
        <motion.div
          aria-hidden="true"
          className="absolute inset-0 bg-veto/30 flex flex-col items-center justify-center pointer-events-none z-20"
          style={{ opacity: vetoOpacity }}
        >
          <div className="border-4 border-veto text-veto font-display font-bold text-4xl py-2 px-5 rounded-xl tracking-wide bg-cinema/85 mb-2">
            VETO
          </div>
          <span className="text-xs font-semibold text-ink bg-cinema/90 px-3 py-1 rounded-md border border-veto/40">
            Blocks from winning
          </span>
        </motion.div>
      )}

      {/* Bottom Film Info */}
      <div className="absolute bottom-0 left-0 right-0 p-5 flex flex-col gap-2 pointer-events-none z-10">
        {movie.genres && movie.genres.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {movie.genres.slice(0, 3).map((g) => (
              <span
                key={g}
                className="text-[11px] font-medium text-amber bg-amber/12 border border-amber/25 px-2 py-0.5 rounded"
              >
                {g}
              </span>
            ))}
          </div>
        )}

        <div>
          <h2 className="font-display text-2xl sm:text-3xl font-semibold tracking-tight text-ink leading-tight line-clamp-2">
            {movie.title}
          </h2>
          <p className="text-ink-muted text-sm mt-1 flex items-center gap-2 font-mono tabular-nums">
            <span>{movie.year || 'Year N/A'}</span>
            {movie.director && (
              <>
                <span aria-hidden="true">/</span>
                <span className="font-sans truncate text-ink-muted">{movie.director}</span>
              </>
            )}
          </p>
        </div>

        {movie.cast && movie.cast.length > 0 && (
          <p className="text-xs text-ink-muted line-clamp-1">
            {movie.cast.slice(0, 3).join(', ')}
          </p>
        )}

        {movie.whereToWatch && movie.whereToWatch.length > 0 && (
          <div className="flex gap-1.5 mt-1 overflow-x-auto no-scrollbar">
            {movie.whereToWatch.slice(0, 3).map((platform) => (
              <span
                key={platform}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-surface-raised/90 border border-ink/15 text-[11px] font-medium text-ink shrink-0"
              >
                <Play size={10} className="fill-amber text-amber" aria-hidden="true" />
                {platform}
              </span>
            ))}
          </div>
        )}
      </div>
    </motion.article>
  );
});

SwipeCard.displayName = 'SwipeCard';

export default SwipeCard;
