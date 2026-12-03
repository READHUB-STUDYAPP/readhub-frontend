import { useEffect, useRef, useState } from 'react';
import { FiAlertCircle, FiCheckCircle, FiClock } from 'react-icons/fi';
import { Link, useSearchParams } from 'react-router-dom';

import { billingApi } from '../../services/billing';
import { readBookPurchase, rememberBookPurchase } from '../../services/marketplace';

/**
 * Where the browser lands back from paying for a book.
 *
 * The sibling of `/billing/return`, and separate from it on purpose. That
 * screen's whole vocabulary is a subscription — "Your plan is active and
 * everything it includes is available now" — and a reader who has just bought
 * one novel being told their plan is active has been told something false
 * about their money. `/billing/confirm` answers with a status and nothing
 * else, so the screen cannot work out on its own which of the two happened;
 * the only thing that can tell them apart is which door the browser came back
 * through.
 *
 * That means the server has to send a marketplace checkout here. The shared
 * checkout service currently hardcodes `/billing/return` as its redirect, so
 * the marketplace checkout needs its own — this path — for any of the copy
 * below to be reached.
 *
 * Everything else is `/billing/return`'s behaviour, and for its reasons: the
 * query string Flutterwave appends is ignored because anybody can open this
 * URL with `?status=successful`, and `pending` says "still confirming" rather
 * than "failed", because a webhook that has not landed yet is not a failure
 * and telling somebody it is invites them to pay twice.
 */

/**
 * The polling budget.
 *
 * `/billing/confirm` sits behind a rate limiter of 12 requests per minute per
 * user. Eight asks over 48 seconds stays well inside it, which matters
 * because a 429 shown to somebody whose payment is merely pending reads as an
 * instruction to retry a payment that is in flight.
 */
const POLL_INTERVAL_MS = 6000;
const POLL_ATTEMPTS = 8;

/** Where the reference is parked if the session dies mid-confirmation. */
const PENDING_REF_KEY = 'rh_pendingBookRef';

export default function MarketplaceReturn() {
  const [params] = useSearchParams();

  /*
    The reference, from the URL or from where we parked it.

    `/billing/confirm` needs a signed-in caller. If the access token expired
    while the reader was away paying and the refresh fails, the shared
    interceptor signs them out and sends them to /login — taking the query
    string, and the reference with it. Parking it means that after signing in
    again they can still be told what happened to their money.
  */
  const txRef = (() => {
    const fromUrl = params.get('tx_ref') ?? params.get('txRef') ?? '';
    if (fromUrl) {
      try {
        sessionStorage.setItem(PENDING_REF_KEY, fromUrl);
      } catch {
        /* private mode, or storage is full — the URL still has it */
      }
      return fromUrl;
    }
    try {
      return sessionStorage.getItem(PENDING_REF_KEY) ?? '';
    } catch {
      return '';
    }
  })();

  /*
    Which book, read once and held: it is cleared below when the payment
    lands, and a value re-read from storage after that would be gone just as
    the screen needs it to name the book. Only trusted alongside a reference —
    on its own it could be left over from an abandoned checkout entirely.
  */
  const [bought] = useState(readBookPurchase);
  const book = txRef ? bought : null;

  const [state, setState] = useState(txRef ? 'checking' : 'noref');
  const [aside, setAside] = useState('');

  /*
    Which run of the effect owns the loop. Under StrictMode the effect runs
    twice, and an `alive` boolean cannot express "this timer belongs to the
    first run" — the second run sets it back to true, the first run's
    in-flight promise then schedules a timer the second cleanup cannot reach,
    and the rate limit arrives twice as fast.
  */
  const generation = useRef(0);

  useEffect(() => {
    if (!txRef) return undefined;

    generation.current += 1;
    const mine = generation.current;
    const isMine = () => generation.current === mine;

    let attempts = 0;
    let timer = null;

    const ask = async () => {
      try {
        const { status } = await billingApi.confirm(txRef);
        if (!isMine()) return;

        if (status === 'granted' || status === 'already-granted') {
          try {
            sessionStorage.removeItem(PENDING_REF_KEY);
          } catch {
            /* nothing to clean up */
          }
          // Settled, so it must not steer the next purchase's return.
          rememberBookPurchase(null);
          setState('done');
          return;
        }

        if (status === 'rejected') {
          setState('rejected');
          return;
        }

        attempts += 1;
        if (attempts >= POLL_ATTEMPTS) {
          setState('slow');
          return;
        }
        timer = setTimeout(ask, POLL_INTERVAL_MS);
      } catch (err) {
        if (!isMine()) return;
        /*
          We could not ask — which is not a failed payment and must never be
          shown as one. The money may well have moved; reconciliation settles
          it either way. The server's words go in `aside`, under the
          reassurance rather than instead of it.
        */
        setAside(err?.response?.data?.message || '');
        setState('slow');
      }
    };

    ask();

    return () => {
      generation.current += 1; // disowns this run
      if (timer) clearTimeout(timer);
    };
  }, [txRef]);

  const named = book?.title ? `“${book.title}”` : 'this book';

  const views = {
    noref: {
      Icon: FiAlertCircle,
      tone: 'text-warning',
      title: 'No payment reference',
      body: 'This page is where a book checkout returns to. There is nothing to confirm without a reference.',
    },
    checking: {
      Icon: FiClock,
      tone: 'text-brand',
      title: 'Confirming your payment',
      body: 'This usually takes a second. Please do not pay again or close this page.',
    },
    done: {
      Icon: FiCheckCircle,
      tone: 'text-success',
      title: 'The book is yours',
      body: `You have bought ${named}. It is in your library and yours to keep.`,
    },
    slow: {
      Icon: FiClock,
      tone: 'text-warning',
      title: 'Still confirming',
      body: 'Your payment is taking longer than usual to confirm. Nothing is lost — we keep checking automatically, and the book appears in your library the moment it lands. Please do not pay again.',
    },
    /*
      Deliberately does NOT say "you have not been charged". The server
      reaches this state both from a card the bank declined, where no money
      moved, and from a payment that was taken and then refused — a mismatched
      currency, a short amount — which is a refund review on our side.
      Telling that reader they were not charged, and inviting them to try
      another card, would take their money twice.
    */
    rejected: {
      Icon: FiAlertCircle,
      tone: 'text-danger',
      title: 'That payment could not be completed',
      body: 'The book has not been added to your library. If your bank shows a charge for this, do not pay again — contact support and we will sort it out.',
    },
  };

  const view = views[state] ?? views.checking;
  const { Icon } = view;

  return (
    <div className="mx-auto flex w-full max-w-md flex-col items-center gap-4 px-4 py-16 text-center">
      {/*
        A payment screen changes its mind while the reader watches, so the
        change has to be announced. Without a live region a screen-reader user
        hears "Confirming your payment" and then silence, through the whole
        poll and the verdict.
      */}
      <div role="status" aria-live="polite" className="flex flex-col items-center gap-4">
        <Icon size={44} className={view.tone} aria-hidden="true" />

        <h1 className="min-w-0 break-words text-headline_Small font-extrabold text-ink">
          {view.title}
        </h1>
        <p className="min-w-0 break-words text-body_Medium text-ink-soft">{view.body}</p>

        {state === 'slow' && aside && <p className="text-label_Medium text-ink-faint">{aside}</p>}

        {state === 'checking' && (
          <span
            className="h-6 w-6 animate-spin rounded-full border-2 border-brand/30 border-t-brand"
            aria-hidden="true"
          />
        )}
      </div>

      {state !== 'checking' && (
        <div className="flex w-full flex-col-reverse gap-2 pt-2 sm:w-auto sm:flex-row">
          {/*
            Back to the book itself, not to the shelf. Somebody whose payment
            was refused wants the one they were trying to buy, and the id has
            come out of session storage — the least trusted input on this
            screen — so its shape is checked on the way out of
            `readBookPurchase` rather than taken on faith here.
          */}
          {state === 'rejected' && book && (
            <Link
              to={`/marketplace/${encodeURIComponent(book.bookId)}`}
              className="flex h-11 items-center justify-center rounded-full border border-line px-5 text-label_Large text-ink-soft"
            >
              Back to the book
            </Link>
          )}

          <Link
            to={state === 'done' ? '/library' : '/marketplace'}
            className="flex h-11 min-w-0 max-w-full items-center justify-center truncate rounded-full px-6 text-label_Large font-semibold text-white"
            style={{ backgroundColor: 'var(--brand-500)' }}
          >
            {state === 'done' ? 'Read it now' : 'Back to the bookshop'}
          </Link>
        </div>
      )}
    </div>
  );
}
