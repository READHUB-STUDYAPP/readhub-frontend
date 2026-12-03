import { useCallback, useEffect, useRef, useState } from 'react';
import { FiX } from 'react-icons/fi';
import { toast } from 'react-toastify';

import { bpsToPercent, formatMoney } from '../../services/billing';
import { nairaToMinor } from '../../services/listings';
import { walletApi } from '../../services/wallet';
import { atCapacity } from '../../Util/limits';
import { useDialog } from '../../Util/useDialog';

/**
 * The pieces of the earnings screen that are long enough to crowd it.
 *
 * Nothing here works out an amount. Every figure arrives from the server as
 * minor units with a currency beside it and is rendered with `formatMoney`;
 * the one conversion in the file is the author's own typing on the way out,
 * and it is the same helper the pricing screen uses.
 */

/** A date as a person would say it, or null when there is not one. */
function when(iso) {
  if (!iso) return null;
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return null;
  return date.toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' });
}

/**
 * An amount, or a visible admission that we cannot read it.
 *
 * `formatMoney` answers null rather than zero for a field the JSON never
 * carried, and that distinction has to survive to the screen. An author shown
 * "₦0" where their balance belongs would believe they have earned nothing;
 * shown "unknown", they know to ask.
 */
export function Money({ amountMinor, currency }) {
  const text = formatMoney(amountMinor, currency);
  if (text === null) return <span className="text-warning">unknown</span>;
  return <>{text}</>;
}

/** One line of the breakdown: what the money is, and how much of it there is. */
export function Figure({ label, amountMinor, currency, note, tone = 'plain' }) {
  const amountTone = tone === 'bad' ? 'text-danger' : tone === 'warn' ? 'text-warning' : 'text-ink';

  return (
    <div className="flex flex-col gap-1 border-t border-line pt-3 first:border-t-0 first:pt-0">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <span className="min-w-0 text-body_Medium text-ink-soft">{label}</span>
        <span className={`text-tittle_Medium font-bold tabular-nums ${amountTone}`}>
          <Money amountMinor={amountMinor} currency={currency} />
        </span>
      </div>
      {note && <p className="text-label_Medium text-ink-faint">{note}</p>}
    </div>
  );
}

/* --------------------------------------------------------------- the form */

/**
 * Asking for money.
 *
 * Every rule the form applies is the server's, quoted back from the answer it
 * sent: the minimum, what has cleared, ten digits in an account number. None
 * of them is decided here, and the request is checked again on the way in —
 * the clearing window exists to catch a reversal, and one can land between
 * this dialog opening and the transfer being made.
 *
 * The account number is checked before anything is sent because a transfer to
 * a mistyped number is a transfer somebody else receives, and nothing in this
 * product can get it back.
 */
export function WithdrawDialog({ open, onClose, wallet, onFiled, onResync }) {
  const [bankName, setBankName] = useState('');
  const [accountNumber, setAccountNumber] = useState('');
  const [accountName, setAccountName] = useState('');
  const [amount, setAmount] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  /*
    Mirrored in a ref so `close` keeps one identity. `useDialog` tears its
    effect down and runs it again whenever the close handler changes, and
    mid-request that would hand focus back to the page behind the dialog and
    then re-read it as the place to return to.
  */
  const busyRef = useRef(false);
  const working = (value) => {
    busyRef.current = value;
    setBusy(value);
  };

  /*
    Clearing the form is part of closing, not part of succeeding.

    The success path cleared it and `close` did not, so abandoning the dialog
    left a bank name, an account number and a name on it sitting in state and
    painted back into the DOM the next time it opened. The file's own note
    says the mandate goes out of the browser's memory once it is filed; this
    is what makes that true of the other way out as well.
  */
  const forget = useCallback(() => {
    setBankName('');
    setAccountNumber('');
    setAccountName('');
    setAmount('');
    setError('');
  }, []);

  const close = useCallback(() => {
    /*
      Not while the request is in flight — not by the backdrop and not by
      Escape. A dialog that vanishes mid-request looks exactly like one that
      closed on success, and the author would be left believing they had
      filed a withdrawal that was in fact refused.
    */
    if (busyRef.current) return;
    forget();
    onClose();
  }, [forget, onClose]);

  const dialogRef = useDialog(open, close);

  const currency = wallet?.currency;
  const amountMinor = nairaToMinor(amount);

  const submit = async (event) => {
    event.preventDefault();
    setError('');

    if (!bankName.trim() || !accountNumber.trim() || !accountName.trim()) {
      setError('We need the bank, the account number and the name on it.');
      return;
    }
    if (!/^\d{10}$/.test(accountNumber.trim())) {
      setError('An account number is ten digits.');
      return;
    }
    if (amountMinor === null) {
      setError('Enter the amount in naira, like 7500.');
      return;
    }
    /*
      Both ceilings are the server's own figures, compared rather than
      recalculated. Saying it here saves a round trip to be told the same
      thing, and the server still decides: these are a courtesy, not the
      control.
    */
    if (amountMinor < wallet.minimumMinor) {
      setError(
        `The smallest withdrawal is ${formatMoney(wallet.minimumMinor, currency) ?? 'the minimum'}.`,
      );
      return;
    }
    if (amountMinor > wallet.availableMinor) {
      setError(
        `You have ${formatMoney(wallet.availableMinor, currency) ?? 'less than that'} available right now.`,
      );
      return;
    }

    working(true);
    try {
      await walletApi.requestWithdrawal({
        amountMinor,
        bankName: bankName.trim(),
        accountNumber: accountNumber.trim(),
        accountName: accountName.trim(),
      });
      toast.success('Your withdrawal has been filed.');
      /*
        The mandate goes out of the browser's memory once it has been filed.
        It is somebody's bank account, there is nothing further this screen
        does with it, and the next withdrawal is a fresh decision anyway --
        only one can be open at a time, so the earliest this form can be
        reopened is after this one has been settled.
      */
      forget();
      onFiled();
    } catch (err) {
      /*
        The server's sentence, not ours. It is the side that knows whether
        this was below the minimum, more than has cleared, or a second request
        on top of one already open, and those are three different things to do
        next.
      */
      setError(err?.response?.data?.message || 'That could not be filed just now.');

      /*
        And make the page behind agree with whatever just happened.

        Only the success path refreshed, which left the worst case silent: a
        connection lost after the row was written leaves a withdrawal open
        while the dialog says it could not be filed. The author closes it,
        sees a Withdraw button and no open-request card, tries again, and is
        told they already have one open -- two sentences that contradict each
        other and nothing on screen to settle it.

        Refetching on any answer from the server costs one request and makes
        the page tell the truth either way. A network failure with no
        response is the one case left alone: nothing is known to have
        changed, and a refetch that also fails would only replace the reason
        with a vaguer one.
      */
      if (err?.response) onResync?.();
    } finally {
      working(false);
    }
  };

  if (!open) return null;

  const field =
    'h-11 w-full min-w-0 rounded-lg border border-line bg-surface px-3 text-body_Medium text-ink outline-none focus:border-brand';

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center p-0 sm:items-center sm:p-6">
      <div className="absolute inset-0 bg-black/50" aria-hidden="true" onClick={close} />

      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label="Withdraw your earnings"
        tabIndex={-1}
        className="relative flex max-h-[90dvh] w-full max-w-md flex-col gap-4 overflow-y-auto rounded-t-2xl bg-surface p-6 outline-none sm:rounded-2xl"
        style={{ paddingBottom: 'max(env(safe-area-inset-bottom), 1.5rem)' }}
      >
        <div className="flex items-start justify-between gap-3">
          <h2 className="min-w-0 break-words text-tittle_Large font-bold text-ink">Withdraw</h2>
          <button
            type="button"
            onClick={close}
            aria-label="Close"
            className="-m-2 shrink-0 rounded-full p-2 text-ink-faint hover:text-ink"
          >
            <FiX size={20} />
          </button>
        </div>

        <p className="text-body_Medium text-ink-soft">
          You have <Money amountMinor={wallet.availableMinor} currency={currency} /> available. A
          person makes the transfer by hand, so it is not instant — we will tell you when it has
          gone.
        </p>

        {/* Inside the dialog, where somebody can actually see it: the page
            behind is under a backdrop. */}
        {error && (
          <p
            role="alert"
            className="rounded-lg border border-danger/30 bg-danger/10 p-3 text-body_Small text-danger"
          >
            {error}
          </p>
        )}

        <form className="flex flex-col gap-3" onSubmit={submit}>
          <label className="flex flex-col gap-1">
            <span className="text-label_Medium text-ink-soft">Bank</span>
            <input
              className={field}
              value={bankName}
              onChange={(event) => setBankName(event.target.value)}
              maxLength={120}
              autoComplete="off"
              placeholder="Guaranty Trust Bank"
            />
          </label>

          <label className="flex flex-col gap-1">
            <span className="text-label_Medium text-ink-soft">Account number</span>
            {/* Digits only as they are typed, so the ten-digit rule is
                something the field keeps rather than something it complains
                about after the fact. */}
            <input
              className={`${field} tabular-nums`}
              value={accountNumber}
              onChange={(event) => setAccountNumber(event.target.value.replace(/\D/g, ''))}
              inputMode="numeric"
              maxLength={10}
              autoComplete="off"
              placeholder="0123456789"
            />
          </label>

          <label className="flex flex-col gap-1">
            <span className="text-label_Medium text-ink-soft">Name on the account</span>
            <input
              className={field}
              value={accountName}
              onChange={(event) => setAccountName(event.target.value)}
              maxLength={160}
              autoComplete="off"
            />
          </label>

          <label className="flex flex-col gap-1">
            <span className="text-label_Medium text-ink-soft">
              Amount ({formatMoney(wallet.minimumMinor, currency) ?? 'the minimum'} or more)
            </span>
            <input
              className={`${field} tabular-nums`}
              value={amount}
              onChange={(event) => setAmount(event.target.value)}
              inputMode="decimal"
              autoComplete="off"
              placeholder="7500"
            />
          </label>

          <div className="mt-2 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <button
              type="button"
              onClick={close}
              disabled={busy}
              className="h-11 rounded-full border border-line px-5 text-label_Large text-ink-soft disabled:opacity-60"
            >
              Not now
            </button>
            <button
              type="submit"
              disabled={busy}
              className="h-11 rounded-full px-6 text-label_Large font-semibold text-white disabled:opacity-60"
              style={{ backgroundColor: 'var(--brand-500)' }}
            >
              {busy ? 'Filing…' : 'Request withdrawal'}
            </button>
          </div>
        </form>

        <p className="text-label_Medium text-ink-faint">
          Only one withdrawal can be open at a time. You can cancel it until somebody starts working
          on it.
        </p>
      </div>
    </div>
  );
}

/* ---------------------------------------------------------- the statement */

/** One sale, with the commission that was frozen at the moment it happened. */
function SaleRow({ sale }) {
  const percent = bpsToPercent(sale.commissionBps);
  const sold = when(sale.soldAt);

  return (
    <li
      className={`flex flex-col gap-3 rounded-xl border p-4 ${
        sale.reversed ? 'border-danger/30 bg-danger/5' : 'border-line bg-surface'
      }`}
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <h3 className="min-w-0 flex-1 break-words text-tittle_Medium font-semibold text-ink">
          {sale.bookTitle || 'Untitled book'}
        </h3>
        {/*
          Marked on the row rather than only in the total. A statement that
          listed this sale while the balance quietly left it out is why "my
          statement says one thing and my balance another" had no answer
          anywhere on the screen.
        */}
        {sale.reversed && (
          <span className="shrink-0 rounded-full bg-danger/15 px-2 py-0.5 text-label_Small font-semibold text-danger">
            Reversed
          </span>
        )}
      </div>

      {sold && <p className="text-label_Medium text-ink-faint">{sold}</p>}

      <dl className="grid grid-cols-1 gap-x-4 gap-y-2 sm:grid-cols-3">
        <div className="flex items-baseline justify-between gap-2 sm:flex-col sm:justify-start sm:gap-0.5">
          <dt className="text-label_Medium text-ink-faint">Sold for</dt>
          <dd className="text-body_Medium tabular-nums text-ink">
            <Money amountMinor={sale.priceMinor} currency={sale.currency} />
          </dd>
        </div>
        <div className="flex items-baseline justify-between gap-2 sm:flex-col sm:justify-start sm:gap-0.5">
          {/*
            The rate this sale was charged at, not whatever the rate is
            today. Both numbers come from the row the server froze; neither
            is worked out from the other.
          */}
          <dt className="min-w-0 break-words text-label_Medium text-ink-faint">
            ReadHub{percent === null ? '' : ` (${percent}%)`}
          </dt>
          <dd className="text-body_Medium tabular-nums text-ink-soft">
            <Money amountMinor={sale.commissionMinor} currency={sale.currency} />
          </dd>
        </div>
        <div className="flex items-baseline justify-between gap-2 sm:flex-col sm:justify-start sm:gap-0.5">
          <dt className="text-label_Medium text-ink-faint">You earned</dt>
          <dd className="text-body_Medium font-semibold tabular-nums text-ink">
            <Money amountMinor={sale.authorEarningsMinor} currency={sale.currency} />
          </dd>
        </div>
      </dl>

      {sale.reversed && (
        <p className="text-label_Medium text-danger">
          The payment for this sale was charged back, so the money went back to the buyer. It is not
          part of what you can withdraw and there is no date for it.
        </p>
      )}
    </li>
  );
}

/**
 * The sales the balance is made of.
 *
 * Fetched here rather than with the summary. It is a long list behind one
 * figure, and an author opening the screen to read the figure should not wait
 * on a page of their sales history to see it.
 */
export function Statement() {
  const [sales, setSales] = useState([]);
  const [total, setTotal] = useState(null);
  const [loading, setLoading] = useState(true);
  const [more, setMore] = useState(false);
  const [ended, setEnded] = useState(false);
  const [error, setError] = useState('');

  /*
    Which ask owns the list. `axiosConfig` sets no timeout, so a hung first
    page can land after a Show more and append the same sales twice.
  */
  const generation = useRef(0);

  useEffect(() => {
    const mine = (generation.current += 1);

    (async () => {
      setLoading(true);
      try {
        const page = await walletApi.earnings({ skip: 0 });
        if (generation.current !== mine) return;
        setSales(page.sales);
        setTotal(page.total);
        setError('');
      } catch (err) {
        if (generation.current !== mine) return;
        setError(err?.response?.data?.message || 'Could not load your sales just now.');
      } finally {
        if (generation.current === mine) setLoading(false);
      }
    })();
  }, []);

  const showMore = async () => {
    const mine = generation.current;
    setMore(true);
    try {
      const page = await walletApi.earnings({ skip: sales.length });
      if (generation.current !== mine) return;
      setSales((current) => [...current, ...page.sales]);
      setTotal(page.total);
      /*
        An empty page is the end of the list, whatever the count said. The
        count is what normally decides it, but a count we could not read
        would otherwise leave Show more offering a page that is never there.
      */
      if (page.sales.length === 0) setEnded(true);
    } catch (err) {
      /*
        A toast rather than the panel's error state. That state replaces the
        list, and taking away the sales somebody is reading because the next
        twenty did not arrive loses their place for nothing.
      */
      toast.error(err?.response?.data?.message || 'Could not load any more just now.');
    } finally {
      if (generation.current === mine) setMore(false);
    }
  };

  /*
    Whether the whole statement is on screen, asked of the helper rather than
    with a bare `>=`. `total` is allowed to be null when the server did not
    send a count, and `0 >= null` is true — which would hide Show more from
    the one author whose count we could not read.
  */
  const complete = ended || atCapacity(sales.length, total);

  return (
    <section className="flex flex-col gap-3">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <h2 className="text-tittle_Large font-bold text-ink">Your sales</h2>
        {total !== null && (
          <span className="text-label_Medium text-ink-faint">
            {total === 1 ? '1 sale' : `${total} sales`}
          </span>
        )}
      </div>

      {loading ? (
        <div className="flex flex-col gap-3">
          {[0, 1, 2].map((key) => (
            <div key={key} className="h-28 animate-pulse rounded-xl bg-surface-variant" />
          ))}
        </div>
      ) : error ? (
        <p className="rounded-lg border border-danger/30 bg-danger/10 p-4 text-body_Medium text-danger">
          {error}
        </p>
      ) : sales.length === 0 ? (
        <p className="rounded-xl border border-line bg-surface p-6 text-center text-body_Medium text-ink-soft">
          Nothing has sold yet. Every sale will appear here with what it earned you.
        </p>
      ) : (
        <>
          <ul className="flex flex-col gap-3">
            {sales.map((sale, index) => (
              <SaleRow key={sale._id ?? `${sale.soldAt}-${index}`} sale={sale} />
            ))}
          </ul>

          {!complete && (
            <button
              type="button"
              onClick={showMore}
              disabled={more}
              className="h-11 self-center rounded-full border border-line px-6 text-label_Large font-semibold text-ink disabled:opacity-60"
            >
              {more ? 'Loading…' : 'Show more'}
            </button>
          )}
        </>
      )}
    </section>
  );
}
