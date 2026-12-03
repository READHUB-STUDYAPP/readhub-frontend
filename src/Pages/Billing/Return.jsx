import { useEffect, useRef, useState } from 'react';
import { FiAlertCircle, FiCheckCircle, FiClock } from 'react-icons/fi';
import { useNavigate, useSearchParams } from 'react-router-dom';

import {
  billingApi,
  plansPath,
  readCheckoutSubject,
  rememberCheckoutSubject,
} from '../../services/billing';
import { refreshBillingSummary } from '../../services/billingSummary';

/**
 * Where the browser lands back from Flutterwave.
 *
 * The query string it arrives with is ignored entirely, including the
 * `status` Flutterwave appends — anyone can open this URL with
 * `?status=successful`. Only the reference is taken, and the server asks the
 * provider what really happened.
 *
 * The state that matters most is `pending`, and it is the one an impatient
 * screen gets wrong. A webhook normally settles a payment in about a second,
 * but if it does not arrive the reconciliation sweep picks it up within five
 * minutes. Telling somebody their payment failed during that window would be
 * a lie that costs us a customer — and worse, invites them to pay again. So
 * pending says "still confirming", never "failed", and the page keeps asking.
 *
 * The verdict is the same whoever paid, because the server is asked the same
 * question either way. What a community purchase changes is only where
 * somebody is offered to go afterwards: an owner who has just lifted their
 * community's ceiling wants to be back in that community, not on the home
 * screen. `/billing/confirm` answers with a status and nothing else, so that
 * is read from where the plans page parked it rather than inferred here.
 */

/**
 * The polling budget, and why it is this small.
 *
 * `/billing/confirm` sits behind a rate limiter of 12 requests per minute per
 * user. An earlier version asked 20 times in 60 seconds, so from about the
 * thirteenth ask every reply was a 429 — and the handler below then showed
 * the limiter's own "wait a minute before trying again" to somebody whose
 * payment was merely pending, telling them to retry a payment that was in
 * flight. Eight asks over 48 seconds stays well inside the budget.
 */
const POLL_INTERVAL_MS = 6000;
const POLL_ATTEMPTS = 8;

/** Where the reference is parked if the session dies mid-confirmation. */
const PENDING_REF_KEY = 'rh_pendingCheckoutRef';

export default function BillingReturn() {
  const navigate = useNavigate();
  const [params] = useSearchParams();

  /*
    The reference, from the URL or from where we parked it.

    `/billing/confirm` needs a signed-in caller. If the access token expired
    while the reader was away on Flutterwave and the refresh fails, the shared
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
    Who the payment was for, read once.

    Lazily, and held: it is cleared below when the payment lands, and a value
    re-read from storage after that would be gone just as the screen needs it
    to label the way back. Only trusted alongside a reference — on its own it
    could be left over from an earlier checkout entirely.
  */
  const [boughtFor] = useState(readCheckoutSubject);
  const community = txRef && boughtFor?.communityId ? boughtFor : null;

  const [state, setState] = useState(txRef ? 'checking' : 'noref');
  const [aside, setAside] = useState('');

  /*
    Which run of the effect owns the loop.

    Under StrictMode the effect runs twice, and an `alive` boolean alone
    cannot express "this timer belongs to the first run": the second run sets
    it back to true, the first run's in-flight promise then resolves, sees
    true, and schedules a timer the second cleanup has no reference to. Two
    poll chains, double the request rate, and the rate limit reached twice as
    fast. A generation counter settles ownership.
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
          // Settled, so it must not steer the next checkout's return.
          rememberCheckoutSubject(null);
          /*
            The cached answer is now wrong, and this is the one moment we know
            it. "Start reading" goes to the home screen, and without this the
            reader who has just paid arrives to find the same upgrade card
            offering them the plan they are holding the receipt for. Not
            awaited: the plan is active either way, and the verdict below must
            not wait on a refresh.
          */
          void refreshBillingSummary();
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
          it either way.

          The server's words go in `aside`, never in place of the body. A 429
          from the rate limiter says "wait a minute before trying again",
          which as a headline would be an instruction to retry a payment
          already in flight.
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

  const views = {
    noref: {
      Icon: FiAlertCircle,
      tone: 'text-warning',
      title: 'No payment reference',
      body: 'This page is where checkout returns to. There is nothing to confirm without a reference.',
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
      title: 'You are all set',
      /*
        A community that had lapsed had its extra reading groups locked, never
        deleted, and this is the moment that lock lifts. Said plainly, because
        an owner who paid to get them back should not have to go and check.
      */
      body: community
        ? 'This community\u2019s plan is active. Everything it includes \u2014 including any reading groups that were locked \u2014 is available now.'
        : 'Your plan is active and everything it includes is available now.',
    },
    slow: {
      Icon: FiClock,
      tone: 'text-warning',
      title: 'Still confirming',
      body: 'Your payment is taking longer than usual to confirm. Nothing is lost — we keep checking automatically, and you will be notified the moment it lands. Please do not pay again.',
    },
    /*
      Deliberately does NOT say "you have not been charged".

      The server reaches this state in two very different ways, and it does
      not tell the browser which: a card the bank declined, where no money
      moved — and a payment Flutterwave took which the server then refused to
      honour, because the currency did not match the plan or the amount was
      short. That second path logs "PAYMENT TAKEN BUT REFUSED -- refund review
      needed" on our side. Telling that reader they were not charged, and
      inviting them to try a different card, would take their money twice.
    */
    rejected: {
      Icon: FiAlertCircle,
      tone: 'text-danger',
      title: 'That payment could not be completed',
      body: 'Your plan has not started. If your bank shows a charge for this, do not pay again — contact support and we will sort it out.',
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

        <h1 className="text-headline_Small font-extrabold text-ink">{view.title}</h1>
        <p className="text-body_Medium text-ink-soft">{view.body}</p>

        {/* The server's own words, under the reassurance rather than instead of it. */}
        {state === 'slow' && aside && <p className="text-label_Medium text-ink-faint">{aside}</p>}

        {state === 'checking' && (
          <span
            className="h-6 w-6 animate-spin rounded-full border-2 border-brand/30 border-t-brand"
            aria-hidden="true"
          />
        )}
      </div>

      <div className="flex w-full flex-col-reverse gap-2 pt-2 sm:w-auto sm:flex-row">
        {/* Back to the plans that were actually being bought, not the
            reader ones. */}
        {state === 'rejected' && (
          <button
            type="button"
            onClick={() =>
              navigate(
                plansPath(
                  community ? { subjectType: 'community', subjectId: community.communityId } : null,
                ),
              )
            }
            className="h-11 rounded-full border border-line px-5 text-label_Large text-ink-soft"
          >
            Back to plans
          </button>
        )}

        {/*
          Two things a community name can break.

          The id is encoded, the way `plansPath` encodes it — it has come back
          out of session storage, which is the least trusted input on this
          screen, and its shape is checked on the way out of
          `readCheckoutSubject` rather than taken on faith here.

          And the name is kept inside the pill. A community name runs to 80
          characters; this one is 44 high and the full width of a phone, so
          without somewhere to break, "Back to <name>" takes four lines and
          spills out of the button on the screen that confirms a payment.
        */}
        {state !== 'checking' && (
          <button
            type="button"
            onClick={() =>
              navigate(
                community ? `/communities/${encodeURIComponent(community.communityId)}` : '/home',
              )
            }
            className="h-11 min-w-0 max-w-full truncate rounded-full px-6 text-label_Large font-semibold text-white"
            style={{ backgroundColor: 'var(--brand-500)' }}
          >
            {community
              ? community.communityName
                ? `Back to ${community.communityName}`
                : 'Back to the community'
              : state === 'done'
                ? 'Start reading'
                : 'Go to ReadHub'}
          </button>
        )}
      </div>
    </div>
  );
}
