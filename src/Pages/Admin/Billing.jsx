import { useCallback, useEffect, useState } from 'react';
import { FiAlertTriangle, FiPause, FiPlay, FiPlus, FiRefreshCw } from 'react-icons/fi';

import AdminShell from '../../Components/AdminShell';
import { AdminTable } from '../../Components/AdminTable';
import { adminApi, CURRENCIES, formatMoney, toMinorUnits } from '../../services/admin';
import { useDialog } from '../../Util/useDialog';

/**
 * What ReadHub sells, and what has to be paid for.
 *
 * Everything on this screen was deliberately kept out of the codebase. A price
 * in a config file is a price nobody can change without a deploy, and a feature
 * gated in an `if` is one nobody can ungate when it turns out to be the wrong
 * call. Both live in the database and are set here.
 *
 * The screen is in three parts because they are three different decisions:
 *
 *   What is happening   money as it stands, and the two numbers that mean a
 *                       person is out of pocket right now.
 *   Plans               what is on sale, at what price, including what.
 *   Gating              which features actually require a plan. Everything is
 *                       free until somebody here says otherwise.
 *
 * Gating is the destructive one. Turning a switch on takes something away from
 * everyone who had it, so the screen shows which plans sell the feature before
 * the switch is touched, and the server refuses to gate anything no plan
 * includes -- taking a feature away with no way to buy it back.
 */

const INTERVALS = [
  { value: 'monthly', label: 'Monthly' },
  { value: 'quarterly', label: 'Quarterly' },
  { value: 'yearly', label: 'Yearly' },
];

const PLAN_COLUMNS = ['Plan', 'For', 'Price', 'Includes', 'Subscribers', 'Status', ''];

export default function Billing() {
  const [overview, setOverview] = useState(null);
  const [plans, setPlans] = useState([]);
  const [features, setFeatures] = useState([]);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const [composing, setComposing] = useState(false);
  const [editing, setEditing] = useState(null);
  const [busy, setBusy] = useState('');
  const [payments, setPayments] = useState(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [nextOverview, nextPlans, nextFeatures, nextSwitch] = await Promise.all([
        adminApi.billing.overview(),
        adminApi.billing.plans(),
        adminApi.billing.features(),
        adminApi.paymentsSwitch.get(),
      ]);
      setOverview(nextOverview);
      setPlans(nextPlans);
      setFeatures(nextFeatures);
      setPayments(nextSwitch);
      setError('');
    } catch (err) {
      setError(err?.response?.data?.message || 'Could not load billing.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const say = (message) => {
    setNotice(message);
    // Long enough to read, short enough that it is gone before it becomes part
    // of the furniture.
    setTimeout(() => setNotice(''), 6000);
  };

  const togglePayments = async () => {
    const turningOff = payments?.on !== false;

    if (turningOff) {
      const reason = window.prompt(
        [
          'Pause payments for everyone?',
          '',
          'New checkouts stop immediately. Renewals already running at Flutterwave',
          'continue, anything paid moments ago still settles, and people can still',
          'cancel.',
          '',
          'Why are you pausing? (shown to anyone who tries to pay)',
        ].join(String.fromCharCode(10)),
        'Payments are paused while we check something.',
      );
      // Cancel means cancel. An empty box is a reason of its own, though.
      if (reason === null) return;

      setBusy('switch');
      try {
        setPayments(await adminApi.paymentsSwitch.set(false, reason));
        say('Payments are paused. New checkouts are refused.');
      } catch (err) {
        setError(err?.response?.data?.message || 'Could not pause payments.');
      } finally {
        setBusy('');
      }
      return;
    }

    setBusy('switch');
    try {
      setPayments(await adminApi.paymentsSwitch.set(true));
      say('Payments are running again.');
    } catch (err) {
      setError(err?.response?.data?.message || 'Could not resume payments.');
    } finally {
      setBusy('');
    }
  };

  const runReconcile = async () => {
    setBusy('reconcile');
    try {
      const report = await adminApi.billing.reconcile();
      say(
        `Checked ${report.checked ?? 0}. Granted ${report.granted ?? 0}, still pending ${
          report.stillPending ?? 0
        }.`,
      );
      await load();
    } catch (err) {
      setError(err?.response?.data?.message || 'The sweep could not be run.');
    } finally {
      setBusy('');
    }
  };

  const retrySetup = async (plan) => {
    setBusy(plan._id);
    try {
      await adminApi.billing.retryPlanSetup(plan._id);
      say(`${plan.name} is now on sale.`);
      await load();
    } catch (err) {
      setError(err?.response?.data?.message || 'Flutterwave would not accept the plan.');
    } finally {
      setBusy('');
    }
  };

  const [repricing, setRepricing] = useState(null);

  /**
   * Starts selling an existing monthly tier by the year as well.
   *
   * The price is never typed here. The server derives it from the monthly
   * amount and the discount in force and freezes the discount onto the plan,
   * so one place owns the arithmetic and the saving a plans page advertises
   * is the saving the card is charged.
   *
   * Confirmed first because it creates a real product at Flutterwave and puts
   * it on sale immediately -- there is no draft state to back out of, only
   * archiving afterwards.
   */
  const offerYearly = async (plan) => {
    if (
      !window.confirm(
        `${plan.name} will also be sold as a year, at the discount currently set.

It goes on sale straight away. Put it up?`,
      )
    ) {
      return;
    }

    setBusy(plan._id);
    try {
      const result = await adminApi.billing.offerYearly(plan._id);
      const saving = result?.savingMinor
        ? ` Buyers save ${formatMoney(result.savingMinor, result?.plan?.currency)} against paying monthly.`
        : '';
      say(`${plan.name} is now sold by the year too.${saving}`);
      await load();
    } catch (err) {
      setError(err?.response?.data?.message || 'That plan could not be offered as a year.');
    } finally {
      setBusy('');
    }
  };

  const archive = async (plan) => {
    const warning = plan.subscribers
      ? `${plan.subscribers} ${
          plan.subscribers === 1 ? 'person is' : 'people are'
        } on ${plan.name}. They keep it and keep renewing; it just stops being offered to anyone new.`
      : `${plan.name} will stop being offered.`;

    if (!window.confirm(`${warning}\n\nTake it off sale?`)) return;

    setBusy(plan._id);
    try {
      await adminApi.billing.archivePlan(plan._id);
      say(`${plan.name} is off sale.`);
      await load();
    } catch (err) {
      setError(err?.response?.data?.message || 'The plan could not be archived.');
    } finally {
      setBusy('');
    }
  };

  return (
    <AdminShell
      title="Billing"
      actions={
        <div className="flex items-center gap-2">
          {payments?.on !== false && (
            <button
              type="button"
              onClick={togglePayments}
              disabled={busy === 'switch'}
              className="flex h-10 shrink-0 items-center gap-2 rounded-full border border-danger/40 px-4 text-label_Large font-semibold text-danger transition-colors hover:bg-danger/10 disabled:opacity-50"
            >
              <FiPause size={15} aria-hidden="true" />
              <span className="hidden sm:inline">Pause payments</span>
            </button>
          )}

          <button
            type="button"
            onClick={runReconcile}
            disabled={busy === 'reconcile'}
            className="flex h-10 shrink-0 items-center gap-2 rounded-full border border-line px-4 text-label_Large text-ink-soft transition-colors hover:text-ink disabled:opacity-50"
          >
            <FiRefreshCw
              size={16}
              aria-hidden="true"
              className={busy === 'reconcile' ? 'animate-spin' : undefined}
            />
            <span className="hidden sm:inline">Check payments now</span>
          </button>
        </div>
      }
    >
      <div className="flex flex-col gap-6">
        <p className="text-body_Medium text-ink-soft">
          Set what ReadHub charges for, and what a plan is needed for.
        </p>

        {/*
          Loudest thing on the screen while it is off.

          Somebody who paused payments at 2am should not be able to forget,
          and somebody arriving later should not have to go looking for why
          nothing is selling.
        */}
        {payments?.on === false && (
          <div className="flex flex-col gap-3 rounded-xl border border-danger/40 bg-danger/10 p-4 sm:flex-row sm:items-center">
            <FiPause size={20} className="shrink-0 text-danger" aria-hidden="true" />
            <div className="min-w-0 flex-1">
              <p className="text-body_Medium font-bold text-danger">Payments are paused</p>
              <p className="text-body_Small text-ink-soft">
                New checkouts are being refused.
                {payments.message ? ` Buyers are told: “${payments.message}”` : ''} Existing
                subscriptions keep renewing and anyone can still cancel.
              </p>
            </div>
            <button
              type="button"
              onClick={togglePayments}
              disabled={busy === 'switch'}
              className="flex h-10 shrink-0 items-center gap-2 rounded-full bg-success px-4 text-label_Large font-semibold text-white disabled:opacity-60"
            >
              <FiPlay size={15} aria-hidden="true" /> Resume payments
            </button>
          </div>
        )}

        {error && (
          <p className="rounded-lg border border-danger/30 bg-danger/10 p-4 text-body_Medium text-danger">
            {error}
          </p>
        )}

        {notice && (
          <p
            role="status"
            className="rounded-lg border border-success/30 bg-success/10 p-4 text-body_Medium text-success"
          >
            {notice}
          </p>
        )}

        <Oversight overview={overview} loading={loading} />

        <Plans
          plans={plans}
          loading={loading}
          busy={busy}
          onCompose={() => setComposing(true)}
          onEdit={setEditing}
          onRetry={retrySetup}
          onArchive={archive}
          onReprice={setRepricing}
          onOfferYearly={offerYearly}
        />

        <YearlyDiscount plans={plans} onSay={say} onError={setError} />

        <Gating features={features} plans={plans} loading={loading} onChanged={load} onSay={say} />
      </div>

      {repricing && (
        <Reprice
          plan={repricing}
          onClose={() => setRepricing(null)}
          onDone={async (message) => {
            setRepricing(null);
            say(message);
            await load();
          }}
        />
      )}

      {composing && (
        <PlanForm
          onClose={() => setComposing(false)}
          onSaved={async (message) => {
            setComposing(false);
            say(message);
            await load();
          }}
        />
      )}

      {editing && (
        <PlanForm
          plan={editing}
          plans={plans}
          onClose={() => setEditing(null)}
          onSaved={async (message) => {
            setEditing(null);
            say(message);
            await load();
          }}
        />
      )}
    </AdminShell>
  );
}

/* --------------------------------------------------------------- oversight */

function Oversight({ overview, loading }) {
  const subscriptions = overview?.subscriptions ?? {};

  return (
    <section className="flex flex-col gap-4">
      {/*
        The two alarms, above the counts.

        Both mean somebody's money is in an unhappy place, and neither is
        something a number in a row of five tiles would be noticed in.
      */}
      {!loading && overview?.ungrantedPayments > 0 && (
        <Alarm>
          <strong className="font-semibold">
            {overview.ungrantedPayments} payment
            {overview.ungrantedPayments === 1 ? ' has' : 's have'} been taken without access being
            granted.
          </strong>{' '}
          The sweep retries these every five minutes. If the number is not falling, these people
          have paid and have nothing.
        </Alarm>
      )}

      {!loading && overview?.uncancellableSubscriptions > 0 && (
        <Alarm>
          <strong className="font-semibold">
            {overview.uncancellableSubscriptions} subscription
            {overview.uncancellableSubscriptions === 1 ? '' : 's'} cannot be cancelled from here.
          </strong>{' '}
          Flutterwave has not told us their subscription id yet, so neither the subscriber nor you
          can stop the renewal. It is retried automatically; if it persists, stop them in the
          Flutterwave dashboard.
        </Alarm>
      )}

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Stat label="Active" value={subscriptions.active} loading={loading} />
        <Stat label="Renewal failing" value={subscriptions.pastDue} loading={loading} />
        <Stat label="Cancelling" value={subscriptions.cancelling} loading={loading} />
        <Stat label="Checkouts open" value={overview?.pendingIntents} loading={loading} />
      </div>

      {!loading && overview?.needsAttention?.length > 0 && (
        <div className="flex flex-col gap-3 rounded-xl border border-line bg-surface p-4 sm:p-6">
          <h2 className="text-tittle_Medium font-bold text-ink">Stuck checkouts</h2>
          <p className="text-body_Small text-ink-soft">
            Open for more than an hour. Usually somebody who closed the page; the sweep closes them
            after a day.
          </p>

          <ul className="flex flex-col divide-y divide-line">
            {overview.needsAttention.map((intent) => (
              <li
                key={intent.txRef}
                className="flex items-center justify-between gap-3 py-2 text-body_Small"
              >
                <code className="min-w-0 truncate text-ink-soft">{intent.txRef}</code>
                <span className="shrink-0 tabular-nums text-ink">
                  {formatMoney(intent.expectedAmountMinor, intent.currency)}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}

function Alarm({ children }) {
  return (
    <p className="flex items-start gap-3 rounded-lg border border-danger/30 bg-danger/10 p-4 text-body_Medium text-danger">
      <FiAlertTriangle size={18} className="mt-0.5 shrink-0" aria-hidden="true" />
      <span>{children}</span>
    </p>
  );
}

function Stat({ label, value, loading }) {
  return (
    <div className="flex flex-col gap-1 rounded-xl border border-line bg-surface p-4">
      <span className="text-label_Medium text-ink-soft">{label}</span>
      {loading ? (
        <span className="mt-1 h-8 w-12 animate-pulse rounded bg-surface-variant" />
      ) : (
        <span className="text-headline_Small font-extrabold tabular-nums text-ink">
          {Number(value ?? 0).toLocaleString()}
        </span>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------- plans */

/**
 * Putting a plan on sale at a different price.
 *
 * Deliberately not part of the edit dialog, because it is not an edit. The
 * server archives this plan and creates another carrying the same name and
 * the same entitlements at the new price, and a form that quietly replaced
 * the thing being edited would be exactly the kind of surprise that does not
 * belong in a money screen.
 *
 * The sentence about existing subscribers is not reassurance, it is the
 * mechanism: their card is charged against the plan they joined, so nothing
 * here can change what they pay even if somebody wanted it to.
 */
function Reprice({ plan, onClose, onDone }) {
  const [price, setPrice] = useState(String((plan.amountMinor ?? 0) / 100));
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState('');

  const dialogRef = useDialog(true, onClose);

  const submit = async (event) => {
    event.preventDefault();
    setProblem('');

    const amountMinor = toMinorUnits(price, plan.currency);
    if (!Number.isFinite(amountMinor) || amountMinor < 1) {
      return setProblem('Enter a price greater than zero.');
    }
    if (amountMinor === plan.amountMinor) {
      return setProblem('That is already what this plan costs.');
    }

    setSaving(true);
    try {
      await adminApi.billing.repricePlan(plan._id, { amountMinor });
      await onDone(`${plan.name} is on sale at ${formatMoney(amountMinor, plan.currency)}.`);
    } catch (err) {
      setProblem(err?.response?.data?.message || 'The price could not be changed.');
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 p-0 sm:items-center sm:p-6">
      <div
        ref={dialogRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-labelledby="reprice-heading"
        className="flex max-h-[90dvh] w-full max-w-lg flex-col gap-5 overflow-y-auto rounded-t-2xl bg-page p-6 outline-none sm:rounded-2xl"
      >
        <div className="flex flex-col gap-1">
          <h2 id="reprice-heading" className="text-title_Medium font-semibold text-ink">
            Change the price of {plan.name}
          </h2>
          <p className="text-body_Small text-ink-soft">
            Now {formatMoney(plan.amountMinor, plan.currency)} / {plan.interval}.
          </p>
        </div>

        <form onSubmit={submit} className="flex flex-col gap-5">
          <Field
            label={`New price (${plan.currency})`}
            hint="Charged every period, to everyone who subscribes from now on."
          >
            <input
              type="number"
              inputMode="decimal"
              min="0"
              step="0.01"
              value={price}
              onChange={(event) => setPrice(event.target.value)}
              className="h-11 w-full rounded-lg border border-line bg-surface px-3 text-body_Medium tabular-nums text-ink outline-none focus:border-brand"
            />
          </Field>

          <p className="rounded-lg border border-line bg-surface p-3 text-body_Small text-ink-soft">
            {plan.name} goes off sale at its current price and the same plan goes on sale at the new
            one, with the same features.{' '}
            {plan.subscribers
              ? `${plan.subscribers} ${plan.subscribers === 1 ? 'person' : 'people'} already
                 subscribed will keep paying ${formatMoney(plan.amountMinor, plan.currency)}.`
              : 'Anyone who subscribes before this takes effect keeps the price they agreed to.'}
          </p>

          {problem ? (
            <p className="rounded-lg border border-danger/30 bg-danger/10 p-3 text-body_Small text-danger">
              {problem}
            </p>
          ) : null}

          <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
            <button
              type="button"
              onClick={onClose}
              className="h-11 rounded-full border border-line px-5 text-label_Large font-semibold text-ink-soft"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="h-11 rounded-full px-5 text-label_Large font-semibold text-white disabled:opacity-60"
              style={{ backgroundColor: 'var(--brand-500)' }}
            >
              {saving ? 'Changing…' : 'Put on sale at this price'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

function Plans({
  plans,
  loading,
  busy,
  onCompose,
  onEdit,
  onRetry,
  onArchive,
  onReprice,
  onOfferYearly,
}) {
  /*
    Which monthly tiers are already sold by the year.

    Matched on `yearlyOf` rather than on the name, because a name is not
    unique -- the whole point of the pair is that both rows are called the
    same thing, and matching on it would hide the action for a different tier
    that happened to share a word.
  */
  const soldByTheYear = new Set(
    (plans ?? [])
      .filter((plan) => plan.interval === 'yearly' && plan.active && plan.yearlyOf)
      .map((plan) => String(plan.yearlyOf)),
  );

  /*
    Only a monthly tier can be offered as a year, and only one that is
    actually buyable: the server derives the yearly price from this plan's
    amount and refuses a tier with no Flutterwave id behind it, so showing
    the action for one would be offering a button that always fails.
  */
  const canOfferYearly = (plan) =>
    plan.active &&
    plan.kind !== 'free' &&
    plan.interval === 'monthly' &&
    Boolean(plan.flwPlanId) &&
    !soldByTheYear.has(String(plan._id));

  return (
    <section className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-col">
          <h2 className="text-tittle_Medium font-bold text-ink">Plans</h2>
          <p className="text-body_Small text-ink-soft">
            Changing a price makes a new plan at the new price. Anyone already subscribed keeps the
            price they agreed to.
          </p>
        </div>

        <button
          type="button"
          onClick={onCompose}
          className="flex h-10 items-center gap-2 rounded-full px-4 text-label_Large font-semibold text-white"
          style={{ backgroundColor: 'var(--brand-500)' }}
        >
          <FiPlus size={16} aria-hidden="true" /> New plan
        </button>
      </div>

      {loading ? (
        <div className="h-40 animate-pulse rounded-xl bg-surface-variant" />
      ) : plans.length === 0 ? (
        <div className="flex flex-col items-center gap-2 rounded-xl border border-dashed border-line p-10 text-center">
          <p className="text-body_Medium text-ink">Nothing is on sale yet.</p>
          <p className="text-body_Small text-ink-soft">
            Make a plan, then decide which features need it.
          </p>
        </div>
      ) : (
        <div className="overflow-hidden rounded-xl border border-line bg-surface">
          <AdminTable columns={PLAN_COLUMNS}>
            {plans.map((plan) => (
              <tr key={plan._id} className="border-t border-line">
                <td className="px-4 py-3">
                  <div className="flex flex-col">
                    <span className="font-semibold text-ink">{plan.name}</span>
                    {plan.description && (
                      <span className="text-label_Small text-ink-soft">{plan.description}</span>
                    )}
                  </div>
                </td>

                <td className="px-4 py-3 capitalize text-ink-soft">{plan.audience}</td>

                <td className="whitespace-nowrap px-4 py-3 tabular-nums text-ink">
                  {plan.kind === 'free' ? (
                    // "NGN 0.00 / month" is technically true and reads as a
                    // mistake. The free tier has no price, not a price of zero.
                    <span className="text-ink-soft">Free</span>
                  ) : (
                    <>
                      {formatMoney(plan.amountMinor, plan.currency)}
                      <span className="text-label_Small text-ink-faint">
                        {' '}
                        / {String(plan.interval).replace('ly', '')}
                      </span>
                    </>
                  )}
                </td>

                <td className="px-4 py-3 tabular-nums text-ink-soft">
                  {plan.entitlements?.length ?? 0}
                </td>

                <td className="px-4 py-3 tabular-nums text-ink-soft">{plan.subscribers ?? 0}</td>

                <td className="px-4 py-3">
                  <PlanStatus plan={plan} />
                </td>

                <td className="px-4 py-3">
                  <div className="flex justify-end gap-3 text-label_Small">
                    {/*
                    A plan with no Flutterwave id was saved here but never made
                    there. It is invisible to buyers until this succeeds, which
                    is the safe half of the failure to be left in.
                  */}
                    {!plan.flwPlanId && plan.kind !== 'free' && (
                      <button
                        type="button"
                        onClick={() => onRetry(plan)}
                        disabled={busy === plan._id}
                        className="font-semibold text-brand disabled:opacity-50"
                      >
                        Retry setup
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => onEdit(plan)}
                      className="text-ink-soft transition-colors hover:text-ink"
                    >
                      Edit
                    </button>

                    {plan.active && plan.kind !== 'free' && (
                      <>
                        <button
                          type="button"
                          onClick={() => onReprice(plan)}
                          disabled={busy === plan._id}
                          className="text-ink-soft transition-colors hover:text-ink disabled:opacity-50"
                        >
                          Change price
                        </button>
                        {canOfferYearly(plan) && (
                          <button
                            type="button"
                            onClick={() => onOfferYearly(plan)}
                            disabled={busy === plan._id}
                            className="text-ink-soft transition-colors hover:text-ink disabled:opacity-50"
                          >
                            Sell by the year
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => onArchive(plan)}
                          disabled={busy === plan._id}
                          className="text-danger disabled:opacity-50"
                        >
                          Archive
                        </button>
                      </>
                    )}
                  </div>
                </td>
              </tr>
            ))}
          </AdminTable>

          {/*
          The same rows as cards below the table's breakpoint.

          AdminTable is desktop-only by design -- seven columns of plan detail
          cannot be read on a phone -- so the actions have to exist here too, or
          a plan that failed its Flutterwave setup could not be retried from the
          device the admin happens to have.
        */}
          <ul className="flex flex-col divide-y divide-line lg:hidden">
            {plans.map((plan) => (
              <li key={plan._id} className="flex flex-col gap-2 p-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex min-w-0 flex-col">
                    <span className="truncate text-label_Large font-semibold text-ink">
                      {plan.name}
                    </span>
                    <span className="text-label_Medium text-ink-faint">
                      {plan.kind === 'free'
                        ? `Free · ${plan.audience}s`
                        : `${formatMoney(plan.amountMinor, plan.currency)} / ${plan.interval} · ${plan.audience}s`}
                    </span>
                    <span className="text-label_Medium text-ink-faint">
                      {`${plan.entitlements?.length ?? 0} ${
                        plan.entitlements?.length === 1 ? 'feature' : 'features'
                      }`}
                      {` · ${plan.subscribers ?? 0} ${
                        plan.subscribers === 1 ? 'subscriber' : 'subscribers'
                      }`}
                    </span>
                  </div>

                  <PlanStatus plan={plan} />
                </div>

                <div className="flex gap-4 text-label_Medium">
                  {!plan.flwPlanId && plan.kind !== 'free' && (
                    <button
                      type="button"
                      onClick={() => onRetry(plan)}
                      disabled={busy === plan._id}
                      className="font-semibold text-brand disabled:opacity-50"
                    >
                      Retry setup
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => onEdit(plan)}
                    className="text-ink-soft transition-colors hover:text-ink"
                  >
                    Edit
                  </button>

                  {plan.active && plan.kind !== 'free' && (
                    <>
                      <button
                        type="button"
                        onClick={() => onReprice(plan)}
                        disabled={busy === plan._id}
                        className="text-ink-soft transition-colors hover:text-ink disabled:opacity-50"
                      >
                        Change price
                      </button>
                      {canOfferYearly(plan) && (
                        <button
                          type="button"
                          onClick={() => onOfferYearly(plan)}
                          disabled={busy === plan._id}
                          className="text-ink-soft transition-colors hover:text-ink disabled:opacity-50"
                        >
                          Sell by the year
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => onArchive(plan)}
                        disabled={busy === plan._id}
                        className="text-danger disabled:opacity-50"
                      >
                        Archive
                      </button>
                    </>
                  )}
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}

/**
 * Three states, not two.
 *
 * "On sale" is the only one that means a reader can actually buy it, and a plan
 * that exists here but not at Flutterwave looks active enough to be mistaken
 * for one unless it is said plainly.
 */
function PlanStatus({ plan }) {
  /*
    The free tier before anything else.

    It has no Flutterwave id and never will, so without this it renders as a
    red "Not set up" beside a Retry button that would try to register a plan
    charging nothing, forever. A row that is working exactly as intended must
    never be the loudest warning on the screen.
  */
  if (plan.kind === 'free') {
    return (
      <span className="inline-flex rounded-full bg-brand/15 px-3 py-1 text-label_Small font-semibold text-brand">
        Free tier
      </span>
    );
  }

  if (!plan.active) {
    return (
      <span className="inline-flex rounded-full bg-surface-variant px-3 py-1 text-label_Small font-semibold text-ink-faint">
        Archived
      </span>
    );
  }

  if (!plan.flwPlanId) {
    return (
      <span className="inline-flex rounded-full bg-danger/15 px-3 py-1 text-label_Small font-semibold text-danger">
        Not set up
      </span>
    );
  }

  return (
    <span className="inline-flex rounded-full bg-success/15 px-3 py-1 text-label_Small font-semibold text-success">
      On sale
    </span>
  );
}

/* -------------------------------------------------------------- plan form */

/**
 * Making a plan, or changing what an existing one says.
 *
 * The price fields are shown only when creating. On an existing plan they are
 * absent rather than disabled: the server refuses a price change outright, and
 * a greyed-out field that still shows the old number invites somebody to try.
 */
function PlanForm({ plan, plans = [], onClose, onSaved }) {
  const isNew = !plan;

  const [name, setName] = useState(plan?.name ?? '');
  const [description, setDescription] = useState(plan?.description ?? '');
  const [audience, setAudience] = useState(plan?.audience ?? 'reader');
  const [interval, setInterval] = useState(plan?.interval ?? 'monthly');
  const [currency, setCurrency] = useState(plan?.currency ?? 'NGN');
  const [price, setPrice] = useState('');
  const [grants, setGrants] = useState(() => grantsOf(plan));
  /*
    Which monthly plan this one is the same tier as.

    `Sell by the year` sets this itself, and a plan made with the form above
    has nobody to set it -- so a quarterly plan typed in by hand was a row
    that happened to share a name with the monthly one, and the catalogue had
    no way to say what three months saved. Stored as an id rather than
    matched on the name, because two plans called the same thing are not
    evidence of anything.
  */
  const [sameTierAs, setSameTierAs] = useState(plan?.sameTierAs ? String(plan.sameTierAs) : '');

  const [catalogue, setCatalogue] = useState([]);
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState('');

  useEffect(() => {
    adminApi.billing
      .features()
      .then(setCatalogue)
      .catch(() => setCatalogue([]));
  }, []);

  const toggle = (key) =>
    setGrants((current) => ({
      ...current,
      [key]: { on: !current[key]?.on, limit: current[key]?.limit ?? '' },
    }));

  const setLimit = (key, limit) =>
    setGrants((current) => ({ ...current, [key]: { on: true, limit } }));

  const submit = async (event) => {
    event.preventDefault();
    setProblem('');

    if (!name.trim()) return setProblem('Give the plan a name.');

    const built = buildEntitlements(catalogue, grants);
    if (built.problem) return setProblem(built.problem);

    setSaving(true);
    try {
      if (isNew) {
        const amountMinor = toMinorUnits(price, currency);
        if (!Number.isFinite(amountMinor)) {
          setSaving(false);
          return setProblem('Enter a price greater than zero.');
        }

        await adminApi.billing.createPlan({
          name: name.trim(),
          description: description.trim(),
          audience,
          interval,
          amountMinor,
          currency,
          entitlements: built.entitlements,
        });
        await onSaved(`${name.trim()} is on sale.`);
      } else {
        await adminApi.billing.updatePlan(plan._id, {
          name: name.trim(),
          description: description.trim(),
          entitlements: built.entitlements,
          // null clears the pairing; the server refuses one that would
          // produce a wrong figure rather than no figure.
          ...(plan.interval === 'monthly' ? {} : { sameTierAs: sameTierAs || null }),
        });
        await onSaved(`${name.trim()} updated.`);
      }
    } catch (err) {
      /*
        The server's own words.

        It is the one that knows a plan was saved here but refused by
        Flutterwave, and that distinction decides what the admin does next.
      */
      setProblem(err?.response?.data?.message || 'The plan could not be saved.');
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 p-0 sm:items-center sm:p-6">
      <form
        onSubmit={submit}
        className="flex max-h-[90dvh] w-full max-w-lg flex-col gap-4 overflow-y-auto rounded-t-2xl bg-surface p-6 sm:rounded-2xl"
      >
        <h2 className="text-tittle_Large font-bold text-ink">
          {isNew ? 'New plan' : `Edit ${plan.name}`}
        </h2>

        {problem && (
          <p className="rounded-lg border border-danger/30 bg-danger/10 p-3 text-body_Small text-danger">
            {problem}
          </p>
        )}

        <Field label="Name">
          <input
            value={name}
            onChange={(event) => setName(event.target.value)}
            placeholder="Premium"
            className="h-11 w-full rounded-lg border border-line bg-surface px-3 text-body_Medium text-ink outline-none focus:border-brand"
          />
        </Field>

        <Field label="Description" hint="Shown to readers on the plan card.">
          <input
            value={description}
            onChange={(event) => setDescription(event.target.value)}
            placeholder="Everything, with no limits"
            className="h-11 w-full rounded-lg border border-line bg-surface px-3 text-body_Medium text-ink outline-none focus:border-brand"
          />
        </Field>

        {/*
          Only for a longer period, and only on an existing plan.

          A monthly plan is what the others are measured against rather than
          one of them, and a plan being created has no id to pair with yet --
          so this appears on the second visit, which is also when somebody
          notices the saving line is missing.
        */}
        {!isNew && plan.interval !== 'monthly' && (
          <Field
            label="Same tier as"
            hint="The monthly plan this is the same product as. It is what the saving on the card is measured against — without it, no saving is shown."
          >
            <select
              value={sameTierAs}
              onChange={(event) => setSameTierAs(event.target.value)}
              className="h-11 w-full rounded-lg border border-line bg-surface px-3 text-body_Medium text-ink outline-none focus:border-brand"
            >
              <option value="">Not part of a tier</option>
              {plans
                .filter(
                  (row) =>
                    row.interval === 'monthly' &&
                    row.active &&
                    row.audience === plan.audience &&
                    row.currency === plan.currency,
                )
                .map((row) => (
                  <option key={row._id} value={row._id}>
                    {row.name} — {formatMoney(row.amountMinor, row.currency)} a month
                  </option>
                ))}
            </select>
          </Field>
        )}

        {isNew ? (
          <>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Sold to">
                <select
                  value={audience}
                  onChange={(event) => setAudience(event.target.value)}
                  className="h-11 w-full rounded-lg border border-line bg-surface px-3 text-body_Medium text-ink outline-none focus:border-brand"
                >
                  <option value="reader">Readers</option>
                  <option value="community">Communities</option>
                </select>
              </Field>

              <Field label="Billed">
                <select
                  value={interval}
                  onChange={(event) => setInterval(event.target.value)}
                  className="h-11 w-full rounded-lg border border-line bg-surface px-3 text-body_Medium text-ink outline-none focus:border-brand"
                >
                  {INTERVALS.map((item) => (
                    <option key={item.value} value={item.value}>
                      {item.label}
                    </option>
                  ))}
                </select>
              </Field>
            </div>

            <div className="grid grid-cols-[1fr_7rem] gap-3">
              <Field
                label="Price"
                hint="Charged every period. Changeable later, but only for new subscribers."
              >
                <input
                  type="number"
                  inputMode="decimal"
                  min="0"
                  step="0.01"
                  value={price}
                  onChange={(event) => setPrice(event.target.value)}
                  placeholder="1500"
                  className="h-11 w-full rounded-lg border border-line bg-surface px-3 text-body_Medium tabular-nums text-ink outline-none focus:border-brand"
                />
              </Field>

              <Field label="Currency">
                <select
                  value={currency}
                  onChange={(event) => setCurrency(event.target.value)}
                  className="h-11 w-full rounded-lg border border-line bg-surface px-3 text-body_Medium text-ink outline-none focus:border-brand"
                >
                  {CURRENCIES.map((code) => (
                    <option key={code} value={code}>
                      {code}
                    </option>
                  ))}
                </select>
              </Field>
            </div>
          </>
        ) : (
          <p className="rounded-lg bg-surface-variant p-3 text-body_Small text-ink-soft">
            {plan.kind === 'free'
              ? `What a ${plan.audience} gets without paying. Change these limits and every free account feels it immediately — raising one is safe, lowering one takes something away from people who have it.`
              : `${formatMoney(plan.amountMinor, plan.currency)} / ${plan.interval}, sold to ${plan.audience}s. Use “Change price” to put it on sale at a new price — people already paying keep theirs.`}
          </p>
        )}

        <fieldset className="flex flex-col gap-2">
          <legend className="pb-1 text-label_Medium font-semibold text-ink">Includes</legend>
          <p className="pb-1 text-label_Small text-ink-soft">
            A feature only needs this plan once it is gated below. Leave a number blank for no
            limit.
          </p>

          {catalogue.map((feature) => (
            <EntitlementRow
              key={feature.key}
              feature={feature}
              grant={grants[feature.key]}
              onToggle={() => toggle(feature.key)}
              onLimit={(value) => setLimit(feature.key, value)}
            />
          ))}
        </fieldset>

        <div className="flex justify-end gap-3 pt-2">
          <button
            type="button"
            onClick={onClose}
            className="h-11 rounded-full border border-line px-5 text-label_Large text-ink-soft"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={saving}
            className="h-11 rounded-full px-5 text-label_Large font-semibold text-white disabled:opacity-60"
            style={{ backgroundColor: 'var(--brand-500)' }}
          >
            {saving ? 'Saving…' : isNew ? 'Create plan' : 'Save'}
          </button>
        </div>
      </form>
    </div>
  );
}

function Field({ label, hint, children }) {
  return (
    <label className="flex flex-col gap-1.5">
      <span className="text-label_Medium font-semibold text-ink">{label}</span>
      {children}
      {hint && <span className="text-label_Small text-ink-soft">{hint}</span>}
    </label>
  );
}

/* ------------------------------------------------------------------ gating */

/*
  What a plan grants, as the form holds it.

  Keyed by feature rather than kept as a list so a row can be toggled without
  rebuilding the array, and so an empty string can mean "no limit" distinctly
  from a zero the administrator actually typed. Those two have to stay apart:
  one sells unlimited access and the other sells none.
*/
function grantsOf(plan) {
  const map = {};

  for (const row of plan?.entitlements ?? []) {
    map[row.feature] = {
      on: true,
      limit: row.limit === null || row.limit === undefined ? '' : String(row.limit),
    };
  }

  // Plans made before limits existed carry a flat list, and including a
  // feature then meant no ceiling. Read them the same way the server does.
  for (const key of plan?.features ?? []) {
    if (!map[key]) map[key] = { on: true, limit: '' };
  }

  return map;
}

/** Turns the form state into the payload, or says what is wrong with it. */
function buildEntitlements(catalogue, grants) {
  const entitlements = [];

  for (const feature of catalogue) {
    const grant = grants[feature.key];
    if (!grant?.on) continue;

    if (feature.kind === 'switch' || grant.limit === '') {
      entitlements.push({ feature: feature.key, limit: null });
      continue;
    }

    const limit = Number(grant.limit);
    if (!Number.isInteger(limit) || limit < 0) {
      return {
        problem: `${feature.label} needs a whole number, or leave it blank for no limit.`,
      };
    }
    entitlements.push({ feature: feature.key, limit });
  }

  return { entitlements };
}

/**
 * One feature on a plan: whether it is included, and how much of it.
 *
 * The number only appears once the feature is switched on, because a limit on
 * something the plan does not include is a question with no meaning -- and an
 * input that accepts an answer nobody will read is worse than no input.
 */
function EntitlementRow({ feature, grant, onToggle, onLimit }) {
  const on = Boolean(grant?.on);
  const amount = feature.kind === 'amount';
  const inputId = `limit-${feature.key}`;

  return (
    <div className="flex flex-col gap-2 rounded-lg border border-line p-3">
      <label className="flex cursor-pointer items-start gap-3">
        <input
          type="checkbox"
          checked={on}
          onChange={onToggle}
          className="mt-1 h-4 w-4 shrink-0 accent-[var(--brand-500)]"
        />
        <span className="flex min-w-0 flex-col">
          <span className="text-body_Medium text-ink">{feature.label}</span>
          <span className="text-label_Small text-ink-soft">{feature.description}</span>
        </span>
      </label>

      {on && amount && (
        <div className="flex flex-wrap items-center gap-2 pl-7">
          <label htmlFor={inputId} className="sr-only">
            {`How many ${feature.unit ?? ''} ${feature.label} includes`}
          </label>
          <input
            id={inputId}
            type="number"
            min="0"
            step="1"
            inputMode="numeric"
            value={grant?.limit ?? ''}
            onChange={(event) => onLimit(event.target.value)}
            placeholder="No limit"
            className="h-10 w-28 min-w-0 rounded-lg border border-line bg-surface px-3 text-body_Medium tabular-nums text-ink outline-none focus:border-brand"
          />
          <span className="min-w-0 text-label_Small text-ink-soft">
            {grant?.limit === '' ? 'No limit' : (feature.unit ?? '')}
          </span>
        </div>
      )}
    </div>
  );
}

/**
 * Which features need a plan.
 *
 * Off by default, and that default matters: adding a feature to the catalogue
 * must never quietly take it away from anyone. Turning one on is a decision,
 * made by a named person, and the screen says what it will cost people before
 * the switch moves.
 */
function Gating({ features, plans, loading, onChanged, onSay }) {
  const [busy, setBusy] = useState('');
  const [refused, setRefused] = useState({});

  const sellable = plans.filter((plan) => plan.active && plan.flwPlanId);

  const set = async (feature, gated) => {
    if (gated) {
      const sellers = sellable.filter((plan) =>
        (plan.entitlements ?? []).some((row) => row.feature === feature.key),
      );
      if (
        !window.confirm(
          `Everyone who has "${feature.label}" today will lose it unless they are on ${
            sellers.length === 1 ? sellers[0].name : `one of ${sellers.length} plans`
          }.\n\nGate it?`,
        )
      ) {
        return;
      }
    }

    setBusy(feature.key);
    setRefused((current) => ({ ...current, [feature.key]: '' }));
    try {
      await adminApi.billing.setGate(feature.key, gated);
      onSay(gated ? `"${feature.label}" now needs a plan.` : `"${feature.label}" is free again.`);
      await onChanged();
    } catch (err) {
      // Shown against the row rather than at the top of the page: the reason is
      // always about this one feature, and the fix is to put it on a plan.
      setRefused((current) => ({
        ...current,
        [feature.key]: err?.response?.data?.message || 'That could not be changed.',
      }));
    } finally {
      setBusy('');
    }
  };

  return (
    <section className="flex flex-col gap-4">
      <div className="flex flex-col">
        <h2 className="text-tittle_Medium font-bold text-ink">What needs a plan</h2>
        <p className="text-body_Small text-ink-soft">
          Everything is free until it is gated here. Gating takes a feature away from everyone not
          on a plan that includes it.
        </p>
      </div>

      {loading ? (
        <div className="h-48 animate-pulse rounded-xl bg-surface-variant" />
      ) : (
        <ul className="flex flex-col gap-3">
          {features.map((feature) => (
            <li
              key={feature.key}
              className="flex flex-col gap-3 rounded-xl border border-line bg-surface p-4 sm:flex-row sm:items-center sm:justify-between"
            >
              <div className="flex min-w-0 flex-col gap-1">
                <span className="text-body_Medium font-semibold text-ink">{feature.label}</span>
                <span className="text-body_Small text-ink-soft">{feature.description}</span>

                <span className="pt-1 text-label_Small text-ink-faint">
                  {feature.includedIn?.length
                    ? `On ${feature.includedIn.map((plan) => plan.name).join(', ')}`
                    : 'On no plan yet'}
                </span>

                {refused[feature.key] && (
                  <span className="pt-1 text-label_Small text-danger">{refused[feature.key]}</span>
                )}
              </div>

              <Toggle
                checked={feature.gated}
                busy={busy === feature.key}
                label={`Require a plan for ${feature.label}`}
                onChange={(next) => set(feature, next)}
              />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/**
 * The switch.
 *
 * A real checkbox underneath, so it is reachable by keyboard and announced as
 * what it is, with the track and knob drawn over it.
 */
function Toggle({ checked, busy, label, onChange }) {
  return (
    <label className="flex shrink-0 cursor-pointer items-center gap-3 self-start sm:self-auto">
      <span className="text-label_Medium text-ink-soft">{checked ? 'Needs a plan' : 'Free'}</span>

      <span className="relative inline-flex">
        <input
          type="checkbox"
          checked={checked}
          disabled={busy}
          aria-label={label}
          onChange={(event) => onChange(event.target.checked)}
          className="peer h-6 w-11 cursor-pointer appearance-none rounded-full bg-surface-variant transition-colors checked:bg-[var(--brand-500)] disabled:opacity-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--brand-500)]"
        />
        <span className="pointer-events-none absolute left-0.5 top-0.5 h-5 w-5 rounded-full bg-white shadow transition-transform peer-checked:translate-x-5" />
      </span>
    </label>
  );
}

/**
 * What a year costs against paying twelve months.
 *
 * The setting and the endpoints behind it already existed and nothing called
 * them: a discount could be read and written over the API and by nothing a
 * person could click, so the only way to sell a plan by the year was a
 * hand-made request. That is the same shape of gap as a page built and never
 * routed to -- it ships, it works, and nobody can reach it.
 *
 * Basis points on the wire, a percentage on the screen. A percentage with a
 * decimal in it is the kind of number that arrives as 0.2 when somebody meant
 * 20, and this one multiplies every yearly price.
 */
function YearlyDiscount({ plans, onSay, onError }) {
  const [setting, setSetting] = useState(null);
  const [percent, setPercent] = useState('');
  const [note, setNote] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [outOfStep, setOutOfStep] = useState([]);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const next = await adminApi.billing.yearlyDiscount();
      setSetting(next);
      setPercent(String((next.discountBps ?? 0) / 100));
      setNote(next.note ?? '');
    } catch {
      // Not fatal to the page. The plans above are why somebody opened this
      // screen, and failing the whole view over one setting would be worse
      // than showing the setting as unavailable.
      setSetting(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const maxPercent = (setting?.maxBps ?? 0) / 100;

  const save = async (event) => {
    event.preventDefault();

    const asNumber = Number(percent);
    if (!Number.isFinite(asNumber) || asNumber < 0) {
      onError('The discount has to be a number, and not a negative one.');
      return;
    }

    /*
      Rounded here as well as checked on the server, because 12.345% is a
      fraction of a basis point and the server takes whole ones. Doing it
      quietly is right: nobody means the third decimal place of a percentage,
      and refusing the form over it would be pedantry.
    */
    const discountBps = Math.round(asNumber * 100);

    setSaving(true);
    try {
      const result = await adminApi.billing.setYearlyDiscount({
        discountBps,
        note: note.trim() || undefined,
      });
      setOutOfStep(result.outOfStep ?? []);
      onSay(
        discountBps === 0
          ? 'A year now costs the same as twelve months.'
          : `A year is now ${asNumber}% off twelve months.`,
      );
      await load();
    } catch (err) {
      onError(err?.response?.data?.message || 'That discount could not be saved.');
    } finally {
      setSaving(false);
    }
  };

  const yearlyCount = (plans ?? []).filter(
    (plan) => plan.interval === 'yearly' && plan.active,
  ).length;

  return (
    <section className="flex flex-col gap-4">
      <div className="flex flex-col gap-1">
        <h2 className="text-title_Small font-bold text-ink">Paying by the year</h2>
        <p className="text-body_Small text-ink-soft">
          How much cheaper a year is than twelve months. It is applied when a plan is first offered
          as a year and frozen onto it, so changing this never reprices what somebody is already
          paying.
        </p>
      </div>

      <form
        onSubmit={save}
        className="flex flex-col gap-4 rounded-xl border border-line bg-surface p-4"
      >
        <div className="flex flex-col gap-4 sm:flex-row sm:items-end">
          <label className="flex flex-col gap-1">
            <span className="text-label_Small font-semibold text-ink">Discount</span>
            <span className="flex items-center gap-2">
              <input
                type="number"
                min="0"
                max={maxPercent || undefined}
                step="0.5"
                value={percent}
                onChange={(event) => setPercent(event.target.value)}
                disabled={loading || saving}
                className="h-11 w-28 rounded-lg border border-line bg-surface px-3 text-body_Medium tabular-nums text-ink"
              />
              <span className="text-body_Medium text-ink-soft">% off</span>
            </span>
          </label>

          <label className="flex min-w-0 flex-1 flex-col gap-1">
            <span className="text-label_Small font-semibold text-ink">
              Why, for whoever reads this later
            </span>
            <input
              type="text"
              value={note}
              onChange={(event) => setNote(event.target.value)}
              disabled={loading || saving}
              placeholder="Optional"
              className="h-11 w-full rounded-lg border border-line bg-surface px-3 text-body_Medium text-ink"
            />
          </label>

          <button
            type="submit"
            disabled={loading || saving}
            className="h-11 shrink-0 rounded-full bg-brand px-5 text-label_Large font-semibold text-white disabled:opacity-60"
          >
            {saving ? 'Saving...' : 'Save'}
          </button>
        </div>

        <p className="text-label_Small text-ink-faint">
          {loading
            ? 'Reading the current setting...'
            : setting
              ? `The most it can be is ${maxPercent}%. A paid plan priced at nothing is not a free tier, it is a subscription that charges nobody. ${
                  yearlyCount === 0
                    ? 'No plan is sold by the year yet. Use "Sell by the year" on a monthly plan above.'
                    : `${yearlyCount} ${yearlyCount === 1 ? 'plan is' : 'plans are'} sold by the year.`
                }`
              : 'The current setting could not be read.'}
        </p>
      </form>

      {/*
        Named, not counted, and never repriced for them. Each one is a price
        somebody may already be paying, so bringing it into line is a decision
        taken one plan at a time with "Change price".
      */}
      {outOfStep.length > 0 && (
        <div className="flex flex-col gap-2 rounded-xl border border-warning/40 bg-warning/10 p-4">
          <p className="text-body_Small font-bold text-ink">
            {outOfStep.length === 1
              ? 'One yearly plan was priced at a different discount'
              : `${outOfStep.length} yearly plans were priced at a different discount`}
          </p>
          <p className="text-body_Small text-ink-soft">
            They have not changed. Each is a price people may be paying, so use &ldquo;Change
            price&rdquo; on the ones you want brought into line.
          </p>
          <ul className="flex flex-col gap-1">
            {outOfStep.map((plan) => (
              <li key={plan._id} className="text-label_Medium text-ink-soft">
                {plan.name} &mdash; {formatMoney(plan.amountMinor, plan.currency)} at{' '}
                {(plan.madeAtBps ?? 0) / 100}% off
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
