import { useCallback, useEffect, useRef, useState } from 'react';
import { FiCreditCard } from 'react-icons/fi';
import { useNavigate } from 'react-router-dom';
import { toast } from 'react-toastify';

import { billingApi, formatMoney, intervalWords, plansPath } from '../services/billing';

/**
 * A community's own standing, and the offer that goes with it.
 *
 * The sibling of `UpgradeNudge` rather than a variant of it. That component
 * weighs the reader: their subscription, reader plans, and a checkout they pay
 * for themselves. Three of the gated features are weighed against a community
 * instead, and every part of the question changes with the subject — a
 * different standing, a different plan audience, and a buyer who is not
 * whoever is looking at the screen, because only an owner may commit a
 * community to a payment. Folding that into `useCanOfferUpgrade` would make
 * one yes stand for two unrelated questions, which is the exact confusion that
 * hook's own comment warns about.
 *
 * Shown to every member, not only the owner. Being refused a reading group is
 * something any member runs into, and "this community is at its limit" is the
 * answer they need; what ownership decides is whether there is a button
 * underneath. A member never gets one, because the server would refuse it.
 */

/** A date as a person would say it, or null if there isn't one. */
function when(iso) {
  if (!iso) return null;
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return null;
  return date.toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' });
}

/**
 * Whether a date has already passed, for presentation only.
 *
 * This device's clock is not evidence about money, and nothing here decides a
 * charge, a cancellation or an entitlement from it. The server says what a
 * subscription is — `standing`, `status`, and a `graceUntil` it only ever sets
 * once a paid period has lapsed — and every branch below that matters reads
 * those. All this is allowed to do is withhold a sentence that would read as
 * "Renews" beside a date that has been and gone, which a skewed clock can get
 * wrong without costing anybody anything.
 */
function isPast(iso) {
  if (!iso) return false;
  const date = new Date(iso);
  return !Number.isNaN(date.getTime()) && date.getTime() < Date.now();
}

/**
 * What a lapse actually did, said plainly.
 *
 * A community whose plan ran out keeps everything it made: the server locks
 * the reading groups past the free allowance and lifts the lock the moment a
 * plan is live again. Nothing is deleted, nothing is swept, and a sentence
 * that let an owner believe otherwise would be the cruellest copy in the
 * product.
 */
const LAPSED =
  'This community’s plan has ended, so any reading groups past the free limit are locked. Nothing was deleted — renewing brings them straight back.';

const FREE = 'A community plan raises how many reading groups this community can run.';

/**
 * The community's billing answer, asked for per community and kept nowhere.
 *
 * Deliberately not routed through `billingSummary`, which holds one answer for
 * the whole session. A reader belongs to any number of communities, so one
 * slot serving all of them is a race rather than a cache. The fan-out that
 * module exists to stop does not arise here either: one community page shows
 * this once.
 */
function useCommunityBilling(communityId) {
  const [state, setState] = useState({ phase: 'loading' });

  /** Bumped to ask again, which is the whole of what Try again does. */
  const [attempt, setAttempt] = useState(0);

  /*
    Which ask owns the answer.

    `axiosConfig` sets no `timeout`, so a hung request can land minutes late —
    after the reader has walked to a different community. A generation counter
    settles ownership, and the cleanup disowns the run so an answer about the
    community they left cannot paint over the one they are looking at.
  */
  const generation = useRef(0);

  /*
    The previous community's answer is cleared during render, not in the
    effect.

    Walking from one community to the next keeps this mounted, so without it
    the new community's name sits above the old one's plan for a frame — and
    this is a frame about money. React's own pattern for resetting state when
    something it depends on changes; doing it in the effect would be one
    render too late, and doing it synchronously inside one is a cascading
    render.
  */
  const [lastId, setLastId] = useState(communityId);
  if (communityId !== lastId) {
    setLastId(communityId);
    setState({ phase: 'loading' });
  }

  useEffect(() => {
    generation.current += 1;
    const mine = generation.current;

    Promise.all([
      billingApi.me({ payerType: 'community', communityId }),
      billingApi.plans('community'),
    ])
      .then(([answer, list]) => {
        if (generation.current !== mine) return;

        /*
          The server echoes the subject back, so this is checkable rather than
          assumed. An answer about anything but this community is treated as
          no answer: a standing shown under the wrong community's name is
          worse than an apology.
        */
        const aboutThisCommunity =
          answer?.subjectType === 'community' && String(answer?.subjectId) === String(communityId);

        if (!aboutThisCommunity) {
          setState({ phase: 'error' });
          return;
        }

        setState({
          phase: 'ready',
          summary: answer.subscription ?? null,
          // Only the owner. The server refuses everyone else, so a button for
          // anyone else is a 403 dressed up as an offer.
          canManage: answer.canManage === true,
          onSale: list.length > 0,
        });
      })
      .catch((error) => {
        if (generation.current !== mine) return;
        /*
          A 404 is the server declining to confirm the community exists to
          somebody outside it, not a failure. Nothing is said in that case —
          a stranger is not owed an explanation, and the page around this has
          its own answer for a community they cannot see.

          A 400 is an id that is not an id, and it belongs with the 404 rather
          than with the failures: the error state offers Try again, and an id
          cannot become a different id by being sent a second time.
        */
        const status = error?.response?.status;
        setState({ phase: status === 400 || status === 404 ? 'absent' : 'error' });
      });

    return () => {
      generation.current += 1;
    };
  }, [communityId, attempt]);

  const reload = useCallback(() => {
    setState({ phase: 'loading' });
    setAttempt((n) => n + 1);
  }, []);

  return [state, reload];
}

export default function CommunityPlanCard({
  communityId,
  communityName,
  variant = 'card',
  className = '',
}) {
  const navigate = useNavigate();
  const [state, reload] = useCommunityBilling(communityId);
  const [cancelling, setCancelling] = useState(false);

  // The page outlives this card; the cancel call may not.
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  const seePlans = () => navigate(plansPath({ subjectType: 'community', subjectId: communityId }));

  const cancel = async () => {
    const sure = window.confirm(
      'Stop this community’s plan renewing? It keeps everything until the period already paid for ends.',
    );
    if (!sure) return;

    setCancelling(true);
    try {
      await billingApi.cancel({ payerType: 'community', communityId });
      if (alive.current) toast.success('This community’s plan will not renew.');
      reload();
    } catch (error) {
      if (alive.current) {
        toast.error(error?.response?.data?.message || 'That could not be cancelled just now.');
      }
    } finally {
      if (alive.current) setCancelling(false);
    }
  };

  const ready = state.phase === 'ready';
  const summary = ready ? state.summary : null;
  const subscribed = Boolean(summary?.subscribed);
  const lapsed = summary?.standing === 'lapsed';
  const offerable = ready && !subscribed && state.onSale;

  /*
    The quiet variant is a line on the Groups tab, where the ceiling actually
    bites. It says nothing at all when there is nothing to say: a community
    already on a plan is not being sold one, and neither is anybody when there
    are no community plans on sale. Somebody who came to the Groups tab came
    to find a book to read with people, and a banner over that is an advert
    interrupting the thing they asked for.
  */
  if (variant === 'quiet') {
    if (!offerable) return null;

    return (
      <div className={`flex flex-col items-start ${className}`}>
        <p className="text-label_Medium text-ink-soft">{lapsed ? LAPSED : FREE}</p>
        {state.canManage ? (
          <button
            type="button"
            onClick={seePlans}
            className="inline-flex h-11 items-center text-label_Medium font-semibold text-brand underline"
          >
            {lapsed ? 'Renew this community’s plan' : 'See community plans'}
          </button>
        ) : (
          /* No button for somebody the server would refuse. */
          <p className="pt-1 text-label_Medium text-ink-faint">
            {lapsed
              ? 'Only the owner can renew it.'
              : 'Only the owner can buy a plan for this community.'}
          </p>
        )}
      </div>
    );
  }

  if (state.phase === 'absent') return null;

  const heading = (
    <h2 className="flex items-center gap-2 text-label_Medium font-semibold uppercase tracking-wide text-ink-faint">
      <FiCreditCard className="text-brand" size={16} aria-hidden="true" /> Plan
    </h2>
  );

  if (state.phase === 'loading') {
    return (
      <section
        className={`flex flex-col gap-3 rounded-xl border border-line bg-surface p-4 ${className}`}
      >
        {heading}
        <div className="h-5 w-40 animate-pulse rounded bg-surface-variant" />
        <div className="h-4 w-28 animate-pulse rounded bg-surface-variant" />
      </section>
    );
  }

  /*
    Could not ask. This must never read as "this community is on the free
    plan": an owner told that about a community they are paying for would
    reasonably go and pay again.
  */
  if (state.phase === 'error') {
    return (
      <section
        className={`flex flex-col gap-3 rounded-xl border border-line bg-surface p-4 ${className}`}
      >
        {heading}
        <p className="text-body_Medium text-ink-soft">
          We could not load this community’s plan just now. Nothing has changed.
        </p>
        <button
          type="button"
          onClick={reload}
          className="h-11 self-start rounded-full border border-line px-5 text-label_Large font-semibold text-ink"
        >
          Try again
        </button>
      </section>
    );
  }

  const renews = when(summary?.currentPeriodEnd);
  const grace = when(summary?.graceUntil);

  /*
    A plan that has lapsed into grace, without asking this browser the time.

    `graceUntil` is set in one place on the server and only when a paid period
    has run out, and it is cleared again the moment a renewal lands. Its mere
    presence therefore says "the paid period is over and access is running on
    grace" more reliably than any comparison made here could.
  */
  const inGrace = Boolean(summary?.graceUntil);

  /*
    A renewal that did not land, as far as anything here can tell.

    The sweep moves both an `active` subscription whose charge failed and a
    `cancelling` one that simply reached its end into `past_due`, and the
    summary carries nothing that separates them afterwards. So the warning
    states the half that is certain — the plan did not renew, access runs to
    the grace date, nothing was deleted — and offers the failed payment as the
    reading that applies if they did not cancel it. Saying it flatly would
    tell somebody who cancelled on purpose that their card was declined.
  */
  const didNotRenew = subscribed && summary?.status === 'past_due';

  return (
    <section
      className={`flex flex-col gap-3 rounded-xl border border-line bg-surface p-4 ${className}`}
    >
      {heading}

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

          {didNotRenew ? (
            <p className="rounded-lg border border-warning/30 bg-warning/10 p-3 text-body_Small text-ink">
              This community’s plan did not renew.{' '}
              {grace
                ? `Everything it includes stays available until ${grace}, and nothing will be deleted.`
                : 'Nothing it has made will be deleted.'}{' '}
              If you did not cancel it, the payment did not go through — write to us and we will
              help you sort it out.
            </p>
          ) : summary.cancelling || inGrace ? (
            <p className="text-label_Medium text-ink-soft">
              {/*
                Never "Renews <a date in the past>". Once the paid period has
                lapsed, the only honest line is when access actually stops.
              */}
              {inGrace && grace
                ? `This plan has ended. Access continues until ${grace}.`
                : renews
                  ? `Ends ${renews}. It will not be charged again.`
                  : 'This plan will not renew.'}
            </p>
          ) : (
            renews &&
            !isPast(summary?.currentPeriodEnd) && (
              <p className="text-label_Medium text-ink-soft">Renews {renews}.</p>
            )
          )}

          {/*
            Cancel survives a failed renewal.

            It used to go the moment the paid period lapsed, which is exactly
            when a card is being retried — leaving an owner watching a charge
            they could not stop and had no way to reach. `cancelFor` takes a
            past-due subscription for that reason. What has nothing left to
            cancel is one already cancelled, and that is the server's word for
            it, not a date.
          */}
          {state.canManage && !summary.cancelling && (
            <button
              type="button"
              onClick={cancel}
              disabled={cancelling}
              className="h-11 self-start text-label_Large font-semibold text-danger disabled:opacity-60"
            >
              {cancelling ? 'Cancelling…' : 'Cancel this plan'}
            </button>
          )}

          {!state.canManage && (
            <p className="text-label_Medium text-ink-faint">
              Only the owner can change this community’s plan.
            </p>
          )}
        </>
      ) : (
        <>
          <p className="text-body_Medium text-ink-soft">
            {lapsed ? LAPSED : `${communityName || 'This community'} is on the free plan.`}
          </p>

          {/*
            Nothing on sale, so nothing to offer. The standing above is still
            worth saying — it is the answer to "why can we not start another
            group?" — but a button to a page with no community plans on it is
            a dead end.
          */}
          {state.onSale &&
            (state.canManage ? (
              <button
                type="button"
                onClick={seePlans}
                className="h-11 self-start rounded-full px-5 text-label_Large font-semibold text-white"
                style={{ backgroundColor: 'var(--brand-500)' }}
              >
                {lapsed ? 'Renew' : 'See community plans'}
              </button>
            ) : (
              <p className="text-label_Medium text-ink-faint">
                {lapsed
                  ? 'Only the owner can renew it.'
                  : 'Only the owner can buy a plan for this community.'}
              </p>
            ))}
        </>
      )}
    </section>
  );
}
