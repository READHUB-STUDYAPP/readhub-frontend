import { useCallback, useEffect, useRef, useState } from 'react';
import { FiArrowLeft, FiCheck } from 'react-icons/fi';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { toast } from 'react-toastify';

import {
  billingApi,
  formatMoney,
  intervalWords,
  looksLikeCommunityId,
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

/**
 * One entitlement, as a line a person can read.
 *
 * A function per key rather than a noun plus a number, because the two forms
 * are not the same sentence: "Unlimited reading buddies" and "5 reading
 * buddies at once" do not share a shape, and forcing them to produced
 * "Unlimited reading buddies at once", which reads like a limit on
 * simultaneity rather than the absence of one.
 *
 * `limit: null` is no ceiling. It is the one case worth spelling out --
 * printed as a number it would say "null reading buddies".
 *
 * The same wording as the phone, deliberately. Somebody comparing the two
 * screens is comparing prices, and a feature described differently in each
 * place looks like a different feature.
 */
const FEATURE_LINES = {
  'buddies.extraActivePairs': (limit) =>
    limit === null ? 'Unlimited reading buddies' : `${limit} reading buddies at once`,

  'buddies.advancedFilters': () => 'Advanced buddy matching',

  'reader.offlineDownloads': (limit) =>
    limit === null ? 'Unlimited books offline' : `${limit} books offline`,

  'communities.create': (limit) =>
    limit === null
      ? 'Unlimited communities'
      : limit === 1
        ? 'Run 1 community'
        : `Run ${limit} communities at once`,

  'communities.unlimitedGroups': (limit) =>
    limit === null
      ? 'Unlimited reading groups in this community'
      : `${limit} reading groups in this community`,

  'communities.customCover': () => 'A custom cover for the community',

  'insights.advancedStatistics': () => 'Advanced reading stats',
};

function entitlementLine({ feature, limit }) {
  const line = FEATURE_LINES[feature];
  if (!line) return feature;
  return line(limit === undefined ? null : limit);
}

/**
 * What a longer period saves, in the server's own figures.
 *
 * Months first, because "2 months free" is what the saving means to somebody
 * deciding, and the amount is what it means to their bank. Rounded DOWN: at a
 * 20% yearly discount the true figure is 2.4 months, and a page that rounded
 * up would be promising a third month nobody is giving away.
 *
 * Nothing is multiplied here. `savingMinor` and `monthlyMinor` both arrive
 * worked out, because the only safe place to subtract two prices is the side
 * that charges them -- a figure derived in a browser drifts from the amount
 * actually charged the moment either price changes.
 */
function savingLine(plan) {
  const saving = plan.savingMinor;
  if (!saving || saving <= 0) return null;

  const monthly = plan.monthlyMinor;
  if (monthly > 0) {
    const monthsFree = Math.floor(saving / monthly);
    if (monthsFree >= 1) {
      return monthsFree === 1 ? '1 month free' : `${monthsFree} months free`;
    }
  }

  const amount = formatMoney(saving, plan.currency);
  return amount ? `Save ${amount}` : null;
}

/**
 * What the button says.
 *
 * "Go Pro" rather than "Choose", which says nothing about what is being
 * chosen. The tier is the plan's own name with the audience word taken off
 * the front -- the catalogue calls them "Reader Basic" and "Reader Pro"
 * because an administrator has to tell reader plans from community ones, and
 * a reader looking at their own plans does not.
 */
function buyLabel(plan, bestValue) {
  const tier = String(plan.name ?? '')
    .replace(/^(reader|community)\b\s*/i, '')
    .trim();

  const label = tier ? `Go ${tier}` : 'Choose';
  return bestValue ? `${label} — Best Value` : label;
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

    Three values, not two: `null` is "we have not been told". A load that
    fails has no business leaving a yes behind, and the no has to be the
    server's own rather than the absence of one — otherwise a failed ask hides
    the explanation from the member it was written for.
  */
  const [canManage, setCanManage] = useState(null);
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

  /*
    Which load owns the page.

    Nothing links one `/plans` to another today, so a second load landing over
    the first is not reachable yet. The cost of it arriving is a page naming
    one community while `choose` checks out against the other, which is not a
    thing to find out about from a chargeback — and both the community card
    and the return screen already carry the same counter.
  */
  const generation = useRef(0);

  const load = useCallback(async () => {
    generation.current += 1;
    const mine = generation.current;
    const isMine = () => generation.current === mine;

    /*
      Every answer on this page is about the subject in the URL, so the last
      subject's answers go before the next ones are asked for rather than
      sitting under a new name while they arrive.
    */
    setLoading(true);
    setError('');
    setMissing(false);
    setPlans([]);
    setCurrent(null);
    setCanManage(null);
    setCommunityName('');
    setResumed(null);

    /*
      A community audience with no usable community is a broken link, not a
      page. The server answers an id it cannot parse with a 400 and a
      developer's sentence, so this is both the better answer and one fewer
      request.
    */
    if (forCommunity && !looksLikeCommunityId(communityId)) {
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

      if (!isMine()) return;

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
      setCanManage(forCommunity ? mine?.canManage === true : true);
      setCommunityName(typeof info?.name === 'string' ? info.name : '');
      setError('');
    } catch (err) {
      if (!isMine()) return;
      /*
        Two answers about this link rather than two failures. A 404 is the
        server declining to confirm the community exists to somebody outside
        it; a 400 is an id that is not an id. Neither gets better by being
        asked again, and neither reads as "something went wrong".
      */
      const status = err?.response?.status;
      if (forCommunity && (status === 400 || status === 404)) {
        setMissing(true);
        return;
      }
      setError(err?.response?.data?.message || 'Could not load the plans just now.');
    } finally {
      if (isMine()) setLoading(false);
    }
  }, [communityId, forCommunity]);

  useEffect(() => {
    load();
  }, [load]);

  /*
    The only door out to a payment page.

    `/billing/confirm` answers with a status and nothing else, so the return
    screen learns who was buying from what is parked here and from nothing
    else. Getting that wrong is not cosmetic: a reader purchase that left an
    old community parked comes back announcing that the community's locked
    groups are open and offering a way back to it, and the owner who finds
    they are still refused has every reason to pay a second time. So the
    subject is written here, on the way out, rather than at each call site —
    one door, and nothing can leave through it unlabelled.
  */
  /*
    The one plan that saves the most, and only if something does.

    Marked rather than decided per card: "Best Value" on two plans at once is
    not a recommendation, it is noise. An empty catalogue, or one where
    nothing is paired to a monthly price, leaves it unset and no card claims
    anything.
  */
  const bestValueId = plans.reduce(
    (best, plan) =>
      (plan.savingMinor ?? 0) > (best.saving ?? 0)
        ? { id: String(plan._id), saving: plan.savingMinor }
        : best,
    { id: null, saving: 0 },
  ).id;

  const leaveForPayment = (link, subject) => {
    rememberCheckoutSubject(subject);
    // Assigning `href` pushes, so Back from Flutterwave returns here to the
    // plans rather than skipping the page entirely.
    window.location.href = link;
  };

  const choose = async (plan) => {
    setBusy(plan._id);
    const subject = forCommunity ? { communityId, communityName } : null;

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

        The open attempt is not necessarily for the plan just clicked. One
        checkout is allowed per subject whatever plan started it, and the
        server names that plan with `forPlanId` — so the banner names it too,
        rather than promising a payment page for something else.
      */
      if (started.reused) {
        setBusy('');
        const openId = started.forPlanId ? String(started.forPlanId) : null;
        const openPlan = openId ? plans.find((row) => String(row._id) === openId) : plan;
        setResumed({
          link: started.link,
          planName: openPlan?.name ?? '',
          otherPlan: Boolean(openId) && openId !== String(plan._id),
          subject,
        });
        return;
      }

      leaveForPayment(started.link, subject);
    } catch (err) {
      setBusy('');
      toast.error(err?.response?.data?.message || 'Checkout could not be opened.');
    }
  };

  const subscribed = Boolean(current?.subscribed);
  const currentPlanId = current?.planId ?? null;
  const opening = Boolean(busy);
  // A reader always buys for themselves; a community needs the server's yes.
  const canBuy = !forCommunity || canManage === true;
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
          : 'Reading on ReadHub is free, forever. A plan just removes the limits.'}
      </p>

      {/*
        A member who is not the owner.

        The plans are still shown, because knowing what would lift the ceiling
        is the answer to "why can we not start another group?" — and because
        a member is the person most likely to go and ask the owner. What is not
        shown is a button, which the server would refuse.
      */}
      {forCommunity && !loading && canManage === false && (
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
            You already have a payment open
            {resumed.planName ? (
              <>
                {' for '}
                <strong className="font-semibold">{resumed.planName}</strong>
              </>
            ) : null}
            . Continuing takes you back to that same payment — you will not be charged twice.
          </p>
          {/*
            Said out loud, because the button below is about to open a payment
            page for a plan other than the one that was clicked.
          */}
          {resumed.otherPlan && (
            <p className="text-label_Medium text-ink-soft">
              Only one payment can be open at a time, so this is the one started earlier rather than
              the plan just chosen. Finish it, or leave it to lapse, and the other plan can be
              bought after that.
            </p>
          )}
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
              onClick={() => leaveForPayment(resumed.link, resumed.subject)}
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

      {/*
        An error and an emptiness are never both on the screen.

        "There are no community plans on sale" is a statement about the
        product, and a request that failed is not evidence for it. Said under
        "Could not load the plans just now", to somebody who arrived here to
        pay, it is simply false — so a failed load shows the apology and
        stops, and the empty state is only ever reached by an answer.
      */}
      {loading ? (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {[0, 1, 2].map((key) => (
            <div key={key} className="h-72 animate-pulse rounded-xl bg-surface-variant" />
          ))}
        </div>
      ) : error ? null : plans.length === 0 ? (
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
            const saving = savingLine(plan);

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

                <div className="flex flex-col gap-1">
                  <p className="flex flex-wrap items-baseline gap-1.5">
                    <span className="text-headline_Small font-extrabold tabular-nums text-ink">
                      {/* An unreadable amount must not render as free. */}
                      {price ?? 'Price unavailable'}
                    </span>
                    {price && (
                      <span className="text-label_Medium text-ink-faint">
                        / {intervalWords(plan.interval)}
                      </span>
                    )}
                  </p>

                  {/* Only where the server sent a saving, which it does only
                      for a plan paired to the monthly one it undercuts. */}
                  {saving && (
                    <p className="text-label_Medium font-semibold text-success">{saving}</p>
                  )}
                </div>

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

                {/*
                  No button for somebody the server would refuse — and the
                  reason in its place rather than only at the top of the page,
                  which on a phone is several cards' worth of scrolling away
                  from the card that raises the question.
                */}
                {canBuy ? (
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
                          : buyLabel(plan, plan._id === bestValueId)}
                  </button>
                ) : (
                  <p className="text-label_Medium text-ink-faint">
                    Only the owner can buy this plan.
                  </p>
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
