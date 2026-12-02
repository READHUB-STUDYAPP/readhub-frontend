import { FiStar } from 'react-icons/fi';

import { useBillingSummary } from '../services/billingSummary';

/**
 * The plan a reader is on, beside their name.
 *
 * It says the plan's name. A crown would say only "this person pays us
 * something", which is the one thing the reader already knows and the one
 * thing nobody else can act on — somebody on Basic and somebody on Pro would
 * wear the identical mark, so the badge would carry no information at all.
 * The name is what makes two plans look different, and it is also the only
 * differentiator that survives an admin renaming a plan or adding a third
 * tier, neither of which this file would hear about.
 *
 * Renders nothing unless we have actually been told the reader has a live
 * plan. "We could not ask billing" must not paint a badge, and must not paint
 * an empty gap where one usually is either.
 *
 * It only ever describes the signed-in reader. `GET /billing/me` answers for
 * the caller and nobody else, so this cannot be hung on a buddy's or a
 * community member's name without the server first choosing to publish other
 * people's plans — which is a product decision, not a UI one.
 */
export default function PlanBadge({ className = '' }) {
  const { known, value } = useBillingSummary();

  if (!known || !value?.subscribed) return null;

  // A plan whose name did not come through is exactly the generic crown this
  // component exists to avoid, so it shows nothing rather than "Premium".
  const planName = typeof value.planName === 'string' ? value.planName.trim() : '';
  if (!planName) return null;

  /*
    role="img" is what makes the aria-label below count.

    A bare span is role=generic, and aria-label is not honoured on generic, so
    the " plan" noun was silently dropped and a screen reader announced the
    visible text instead — the plan name alone, and on a narrow phone a
    truncated one. With a role, the label replaces the contents outright.
  */
  return (
    <span
      className={`inline-flex min-w-0 max-w-full items-center gap-1 rounded-full bg-brand-wash px-2 py-0.5 text-label_Small font-bold uppercase tracking-wide text-brand-strong ${className}`}
      role="img"
      aria-label={`${planName} plan`}
      title={`${planName} plan`}
    >
      <FiStar size={11} className="shrink-0" aria-hidden="true" />
      {/* Plan names are free text an admin types, so a long one has to be
          allowed to truncate rather than widen the row it sits in — on a
          390px home screen that row also holds the reading streak. */}
      <span className="truncate">{planName}</span>
    </span>
  );
}
