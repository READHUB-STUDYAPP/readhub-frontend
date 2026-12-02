import { FiTrendingUp } from 'react-icons/fi';
import { useNavigate } from 'react-router-dom';

import { useCanOfferUpgrade } from '../services/billingSummary';

/**
 * An offer, for a reader who has not been refused anything yet.
 *
 * `UpgradePrompt` already handles the moment a limit actually bites: the
 * server answers 402, the interceptor publishes it, and the reader is told in
 * the server's own words what they just ran into. That covers everybody who
 * has hit a wall. It covers nobody who has not — and until this, the only
 * other way to the plans was one row on the profile.
 *
 * So this is the quiet half: a line on the pages where the limits live, and
 * one card on the home screen. It never appears for somebody who is already
 * paying, and never when there is nothing on sale; both of those checks live
 * in `useCanOfferUpgrade` so a new entry point cannot forget one.
 */
export default function UpgradeNudge({ variant = 'quiet', title, message, className = '' }) {
  const navigate = useNavigate();
  const canOffer = useCanOfferUpgrade();

  if (!canOffer) return null;

  const seePlans = () => navigate('/plans');

  /*
    The quiet variant is a sentence with a link in it, not a banner.

    Somebody who came to Communities came to read with people. A coloured
    block across the top of that screen is an advert interrupting the thing
    they asked for, and the honest version of this is a line they can ignore.
  */
  if (variant === 'quiet') {
    return (
      <p className={`text-label_Medium text-ink-soft ${className}`}>
        {message}{' '}
        <button type="button" onClick={seePlans} className="font-semibold text-brand underline">
          See plans
        </button>
      </p>
    );
  }

  return (
    <section
      className={`flex flex-col gap-4 rounded-[20px] border border-line bg-surface p-4 sm:flex-row sm:items-center sm:justify-between ${className}`}
    >
      <div className="flex min-w-0 items-start gap-3">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-brand-wash">
          <FiTrendingUp className="text-brand-strong" size={18} aria-hidden="true" />
        </span>
        <span className="flex min-w-0 flex-col gap-0.5">
          <span className="text-tittle_Small font-bold text-ink">{title}</span>
          <span className="text-body_Small text-ink-soft">{message}</span>
        </span>
      </div>

      {/* Full width on a phone, where a button beside the text would leave
          both too narrow to read; its own size once there is room. */}
      <button
        type="button"
        onClick={seePlans}
        className="h-11 w-full shrink-0 rounded-full px-5 text-label_Large font-semibold text-white sm:w-auto"
        style={{ backgroundColor: 'var(--brand-500)' }}
      >
        See plans
      </button>
    </section>
  );
}
