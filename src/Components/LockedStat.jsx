import { FiLock } from 'react-icons/fi';
import { useNavigate } from 'react-router-dom';

import { useCanOfferUpgrade } from '../services/billingSummary';

/**
 * A figure the reader's plan does not include, standing where that figure
 * would be.
 *
 * `GET book/stats` omits `totalHoursRead` and `bestStreak` rather than
 * zeroing them when the reader lacks `insights.advancedStatistics`, and says
 * which state it is in with `advanced`. The screens read those fields with
 * `?? 0`, so a withheld lifetime total rendered as "0h" — which tells
 * somebody who has been reading here for two years that they have read
 * nothing. The server went out of its way not to tell that lie; the client
 * should not invent it on the way to the screen.
 *
 * The lock is unconditional and the offer is not. There is nothing to sell to
 * a reader who already pays, or on an instance with no plans on sale, but the
 * figure is withheld from them just the same and the tile still has to say so
 * instead of making a number up. So the whole tile becomes the button only
 * when there is somewhere for it to lead.
 *
 * The tile is the target rather than a link inside it. These sit two to a row
 * on a phone, where a word of body text is not something a thumb can hit, and
 * a button the size of the card keeps the row the height it already was.
 */
export default function LockedStat({ label }) {
  const navigate = useNavigate();
  const canOffer = useCanOfferUpgrade();

  const body = (
    <>
      {/* The lock sits where the tile's own icon would, so the row still
          scans as four tiles rather than three and a gap. */}
      <span className="flex h-6 w-6 items-center justify-center rounded-full bg-brand-wash">
        <FiLock size={12} className="text-brand" aria-hidden="true" />
      </span>
      {/* An em dash, not a zero. It is the one mark that reads as "not shown"
          rather than as a measurement. */}
      <span className="font-semibold text-xl text-ink-faint" aria-hidden="true">
        —
      </span>
      <span className="font-light">
        {label}
        <span className="sr-only">: not shown on your plan</span>
      </span>
      {canOffer && <span className="text-sm font-semibold text-brand">See plans</span>}
    </>
  );

  const shell = 'flex flex-col gap-3 bg-surface p-5 rounded-lg';

  if (!canOffer) return <div className={shell}>{body}</div>;

  return (
    <button
      type="button"
      onClick={() => navigate('/plans')}
      className={`${shell} text-left transition-colors hover:bg-surface-variant`}
    >
      {body}
    </button>
  );
}
