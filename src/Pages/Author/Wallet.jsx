import { useCallback, useEffect, useRef, useState } from 'react';
import { FiArrowLeft } from 'react-icons/fi';
import { useNavigate } from 'react-router-dom';
import { toast } from 'react-toastify';

import { formatMoney } from '../../services/billing';
import { canCancel, walletApi, walletGate, withdrawalMeaning } from '../../services/wallet';
import { Figure, Money, Statement, WithdrawDialog } from './WalletParts';

/**
 * What an author has earned, and asking for it.
 *
 * The screen is built around a distinction the server went to some trouble to
 * make and that an earlier version of this wallet destroyed: money that is on
 * its way is not the same thing as money that is never coming. `clearingMinor`
 * is inside the seven-day window and has a date; `disputedMinor` is past the
 * window and attached to a payment somebody charged back, and it has no date
 * because there is nothing to wait for. Folded together — which is what
 * happened — an author was shown a sum including money that had gone back to
 * a card, labelled "still on its way", for ever. They are two lines here and
 * they will stay two lines.
 *
 * Nothing on this page works out an amount. Every figure arrives as minor
 * units with its currency and is rendered with `formatMoney`; the comparisons
 * below weigh the server's own numbers against each other to choose a
 * sentence, and produce none of their own.
 */

/** A date as a person would say it, or null when there is not one. */
function when(iso) {
  if (!iso) return null;
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return null;
  return date.toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' });
}

/**
 * Why there is no withdrawal to be made right now, or null when there is one.
 *
 * The order is the order of how much each fact matters, and every branch is a
 * different situation the server can actually tell apart. "You cannot withdraw"
 * with the wrong reason under it is worse than no reason at all: an author a
 * thousand naira short of the minimum and an author whose balance is frozen
 * behind a reversal need opposite things from the next ten minutes.
 */
function noWithdrawal(wallet) {
  const currency = wallet.currency;

  if (wallet.mixedCurrency?.length) {
    return {
      title: 'Your sales are in more than one currency',
      body: `We will not add ${currency} and ${wallet.mixedCurrency.filter((code) => code !== currency).join(' and ')} together automatically — a total of two currencies is a quantity of nothing. The figures above are your ${currency} sales only. Write to us and a person will sort the rest out.`,
    };
  }

  if (wallet.hasOpenRequest) {
    return {
      title: 'You have a withdrawal open',
      body: 'Only one can be open at a time, so this one has to be settled before you can ask for anything else.',
    };
  }

  /*
    Rare, and said plainly rather than hidden.

    Two things this must not do, both of which the first version did.

    It must not promise the author owes nothing. The commonest way to reach
    this state is that money cleared, was withdrawn, was transferred to a
    bank, and the buyer then charged back -- so the platform may well be out
    of pocket, and the server's own note calls this "the only moment the
    system can notice it is about to overpay, or already has". A screen is
    not the place to settle that, and a sentence saying nothing is owed is
    the line somebody would quote back if it ever had to be.

    And it must not say the withdrawal was approved. Holds include requested,
    approved, paid and failed; in the paid case the money has gone rather
    than been committed, and in the requested case nobody approved anything.
    So the sentence describes what is certain -- a sale was reversed, the
    figures do not reconcile, a person is looking -- and nothing else.
  */
  if (wallet.overdrawnMinor > 0) {
    return {
      title: 'This one needs a person',
      body: `A sale behind one of your withdrawals was reversed, so ${formatMoney(wallet.overdrawnMinor, currency) ?? 'part of this'} no longer lines up with what has cleared. Nothing further can go out until somebody has gone through it with you. We will be in touch — you do not need to do anything yet.`,
    };
  }

  if (wallet.availableMinor <= 0) {
    const next = when(wallet.nextClearsAt);

    /*
      Whether anything has EVER cleared, not whether anything is clearing.

      The first version asked the second question, so an author who had
      earned, cleared and been paid, and then made one new sale, was told
      "nothing has cleared yet" -- which the comment below already called out
      as plainly false and then failed to prevent, because the guard against
      it sat in a branch that only runs when nothing is clearing at all.
    */
    const everCleared = wallet.withdrawnMinor > 0 || wallet.lifetimeMinor > wallet.clearingMinor;

    if (wallet.clearingMinor > 0 && !everCleared) {
      return {
        title: 'Nothing has cleared yet',
        body: `A sale waits ${wallet.clearingDays} days before it can be withdrawn, because a card payment can still be reversed in that time.${next ? ` The next of yours clears on ${next}.` : ''}`,
      };
    }

    /*
      Sold, but with nothing in the window either. Everything earned has
      already gone somewhere the breakdown above names — paid out, held
      against a request, or reversed — and the sentence deliberately does not
      guess which. "Nothing has cleared yet" would be plainly false to an
      author who has been paid, and nothing here should tell somebody a thing
      about their own income that the figures above contradict.
    */
    if (wallet.salesCount > 0) {
      const next = when(wallet.nextClearsAt);
      return {
        title: 'Nothing available right now',
        body: wallet.clearingMinor > 0
          ? `What you have earned since is still inside the ${wallet.clearingDays}-day window.${next ? ` The next of it clears on ${next}.` : ''}`
          : 'The breakdown above accounts for everything you have earned so far, and your next sale will show up here.',
      };
    }

    return {
      title: 'Nothing to withdraw yet',
      body: 'Once one of your books sells, what you earn appears here.',
    };
  }

  if (wallet.availableMinor < wallet.minimumMinor) {
    return {
      title: `The smallest withdrawal is ${formatMoney(wallet.minimumMinor, currency) ?? 'higher than this'}`,
      body: `You have ${formatMoney(wallet.availableMinor, currency) ?? 'less than that'} ready. Nothing is lost — it stays here and every sale adds to it.`,
    };
  }

  return null;
}

/** A status, coloured the way the status actually feels. */
function StatusPill({ status, note }) {
  // The note is what separates an author's own cancellation from a refusal.
  const { label, tone } = withdrawalMeaning(status, note);
  const colour =
    tone === 'good'
      ? 'bg-success/15 text-success'
      : tone === 'bad'
        ? 'bg-danger/15 text-danger'
        : tone === 'warn'
          ? 'bg-warning/15 text-warning'
          : 'bg-surface-variant text-ink-soft';

  return (
    <span className={`shrink-0 rounded-full px-2.5 py-1 text-label_Small font-semibold ${colour}`}>
      {label}
    </span>
  );
}

/**
 * A refusal that is about the author rather than about the request.
 *
 * An unverified author and an author with no profile at all get different
 * sentences and the same door, because the setup screen is where both of them
 * carry on from.
 */
function Gate({ kind, onGo }) {
  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col items-start gap-4 py-2">
      <h1 className="text-headline_Small font-extrabold text-ink">Earnings</h1>
      <p className="text-body_Medium text-ink-soft">
        {kind === 'no-profile'
          ? 'You do not have an author profile yet, so there is nothing to pay out. Setting one up takes a few minutes.'
          : 'Your author profile is not verified yet, so earnings cannot be paid out. A person reads every submission — we will tell you either way, and if something is wrong we will say what.'}
      </p>
      <button
        type="button"
        onClick={onGo}
        className="h-11 rounded-full px-5 text-label_Large font-semibold text-white"
        style={{ backgroundColor: 'var(--brand-500)' }}
      >
        {kind === 'no-profile' ? 'Set up publishing' : 'Go to publishing'}
      </button>
    </div>
  );
}

export default function Wallet() {
  const navigate = useNavigate();

  const [wallet, setWallet] = useState(null);
  const [gate, setGate] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [open, setOpen] = useState(false);
  const [cancelling, setCancelling] = useState(false);

  /** Bumped to ask again, which is the whole of what Try again does. */
  const [attempt, setAttempt] = useState(0);

  /*
    Which ask owns the answer. `axiosConfig` sets no timeout, so a hung load
    can land after a withdrawal has been filed and paint the balance from
    before it back over the screen — on the one page where a stale figure is
    an invitation to ask for money twice.
  */
  const generation = useRef(0);

  useEffect(() => {
    const mine = (generation.current += 1);

    (async () => {
      setLoading(true);
      try {
        const summary = await walletApi.summary();
        if (generation.current !== mine) return;
        setWallet(summary);
        setGate(null);
        setError('');
      } catch (err) {
        if (generation.current !== mine) return;
        const kind = walletGate(err);
        setGate(kind);
        setWallet(null);
        setError(kind ? '' : err?.response?.data?.message || 'Could not load your earnings.');
      } finally {
        if (generation.current === mine) {
          setLoading(false);
          // Whatever a cancel started has now been answered for.
          setCancelling(false);
        }
      }
    })();
  }, [attempt]);

  const refresh = useCallback(() => setAttempt((count) => count + 1), []);

  /*
    Stable, because `useDialog` watches `onClose` and tears its effect down
    when the identity changes.

    These were inline arrows, recreated on every render of this page. The
    comment in the dialog said a ref kept `close` stable, and it did not --
    the ref held the busy flag, while the callback still depended on a prop
    that changed underneath it. With the dialog open, any re-render here
    would have restored focus to the page behind, taken a new return target
    from whatever was focused then, and pulled the cursor out of the field
    being typed into.
  */
  const closeDialog = useCallback(() => setOpen(false), []);
  const filed = useCallback(() => {
    setOpen(false);
    refresh();
  }, [refresh]);

  const cancel = async () => {
    const id = wallet?.openRequest?._id;
    if (!id) return;

    setCancelling(true);
    try {
      await walletApi.cancelWithdrawal(id);
      toast.success('That withdrawal has been cancelled.');
      refresh();
    } catch (err) {
      /*
        A 409 here is somebody having picked the request up between the page
        loading and the button being pressed. The server's sentence says so,
        and the reload underneath it is what makes the screen agree again.
      */
      toast.error(err?.response?.data?.message || 'That could not be cancelled.');
      refresh();
    }
    /*
      Deliberately no `finally`.

      `refresh` only bumps a counter; the refetch that follows is what makes
      the card go away. Clearing the busy flag here re-enabled the button over
      a card that was already cancelled, and a second press answered "that
      request is already being dealt with" -- about a request the author had
      cancelled two seconds earlier. It stays disabled until the new summary
      lands, and the effect clears it.
    */
  };

  if (gate) return <Gate kind={gate} onGo={() => navigate('/author/setup')} />;

  if (loading && !wallet) {
    return (
      <div className="mx-auto flex w-full max-w-3xl flex-col gap-4 py-2">
        <div className="h-8 w-40 animate-pulse rounded-lg bg-surface-variant" />
        <div className="h-64 animate-pulse rounded-xl bg-surface-variant" />
        <div className="h-28 animate-pulse rounded-xl bg-surface-variant" />
      </div>
    );
  }

  if (error && !wallet) {
    return (
      <div className="mx-auto flex w-full max-w-3xl flex-col items-start gap-4 py-2">
        <h1 className="text-headline_Small font-extrabold text-ink">Earnings</h1>
        <p className="rounded-lg border border-danger/30 bg-danger/10 p-4 text-body_Medium text-danger">
          {error}
        </p>
        <button
          type="button"
          onClick={refresh}
          className="h-11 rounded-full border border-line px-5 text-label_Large font-semibold text-ink"
        >
          Try again
        </button>
      </div>
    );
  }

  const currency = wallet.currency;
  const blocked = noWithdrawal(wallet);
  const request = wallet.openRequest;
  const openMeaning = request ? withdrawalMeaning(request.status, request.decisionNote) : null;
  const nextClears = when(wallet.nextClearsAt);

  /*
    The open request is in `recent` as well. Listed twice it reads as two
    withdrawals, which on this screen is a figure nobody can reconcile.
  */
  const history = (wallet.recent ?? []).filter(
    (row) => !request || String(row._id) !== String(request._id),
  );

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-6 py-2">
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={() => navigate(-1)}
          aria-label="Go back"
          className="shrink-0 text-ink-soft transition-colors hover:text-ink"
        >
          <FiArrowLeft size={20} />
        </button>
        <h1 className="min-w-0 break-words text-headline_Small font-extrabold text-ink">
          Earnings
        </h1>
      </div>

      {/*
        A reload that failed, over figures from before it.

        Every other screen in this app can quietly keep showing the last
        answer. This one cannot: a balance that did not update after a
        withdrawal was filed still reads as money waiting to be asked for,
        which is precisely how somebody asks for it twice.
      */}
      {error && (
        <p
          role="alert"
          className="rounded-lg border border-warning/30 bg-warning/10 p-3 text-body_Small text-ink"
        >
          {error} What is below is from the last time this loaded.
        </p>
      )}

      {/* ------------------------------------------------------- the balance */}
      <section className="flex flex-col gap-5 rounded-xl border border-line bg-surface p-5">
        <div className="flex flex-col gap-1">
          <span className="text-body_Medium text-ink-soft">Available to withdraw</span>
          <span className="break-words text-headline_Medium font-extrabold tabular-nums text-ink">
            <Money amountMinor={wallet.availableMinor} currency={currency} />
          </span>
        </div>

        {/*
          Said before any of the figures are read, not after. When it is set
          they are about one currency and the rest are not in them at all.
        */}
        {wallet.mixedCurrency?.length ? (
          <p className="rounded-lg border border-warning/30 bg-warning/10 p-3 text-body_Small text-ink">
            These figures cover your {currency} sales only. You also have sales in{' '}
            {wallet.mixedCurrency.filter((code) => code !== currency).join(' and ')}, and we do not
            add currencies together.
          </p>
        ) : null}

        <div className="flex flex-col gap-3">
          <Figure
            label="Earned altogether"
            amountMinor={wallet.lifetimeMinor}
            currency={currency}
            note={wallet.salesCount === 1 ? 'From 1 sale' : `From ${wallet.salesCount ?? 0} sales`}
          />

          <Figure
            label="Still clearing"
            amountMinor={wallet.clearingMinor}
            currency={currency}
            note={
              wallet.clearingMinor > 0
                ? `A sale waits ${wallet.clearingDays} days before it can be withdrawn, because a card payment can still be reversed in that time.${nextClears ? ` The next clears on ${nextClears}.` : ''}`
                : undefined
            }
          />

          {/*
            Its own line, never added to the one above it. This money has gone
            back to the buyer; there is no date and nothing to wait for, and a
            screen that said otherwise would be lying to somebody about their
            own income.
          */}
          {wallet.disputedMinor > 0 && (
            <Figure
              label="Reversed"
              amountMinor={wallet.disputedMinor}
              currency={currency}
              tone="bad"
              note="The payments for these sales were charged back, so the money went back to the buyers. This is not on its way and there is no date for it. Your sales below are marked where this applies."
            />
          )}

          <Figure
            label="Withdrawn or on its way"
            amountMinor={wallet.withdrawnMinor}
            currency={currency}
            note="Everything already paid out to you, plus anything waiting on a decision or on a transfer."
          />

          {wallet.overdrawnMinor > 0 && (
            <Figure
              label="Beyond what has cleared"
              amountMinor={wallet.overdrawnMinor}
              currency={currency}
              tone="warn"
              note="A sale was reversed after a withdrawal against it had been approved. We can see it and a person is reconciling it — you are not being asked for anything."
            />
          )}
        </div>

        {blocked ? (
          <div className="flex flex-col gap-1 rounded-lg border border-line bg-surface-variant p-4">
            <p className="text-body_Medium font-semibold text-ink">{blocked.title}</p>
            <p className="text-body_Small text-ink-soft">{blocked.body}</p>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => setOpen(true)}
            className="h-11 w-full rounded-full text-label_Large font-semibold text-white sm:w-auto sm:self-start sm:px-8"
            style={{ backgroundColor: 'var(--brand-500)' }}
          >
            Withdraw
          </button>
        )}
      </section>

      {/* ------------------------------------------------- the open request */}
      {request && (
        <section className="flex flex-col gap-3 rounded-xl border border-line bg-surface p-5">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <h2 className="min-w-0 text-tittle_Large font-bold text-ink">Your withdrawal</h2>
            <StatusPill status={request.status} note={request.decisionNote} />
          </div>

          <p className="break-words text-headline_Small font-extrabold tabular-nums text-ink">
            <Money amountMinor={request.amountMinor} currency={request.currency} />
          </p>

          {when(request.requestedAt) && (
            <p className="text-label_Medium text-ink-faint">
              Asked for on {when(request.requestedAt)}
            </p>
          )}

          <p className="text-body_Medium text-ink-soft">{openMeaning.detail}</p>

          {request.decisionNote && (
            <p className="rounded-lg border border-line bg-surface-variant p-3 text-body_Small text-ink">
              {request.decisionNote}
            </p>
          )}

          {request.payoutReference && (
            <p className="min-w-0 break-all text-label_Medium text-ink-faint">
              Transfer reference: {request.payoutReference}
            </p>
          )}

          {canCancel(request) && (
            <button
              type="button"
              onClick={cancel}
              disabled={cancelling}
              className="h-11 self-start rounded-full border border-line px-5 text-label_Large font-semibold text-ink disabled:opacity-60"
            >
              {cancelling ? 'Cancelling…' : 'Cancel this request'}
            </button>
          )}
        </section>
      )}

      {/* ----------------------------------------------- what came before it */}
      {history.length > 0 && (
        <section className="flex flex-col gap-3">
          <h2 className="text-tittle_Large font-bold text-ink">Earlier withdrawals</h2>
          <ul className="flex flex-col gap-2">
            {history.map((row) => (
              <li
                key={row._id}
                className="flex flex-col gap-2 rounded-xl border border-line bg-surface p-4"
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <span className="min-w-0 break-words text-tittle_Medium font-bold tabular-nums text-ink">
                    <Money amountMinor={row.amountMinor} currency={row.currency} />
                  </span>
                  <StatusPill status={row.status} note={row.decisionNote} />
                </div>
                {when(row.decidedAt ?? row.requestedAt) && (
                  <p className="text-label_Medium text-ink-faint">
                    {when(row.decidedAt ?? row.requestedAt)}
                  </p>
                )}
                {/*
                  The note matters most on the two that are not self
                  explanatory: why it was turned down, and what `failed`
                  actually means for the money.
                */}
                {(row.status === 'failed' || row.decisionNote) && (
                  <p className="text-body_Small text-ink-soft">
                    {row.decisionNote || withdrawalMeaning(row.status, row.decisionNote).detail}
                  </p>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}

      <Statement />

      <WithdrawDialog
        open={open}
        onClose={closeDialog}
        wallet={wallet}
        onFiled={filed}
        onResync={refresh}
      />
    </div>
  );
}
