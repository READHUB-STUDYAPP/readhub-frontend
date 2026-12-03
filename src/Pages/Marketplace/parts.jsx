import { FiStar } from 'react-icons/fi';

import { formatMoney } from '../../services/billing';
import { ratingCountLabel, ratingLabel } from '../../services/marketplace';

/**
 * The three things every listing shows wherever it appears.
 *
 * Shared between the shelf and the book's own page rather than written twice,
 * because the two disagreeing is how a price reads one way in the grid and
 * another on the page somebody actually pays from.
 */

/**
 * A book's cover.
 *
 * Fixed to a 2:3 box by the caller and cropped to fill it. Covers arrive from
 * authors at whatever proportion their designer handed them, and letting each
 * one take its natural height turns a tidy grid into a ragged one — on a
 * phone, where the grid is two across, a single tall cover pushes its
 * neighbour's price off the fold.
 *
 * The alt text names the book rather than saying "cover", because a screen
 * reader announces the role already and "Cover of Cover of Things Fall Apart"
 * is what the other reading produces.
 */
export function Cover({ book, className = '' }) {
  return (
    <img
      src={book?.coverUrl || '/note_stack.svg'}
      alt={book?.title ? `Cover of ${book.title}` : ''}
      loading="lazy"
      className={`rounded-lg bg-surface-variant object-cover ${className}`}
    />
  );
}

/**
 * What readers made of it.
 *
 * An unrated book says so in words instead of showing five empty stars. Five
 * empty stars is a rating — the worst one — and a book nobody has reviewed
 * has not earned it.
 *
 * The stars are decoration; the sentence beside them is the accessible
 * version, so the row reads once rather than as ten icons and a number.
 */
export function Stars({ average, count, size = 14 }) {
  const label = ratingLabel(average);
  const counted = ratingCountLabel(count);

  if (!label) {
    return <span className="text-label_Medium text-ink-faint">No ratings yet</span>;
  }

  const filled = Math.round(average);

  return (
    <span className="flex min-w-0 items-center gap-1">
      <span className="flex shrink-0 items-center" aria-hidden="true">
        {[1, 2, 3, 4, 5].map((position) => (
          <FiStar
            key={position}
            size={size}
            className={position <= filled ? 'fill-warning text-warning' : 'text-ink-faint'}
          />
        ))}
      </span>
      <span className="truncate text-label_Medium text-ink-soft">
        {label}
        {counted ? ` · ${counted}` : ''}
      </span>
    </span>
  );
}

/**
 * One reader's score, on their own review.
 *
 * Stars and nothing else. `Stars` above summarises a whole book and prints
 * the average beside them, which under a single review reads as "4.0 · 1
 * rating" — a statistic about one person's opinion, which is just that
 * opinion said twice.
 */
export function ReviewStars({ rating, size = 14 }) {
  const score = Number(rating);
  if (!Number.isFinite(score) || score < 1) return null;

  return (
    <span className="flex shrink-0 items-center">
      <span className="sr-only">{`${score} out of 5`}</span>
      {[1, 2, 3, 4, 5].map((position) => (
        <FiStar
          key={position}
          size={size}
          aria-hidden="true"
          className={position <= score ? 'fill-warning text-warning' : 'text-ink-faint'}
        />
      ))}
    </span>
  );
}

/**
 * The price, exactly as the server sent it.
 *
 * `formatMoney` returns null for an amount it cannot read, and that must not
 * fall through to ₦0 next to a working Buy button. A listing we cannot price
 * says so and the page refuses to sell it.
 */
export function Price({ priceMinor, currency, className = '' }) {
  const price = formatMoney(priceMinor, currency);

  return (
    <span className={`tabular-nums ${price ? 'text-ink' : 'text-ink-faint'} ${className}`}>
      {price ?? 'Price unavailable'}
    </span>
  );
}
