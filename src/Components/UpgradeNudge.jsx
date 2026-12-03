import { FiTrendingUp } from 'react-icons/fi';
import { useNavigate } from 'react-router-dom';

import { useBillingSummary, useCanOfferUpgrade } from '../services/billingSummary';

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
 *
 * It sells one thing: a plan bought by this person, for this person. A limit
 * the server weighs against a community belongs to the community, is bought
 * with `payerType: 'community'`, and can only be bought by that community's
 * owner — a different subject, a different plan audience and a different
 * buyer. `CommunityPlanCard` is the sibling that sells those, and the split is
 * what keeps a reader from being shown a community's offer or the other way
 * round. This component stays reader-only on purpose; `useCanOfferUpgrade` is
 * its gate and speaks only for the reader.
 */

/**
 * What to say to a reader whose plan ran out, as opposed to one who never had
 * one. Fixed copy rather than a per-surface prop: the sentence somebody in
 * this state needs is the same on every screen, and it is the one
 * SubscriptionCard already uses.
 */
const LAPSED = {
  title: 'Your plan has ended',
  message: 'Nothing you made was deleted — renewing brings it all back.',
  action: 'Renew',
};

export default function UpgradeNudge({ variant = 'quiet', title, message, className = '' }) {
  const navigate = useNavigate();
  const canOffer = useCanOfferUpgrade();

  /*
    The standing, not just the yes/no.

    'lapsed' passes the gate above — correctly, there is something to sell —
    but "Room to grow" and "everything you read today stays free" are written
    for somebody who has never paid. Said to a reader whose plan ran out last
    week, they read as though we had not noticed. No extra request: this is
    the same cached answer `useCanOfferUpgrade` just asked for.
  */
  const { value } = useBillingSummary();
  const lapsed = value?.standing === 'lapsed';

  if (!canOffer) return null;

  const copy = lapsed ? LAPSED : { title, message, action: 'See plans' };
  const seePlans = () => navigate('/plans');

  /*
    The quiet variant is a sentence with a link under it, not a banner.

    Somebody who came to Buddies came to read with people. A coloured block
    across the top of that screen is an advert interrupting the thing they
    asked for, and the honest version of this is a line they can ignore.

    The action is still a real h-11 button rather than a word inside the
    sentence: on these pages it is the only call to action on the screen, and
    a 16px-tall inline target is not something a thumb can hit.
  */
  if (variant === 'quiet') {
    return (
      <div className={`flex flex-col items-start ${className}`}>
        <p className="text-label_Medium text-ink-soft">{copy.message}</p>
        <button
          type="button"
          onClick={seePlans}
          className="inline-flex h-11 items-center text-label_Medium font-semibold text-brand underline"
        >
          {copy.action}
        </button>
      </div>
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
          <span className="text-tittle_Small font-bold text-ink">{copy.title}</span>
          <span className="text-body_Small text-ink-soft">{copy.message}</span>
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
        {copy.action}
      </button>
    </section>
  );
}
