import { useCallback, useEffect, useState } from 'react';
import { FiArrowLeft, FiCheck } from 'react-icons/fi';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { toast } from 'react-toastify';

import {
  billingApi,
  formatMoney,
  intervalWords,
  rememberCheckoutSubject,
} from '../../services/billing';
import { communitiesApi } from '../../services/communities';

/**
 * What a reader can buy — or what an owner can buy for a community.
 *
 * Every number here comes from the server. A plan's entitlements carry a limit
 * each, so "5 reading buddies" is rendered as five rather than as a tick — the
 * whole point of per-plan limits is that a plan can be more generous than free
 * without being unlimited, and a tick cannot say that.
 *
 * Plans that are not finished being set up at Flutterwave never reach this
 * page: the server filters them out, so anything shown here is genuinely
 * purchasable.
 *
 * Which audience is being sold to comes from the query string —
 * `?for=community&communityId=...` — rather than from state, because a 402
 * raised anywhere in the app has to be able to hand somebody a link straight to
 * the right plans, and a page that decided its own audience could not be linked
 * to. Nothing is trusted from that URL beyond which question to ask: whether
 * this person may actually buy for that community is the server's answer, never
 * the address bar's.
 */

/** What each feature key is called in front of a reader. */
const FEATURE_NAMES = {
  'buddies.extraActivePairs': 'reading buddies at once',
  'buddies.advancedFilters': 'Advanced buddy matching',
  'communities.create': 'communities you run at once',
  'communities.unlimitedGroups': 'reading groups per community',
  'communities.customCover': 'Custom community cover',
  'reader.offlineDownloads': 'books kept offline',
  'insights.advancedStatistics': 'Advanced reading statistics',
};

/** Features that are a yes/no rather than an amount. */
const SWITCHES = new Set([
  'buddies.advancedFilters',
  'communities.customCover',
  'insights.advancedStatistics',
]);

/**
 * One entitlement, as a line a person can read.
 *
 * `limit: null` is no ceiling, which reads as "Unlimited"; a number reads as
 * the number. A switch has no number at all and is named on its own.
 */
function entitlementLine({ feature, limit }) {
  const name = FEATURE_NAMES[feature] ?? feature;
  if (SWITCHES.has(feature)) return name;
  if (limit === null || limit === undefined) return `Unlimited ${name}`;
  return `${limit} ${name}`;
}

export default function Plans() {
  const navigate = useNavigate();
  const [params] = useSearchParams();

  const forCommunity = params.get('for') === 'community';
  const communityId = params.get('communityId') ?? '';

  const [plans, setPlans] = useState([]);
  const [current, setCurrent] = useState(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');

  /*
    Whether the person looking may actually pay, and who they would be paying
    for.

    `canManage` is the server's word and the only one worth having. A member
    who is not the owner may read a community's standing but is refused at
    checkout, so the honest page shows them the plans and says whose decision
    it is, rather than a button that comes back 403.
  */
  const [canBuy, setCanBuy] = useState(true);
  const [communityName, setCommunityName] = useState('');
  const [missing, setMissing] = useState(false);

  /*
    A checkout that was already open.

    Held in state rather than announced with a toast. The old version fired a
    toast and then assigned `window.location` in the same tick: the document
    began tearing down before the toast could paint, so the one reassurance
    that stops somebody paying twice was never actually seen by anybody.
  */
  const [resumed, setResumed] = useState(null);

  const load = useCallback(async () => {
    setLoading(true);

    // A community audience with no community is a broken link, not a page.
    if (forCommunity && !communityId) {
      setMissing(true);
      setLoading(false);
      return;
    }

    try {
      /*
        Together. The plan list alone cannot say which plan somebody is
        already on, and showing "Choose" on a plan already being paid for is
        how a second charge gets attempted.

        The reader's own standing is still allowed to fail quietly — the page
        is usable without it, and always has been. A community's is not:
        `canManage` decides whether there is a button at all, and guessing
        either way is wrong. So that one is allowed to throw, and the 404 it
        throws for a stranger is read below as "not found".
      */
      const [list, mine, info] = await Promise.all([
        billingApi.plans(forCommunity ? 'community' : 'reader'),
        forCommunity
          ? billingApi.me({ payerType: 'community', communityId })
          : billingApi.me().catch(() => null),
        forCommunity ? communitiesApi.get(communityId).catch(() => null) : null,
      ]);

      /*
        The answer has to be about the community in the URL. The server echoes
        the subject back for exactly this, and a standing shown under the
        wrong name here is a standing somebody is about to pay against.
      */
      if (
        forCommunity &&
        (mine?.subjectType !== 'community' || String(mine?.subjectId) !== String(communityId))
      ) {
        setError('Could not load the plans just now.');
        return;
      }

      setPlans(list);
      setCurrent(mine?.subscription ?? null);
      setCanBuy(forCommunity ? mine?.canManage === true : true);
      setCommunityName(typeof info?.name === 'string' ? info.name : '');
      setError('');
    } catch (err) {
      /*
        A 404 is the server declining to confirm the community exists to
        somebody outside it. That is an answer, not a failure, and it reads as
        one rather than as "something went wrong, try again".
      */
      if (forCommunity && err?.response?.status === 404) {
        setMissing(true);
        return;
      }
      setError(err?.response?.data?.message || 'Could not load the plans just now.');
    } finally {
      setLoading(false);
    }
  }, [communityId, forCommunity]);

  useEffect(() => {
    load();
  }, [load]);

  const choose = async (plan) => {
    setBusy(plan._id);
    try {
      const started = await billingApi.checkout({
        planId: plan._id,
        payerType: forCommunity ? 'community' : 'user',
        ...(forCommunity ? { communityId } : {}),
      });

      if (!started?.link) {
        setBusy('');
        toast.error('Checkout could not be opened. Nothing has been charged.');
        return;
      }

      /*
        `reused` means an attempt was already open and this is that same one.
        The reader is shown it and goes on deliberately, because somebody who
        clicked Pay twice is about to see a payment page again and would
        otherwise reasonably fear two charges.
      */
      if (started.reused) {
        setBusy('');
        setResumed({ link: started.link, planName: plan.name });
        return;
      }

      /*
        Where to come back to, parked before leaving. `/billing/confirm`
        answers with a status and nothing else, so the return screen has no way
        of knowing a community was the buyer unless it is told here. Cleared
        for a reader purchase, so an earlier community one cannot redirect it.
      */
      rememberCheckoutSubject(forCommunity ? { communityId, communityName } : null);

      // Leaves the app. Assigning `href` pushes, so Back from Flutterwave
      // returns here to the plans rather than skipping the page entirely.
      window.location.href = started.link;
    } catch (err) {
      setBusy('');
      toast.error(err?.response?.data?.message || 'Checkout could not be opened.');
    }
  };

  const subscribed = Boolean(current?.subscribed);
  const currentPlanId = current?.planId ?? null;
  const opening = Boolean(busy);
  // The same name in two places in a sentence, so neither reads as a label.
  const who = communityName || 'This community';
  const whom = communityName || 'this community';

  /*
    Not a member, or a link with no community in it.

    The server answers a stranger with 404 rather than 403 on purpose, so that
    whether a community exists is not something it confirms to somebody outside
    it. Saying anything more specific here would undo that.
  */
  if (missing) {
    return (
      <div className="mx-auto flex w-full max-w-4xl flex-col items-start gap-4 px-4 py-6">
        <h1 className="text-headline_Small font-extrabold text-ink">Not available</h1>
        <p className="text-body_Medium text-ink-soft">
          That community is not available. You have to be a member of a community to see its plans.
        </p>
        <button
          type="button"
          onClick={() => navigate('/communities')}
          className="h-11 rounded-full px-5 text-label_Large font-semibold text-white"
          style={{ backgroundColor: 'var(--brand-500)' }}
        >
          Back to communities
        </button>
      </div>
    );
  }

  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-6 px-4 py-6">
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={() => navigate(-1)}
          aria-label="Go back"
          className="text-ink-soft transition-colors hover:text-ink"
        >
          <FiArrowLeft size={20} />
        </button>
        <h1 className="min-w-0 break-words text-headline_Small font-extrabold text-ink">
          {forCommunity ? 'Community plans' : 'Plans'}
        </h1>
      </div>

      {/*
        Whose plan this is. A community owner arriving from a refusal in one of
        several communities they run has no other way to tell which one they
        are about to commit to a recurring charge.
      */}
      <p className="text-body_Medium text-ink-soft">
        {forCommunity
          ? `A plan for ${whom}. It raises what the whole community can do — its reading groups and its cover — for everyone in it, and it is paid for by the community rather than by any one member.`
          : 'Everything you need to build a reading habit is free. A plan raises the limits on the few things that have one.'}
      </p>

      {/*
        A member who is not the owner.

        The plans are still shown, because knowing what would lift the ceiling
        is the answer to "why can we not start another group?" — and because
        a member is the person most likely to go and ask the owner. What is not
        shown is a button, which the server would refuse.
      */}
      {forCommunity && !loading && !canBuy && (
        <p className="rounded-lg border border-line bg-surface-variant p-4 text-body_Medium text-ink-soft">
          Only the owner of {whom} can buy or change its plan. You can send them this page.
        </p>
      )}

      {error && (
        <p className="rounded-lg border border-danger/30 bg-danger/10 p-4 text-body_Medium text-danger">
          {error}
        </p>
      )}

      {/* The resumed checkout, shown where it cannot be missed. */}
      {resumed && (
        <div className="flex flex-col gap-3 rounded-lg border border-warning/30 bg-warning/10 p-4">
          <p className="text-body_Medium text-ink">
            You already have a payment open for{' '}
            <strong className="font-semibold">{resumed.planName}</strong>. Continuing takes you back
            to that same payment — you will not be charged twice.
          </p>
          <div className="flex flex-col-reverse gap-2 sm:flex-row">
            <button
              type="button"
              onClick={() => setResumed(null)}
              className="h-11 rounded-full border border-line px-5 text-label_Large text-ink-soft"
            >
              Not now
            </button>
            <button
              type="button"
              onClick={() => {
                window.location.href = resumed.link;
              }}
              className="h-11 rounded-full px-5 text-label_Large font-semibold text-white"
              style={{ backgroundColor: 'var(--brand-500)' }}
            >
              Continue to payment
            </button>
          </div>
        </div>
      )}

      {/*
        Already paying for something.

        Changing plan is not offered here, and that is deliberate rather than
        unfinished: the server has no plan-switch path, so buying a second plan
        would start a second recurring charge at Flutterwave while the first
        one carried on. Cancel first, then choose.
      */}
      {subscribed && (
        <p className="rounded-lg border border-success/30 bg-success/10 p-4 text-body_Medium text-ink">
          {forCommunity ? `${who} is on ` : 'You are on '}
          <strong className="font-semibold">{current.planName}</strong>. To move to a different
          plan, cancel this one first — otherwise both would keep charging.{' '}
          <button
            type="button"
            onClick={() =>
              navigate(forCommunity ? `/communities/${communityId}?tab=about` : '/profile/settings')
            }
            className="font-semibold text-brand underline"
          >
            {forCommunity ? 'Manage it on the community page' : 'Manage it in settings'}
          </button>
        </p>
      )}

      {loading ? (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {[0, 1, 2].map((key) => (
            <div key={key} className="h-72 animate-pulse rounded-xl bg-surface-variant" />
          ))}
        </div>
      ) : plans.length === 0 ? (
        <p className="rounded-xl border border-line bg-surface p-8 text-center text-body_Medium text-ink-soft">
          {forCommunity
            ? 'There are no community plans on sale at the moment. Everything a community can do in ReadHub is free right now.'
            : 'There are no plans on sale at the moment. Everything in ReadHub is free right now.'}
        </p>
      ) : (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {plans.map((plan) => {
            // By id, never by name: `name` carries no unique index, so the
            // same product at two intervals would match each other.
            const isCurrent = currentPlanId != null && currentPlanId === String(plan._id);
            const price = formatMoney(plan.amountMinor, plan.currency);

            return (
              <article
                key={plan._id}
                className="flex min-w-0 flex-col gap-4 rounded-xl border border-line bg-surface p-5"
              >
                <div className="flex flex-col gap-1">
                  <h2 className="text-tittle_Medium font-bold text-ink">{plan.name}</h2>
                  {plan.description && (
                    <p className="text-label_Medium text-ink-soft">{plan.description}</p>
                  )}
                </div>

                <p className="flex flex-wrap items-baseline gap-1.5">
                  <span className="text-headline_Small font-extrabold tabular-nums text-ink">
                    {/* An unreadable amount must not render as free. */}
                    {price ?? 'Price unavailable'}
                  </span>
                  {price && (
                    <span className="text-label_Medium text-ink-faint">
                      {intervalWords(plan.interval)}
                    </span>
                  )}
                </p>

                <ul className="flex flex-1 flex-col gap-2">
                  {(plan.entitlements ?? []).map((row) => (
                    <li key={row.feature} className="flex items-start gap-2">
                      <FiCheck
                        size={16}
                        className="mt-0.5 shrink-0 text-success"
                        aria-hidden="true"
                      />
                      <span className="min-w-0 text-body_Medium text-ink-soft">
                        {entitlementLine(row)}
                      </span>
                    </li>
                  ))}
                </ul>

                {/* No button at all for somebody the server would refuse;
                    the line above the grid says whose decision it is. */}
                {canBuy && (
                  <button
                    type="button"
                    // Every button, not just this one: two checkouts opened in
                    // quick succession leave two payable sessions at the
                    // provider, because the server only dedupes per plan.
                    disabled={isCurrent || subscribed || opening || !price}
                    onClick={() => choose(plan)}
                    className="h-11 w-full rounded-full text-label_Large font-semibold text-white disabled:opacity-60"
                    style={{ backgroundColor: 'var(--brand-500)' }}
                  >
                    {isCurrent
                      ? forCommunity
                        ? 'This community is on this plan'
                        : 'Your current plan'
                      : busy === plan._id
                        ? 'Opening checkout…'
                        : subscribed
                          ? 'Cancel current plan first'
                          : 'Choose'}
                  </button>
                )}
              </article>
            );
          })}
        </div>
      )}

      <p className="text-label_Medium text-ink-faint">
        Payments are handled by Flutterwave. Cancel any time — cancelling stops the next charge and
        you keep everything until the period you have paid for ends.
      </p>
    </div>
  );
}
