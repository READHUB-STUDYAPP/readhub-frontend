import { useEffect, useSyncExternalStore } from 'react';

import { billingApi } from './billing';

/**
 * One answer about the reader's plan, shared by everything that asks for it.
 *
 * The plan badge is meant to sit beside the reader's name wherever their name
 * appears. A badge that fetched its own data would mean six badges on a
 * screen are six `GET /billing/me`, and that is the entire reason this module
 * exists: the first caller starts the request, everybody who mounts while it
 * is in flight waits on that same promise, and the answer is then held for
 * the rest of the session.
 *
 * A plain module with a listener set rather than a context or a store
 * library. The app carries no state library and is not growing one for this,
 * and a provider would have to be threaded around the admin shell and the
 * auth screens, neither of which has any use for billing.
 *
 * `billingApi.me()` is deliberately left uncached underneath. The plans page
 * is about to take somebody's money and is entitled to a fresh read; this
 * layer is for the decorative and advisory callers, which are the ones that
 * multiply.
 */

/* ----------------------------------------------------------------- state */

/**
 * Three states, not a boolean.
 *
 * "Asked, and the reader has no plan" and "could not ask" look identical in a
 * boolean, and conflating them gets both of this module's consumers wrong:
 * an upgrade prompt aimed at somebody who already pays is an insult with a
 * button, and a badge naming a plan we could not confirm is a lie. So
 * `known` carries whether we were actually told.
 */
const NOTHING_KNOWN = {
  subscription: { loading: true, known: false, value: null },
  /** 'unknown' | 'some' | 'none' — whether there is anything on sale at all. */
  plans: { loading: true, standing: 'unknown' },
};

let state = NOTHING_KNOWN;
let sessionOfState = null;
let summaryRequest = null;
let plansRequest = null;

const listeners = new Set();

/**
 * Which session an answer belongs to.
 *
 * Signing out here is a client-side navigation — `localStorage.clear()` and
 * `navigate('/login')`, with no page load — so module state survives it. A
 * cache that did not notice would show the next person to sign in on this tab
 * the previous reader's plan name next to their own face. The access token is
 * the cheapest honest marker of "this is somebody else now".
 */
function sessionKey() {
  try {
    return localStorage.getItem('token') ?? '';
  } catch {
    // Storage blocked. Everything then shares one bucket, which is no worse
    // than having no cache at all.
    return '';
  }
}

function publish(next) {
  state = { ...state, ...next };
  for (const listener of listeners) listener();
}

/** Throws the cache away when the signed-in reader has changed. */
function syncSession() {
  const key = sessionKey();
  if (key === sessionOfState) return;

  sessionOfState = key;
  summaryRequest = null;
  plansRequest = null;
  publish(NOTHING_KNOWN);
}

/* --------------------------------------------------------------- loading */

function ensureSummary() {
  syncSession();
  if (summaryRequest) return summaryRequest;

  publish({ subscription: { loading: true, known: false, value: null } });

  summaryRequest = billingApi
    .me()
    .then((data) => {
      publish({
        subscription: { loading: false, known: true, value: data?.subscription ?? null },
      });
    })
    .catch(() => {
      /*
        A failed ask is not cached, unlike a successful one.

        The fan-out this module exists to stop is six badges mounting at once,
        and that is already handled: they all wait on the one promise above
        while it is in flight. Holding on to the failure as well would mean a
        single blip — a dropped request as the reader opened the app — hides
        their plan for the whole session, which is a worse trade than one more
        request on the next screen they open.
      */
      summaryRequest = null;
      publish({ subscription: { loading: false, known: false, value: null } });
    });

  return summaryRequest;
}

function ensurePlans() {
  syncSession();
  if (plansRequest) return plansRequest;

  publish({ plans: { loading: true, standing: 'unknown' } });

  plansRequest = billingApi
    .plans('reader')
    .then((list) => {
      publish({ plans: { loading: false, standing: list.length > 0 ? 'some' : 'none' } });
    })
    .catch(() => {
      // Same reasoning as above: silence now, but another screen may ask.
      plansRequest = null;
      publish({ plans: { loading: false, standing: 'unknown' } });
    });

  return plansRequest;
}

/**
 * Asks again, and tells every mounted consumer.
 *
 * Called when something has just changed the answer — a payment confirmed, a
 * subscription cancelled. Without it the reader lands back on the home screen
 * after paying and is still being offered the plan they have just bought.
 */
export function refreshBillingSummary() {
  sessionOfState = sessionKey();
  summaryRequest = null;
  plansRequest = null;
  publish(NOTHING_KNOWN);
  return Promise.all([ensureSummary(), ensurePlans()]);
}

/* ----------------------------------------------------------------- hooks */

function subscribe(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function getSnapshot() {
  return state;
}

/**
 * The reader's own subscription: `{ loading, known, value }`.
 *
 * `value` is the `subscription` object the server sends, so it is either
 * `{ subscribed: false, standing }` or the full live plan.
 */
export function useBillingSummary() {
  const snapshot = useSyncExternalStore(subscribe, getSnapshot);

  useEffect(() => {
    void ensureSummary();
  }, []);

  return snapshot.subscription;
}

/**
 * Whether there is anything to sell: `{ loading, standing }`, where standing
 * is 'unknown' | 'some' | 'none'.
 *
 * `loading` is separate from the standing on purpose. A caller that waits on
 * 'unknown' would wait forever when the plans call fails, and a caller that
 * treats 'unknown' as 'none' while the call is still in flight flashes its
 * content away a moment after painting it.
 */
export function usePlansOnSale() {
  const snapshot = useSyncExternalStore(subscribe, getSnapshot);

  useEffect(() => {
    void ensurePlans();
  }, []);

  return snapshot.plans;
}

/**
 * Whether it is fair to offer this reader an upgrade.
 *
 * Both halves have to be a definite yes. Unknown is treated as "do not ask":
 * a nudge shown to somebody who is already paying reads as though we have not
 * noticed their money, and a nudge pointing at a plans page with nothing on
 * it is a dead end.
 */
export function useCanOfferUpgrade() {
  const subscription = useBillingSummary();
  const plans = usePlansOnSale();

  return subscription.known && !subscription.value?.subscribed && plans.standing === 'some';
}
