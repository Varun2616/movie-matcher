import { X, Heart, ShieldAlert } from 'lucide-react';

export default function ActionButtons({ onAction, vetosLeft, disableVeto, isTiebreaker }) {
  return (
    <div className="flex items-center justify-center gap-5 w-full">
      <button
        type="button"
        onClick={() => onAction('left')}
        aria-label="Pass on this film"
        className="w-16 h-16 flex items-center justify-center bg-surface border border-pass/45 text-pass rounded-full hover:bg-pass hover:text-ink transition-colors"
      >
        <X size={26} strokeWidth={2.5} aria-hidden="true" />
      </button>

      <button
        type="button"
        onClick={() => onAction('veto')}
        disabled={disableVeto}
        aria-label={
          isTiebreaker
            ? 'Veto unavailable during tiebreaker'
            : `Veto this film (${vetosLeft} remaining)`
        }
        className={`relative w-14 h-14 flex flex-col items-center justify-center rounded-full border transition-colors ${
          disableVeto
            ? 'bg-surface/40 border-ink/10 text-ink-subtle opacity-45'
            : 'bg-surface border-veto/55 text-veto hover:bg-veto hover:text-[#14100c]'
        }`}
      >
        <ShieldAlert size={21} strokeWidth={2.2} aria-hidden="true" />
        {!isTiebreaker && (
          <span
            className={`absolute -top-2 -right-2 font-mono text-[10px] font-semibold px-1.5 py-0.5 rounded-full border border-cinema tabular-nums ${
              disableVeto ? 'bg-surface-raised text-ink-subtle' : 'bg-veto text-[#14100c]'
            }`}
          >
            {vetosLeft}
          </span>
        )}
      </button>

      <button
        type="button"
        onClick={() => onAction('right')}
        aria-label="Shortlist this film"
        className="w-16 h-16 flex items-center justify-center bg-surface border border-approve/50 text-approve rounded-full hover:bg-approve hover:text-[#14100c] transition-colors"
      >
        <Heart size={24} strokeWidth={2.4} fill="currentColor" aria-hidden="true" />
      </button>
    </div>
  );
}
