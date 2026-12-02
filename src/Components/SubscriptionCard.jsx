import { useEffect, useRef, useState } from 'react';
import { FiCreditCard } from 'react-icons/fi';
import { useNavigate } from 'react-router-dom';
import { toast } from 'react-toastify';

import { billingApi, formatMoney, intervalWords } from '../services/billing';
import {
  refreshBillingSummary,
  useBillingSummary,
  usePlansOnSale,
} from '../services/billingSummary';

/**
 * A reader's subscription, in Settings.
 *
 * Answers the three questions somebody actually opens this page with: what am
 * I paying for, when does it renew, and how do I stop. Anything else belongs
 * on the plans page.
 */

/** A date as a person would say it, or null if there isn't one. */
function when(iso) {
  if (!iso) return null;
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return null;
  return date.toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' });
}

/** Whether a date has already passed. */
function isPast(iso) {
  if (!iso) return false;
  const date = new Date(iso);
  return !Number.isNaN(date.getTime()) && date.getTime() < Date.now();
}

export default function SubscriptionCard() {
  const navigate = useNavigate();

  /*
    Read through the shared cache rather than asking billing again.

    This card and the plan badge want the same sentence from the same
    endpoint, and Settings can show both at once. The cache also means the
    cancel below updates every one of them: the badge beside the reader's name
    on the home screen comes from the same answer this card just changed.

    Three states for the plans, not two. "No plans are on sale" and "we could
    not ask" look identical in a boolean, and conflating them hides the Renew
    button from a lapsed subscriber the moment the plans call hiccups.
  */
  const { loading: loadingSummary, value: summary } = useBillingSummary();
  const { loading: loadingPlans, standing: plansState } = usePlansOnSale();
  const [cancelling, setCancelling] = useState(false);

  // Settings is a page people leave quickly; the cancel call outlives it.
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  const cancel = async () => {
    const sure = window.confirm(
      'Stop your subscription renewing? You keep everything until the period you have paid for ends.',
    );
    if (!sure) return;

    setCancelling(true);
    try {
      await billingApi.cancel();
      // Said before the refresh, not after it: the cancellation is already
      // done, and making the confirmation wait on another round trip is how a
      // reader ends up clicking Cancel a second time.
      if (alive.current) toast.success('Your plan will not renew.');
      /*
        Refreshed whether or not this card is still mounted. The reader may
        well have navigated away by now, and the stale answer would otherwise
        keep a badge on screen for a plan that is already winding down.
      */
      await refreshBillingSummary();
    } catch (err) {
      if (alive.current) {
        toast.error(err?.response?.data?.message || 'That could not be cancelled just now.');
      }
    } finally {
      if (alive.current) setCancelling(false);
    }
  };

  // Both, not just the subscription: rendering "You are on the free plan"
  // with a See plans button and then taking it away when the plans turn out
  // to be empty is worse than a beat of nothing.
  if (loadingSummary || loadingPlans) return null;

  const subscribed = Boolean(summary?.subscribed);

  // Nothing to show, and nothing on sale to offer. "Couldn't ask" is not the
  // same as "nothing to sell", so it still renders.
  if (!subscribed && plansState === 'none') return null;

  const periodEnded = isPast(summary?.currentPeriodEnd);
  const renews = when(summary?.currentPeriodEnd);
  const grace = when(summary?.graceUntil);

  /*
    A failed renewal, as opposed to a cancellation that simply ran out.

    The sweep moves both `active` and `cancelling` subscriptions to `past_due`
    when their period lapses, so `status` alone cannot tell them apart — and
    an earlier version told readers who had deliberately cancelled that we
    could not take their payment and they should update their card. The paid
    period having already ended is what distinguishes the two.
  */
  const renewalFailed = summary?.status === 'past_due' && !summary?.cancelling && !periodEnded;

  return (
    <section className="flex flex-col gap-3 rounded-lg border border-line bg-surface p-4">
      <h2 className="flex items-center gap-2 text-tittle_Medium font-bold text-ink">
        <FiCreditCard className="text-brand" size={18} /> Subscription
      </h2>

      {subscribed ? (
        <>
          <p className="text-body_Medium text-ink">
            <strong className="font-semibold">{summary.planName}</strong>
            {formatMoney(summary.amountMinor, summary.currency) ? (
              <>
                {' — '}
                {formatMoney(summary.amountMinor, summary.currency)}{' '}
                {intervalWords(summary.interval)}
              </>
            ) : null}
          </p>

          {renewalFailed && (
            <p className="rounded-lg border border-warning/30 bg-warning/10 p-3 text-body_Small text-ink">
              We could not take your last payment.
              {grace ? ` You keep everything until ${grace}.` : ''} Write to us and we will help you
              sort it out.
            </p>
          )}

          {summary.cancelling || periodEnded ? (
            <p className="text-label_Medium text-ink-soft">
              {/*
                Never "Renews <a date in the past>". Once the paid period has
                lapsed the only honest line is when access actually stops.
              */}
              {grace
                ? `Your plan has ended. Access continues until ${grace}.`
                : renews
                  ? `Ended ${renews}. You will not be charged again.`
                  : 'Your plan will not renew.'}
            </p>
          ) : (
            renews && <p className="text-label_Medium text-ink-soft">Renews {renews}.</p>
          )}

          {/* A subscription already cancelled, or already lapsed, has nothing
              left to cancel. */}
          {!summary.cancelling && !periodEnded && (
            <button
              type="button"
              onClick={cancel}
              disabled={cancelling}
              className="self-start text-label_Large font-semibold text-danger disabled:opacity-60"
            >
              {cancelling ? 'Cancelling…' : 'Cancel subscription'}
            </button>
          )}
        </>
      ) : (
        <>
          <p className="text-body_Medium text-ink-soft">
            {summary?.standing === 'lapsed'
              ? 'Your plan has ended. Nothing you made was deleted — renewing brings it all back.'
              : 'You are on the free plan.'}
          </p>
          <button
            type="button"
            onClick={() => navigate('/plans')}
            className="h-11 self-start rounded-full px-5 text-label_Large font-semibold text-white"
            style={{ backgroundColor: 'var(--brand-500)' }}
          >
            {summary?.standing === 'lapsed' ? 'Renew' : 'See plans'}
          </button>
        </>
      )}
    </section>
  );
}
