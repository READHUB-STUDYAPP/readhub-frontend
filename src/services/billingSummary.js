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
 *
 * It holds exactly one answer, and that answer is the signed-in reader's.
 * `GET /billing/me` now answers for a community as well, but a community's
 * standing is read where it is shown — `CommunityPlanCard` asks for it per
 * community and keeps nothing — rather than being fitted into this one slot.
 * A reader belongs to any number of communities, so one cached answer serving
 * all of them is not a cache, it is a race; and the half of it that would hurt
 * is silent, because a community's live plan read as the reader's own would
 * tell `useCanOfferUpgrade` the reader already pays and quietly switch off
 * every offer on every screen. The guard in `ensureSummary` is the belt to
 * that reasoning's braces.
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

/*
  Which attempt each slice is waiting on.

  A request that is no longer the current one must not publish. `axiosConfig`
  sets no `timeout`, so axios never gives up on its own and a hung call can
  land minutes late. Without this, a reader who paid while one was in flight
  would have the fresh "subscribed" answer overwritten by the pre-payment
  body, and because `summaryRequest` is non-null by then nothing would ever
  ask again: they would be offered the plan they are holding the receipt for
  for the rest of the session.
*/
let summaryAttempt = 0;
let plansAttempt = 0;

const listeners = new Set();

/**
 * Which reader an answer belongs to.
 *
 * Signing out here is a client-side navigation -- `localStorage.clear()` and
 * `navigate('/login')`, with no page load -- so module state survives it. A
 * cache that did not notice would show the next person to sign in on this tab
 * the previous reader's plan name next to their own face.
 *
 * It is the reader's id out of the access token, not the token itself. The
 * token is a rotating credential: `authHandling` writes a fresh one on every
 * 401 renewal, roughly every fifteen minutes, so keying on it would throw the
 * cache away and blank every mounted badge each time the *same* reader's
 * session was quietly renewed. The id inside it changes only when the person
 * does.
 */
let decodedFor = null;
let decodedId = '';

function readerKey(token) {
  // Only the payload is read, and only to compare it with itself. Nothing
  // here is a trust decision -- the server verifies the signature.
  const payload = token.split('.')[1];
  if (!payload) return token;

  try {
    const id = JSON.parse(atob(payload.replace(/-/g, '+').replace(/_/g, '/')))?.id;
    return typeof id === 'string' && id ? id : token;
  } catch {
    // Not a JWT this can read. Falling back to the whole token is the old
    // behaviour: over-eager invalidation, never a leak between readers.
    return token;
  }
}

function sessionKey() {
  let token = '';
  try {
    token = localStorage.getItem('token') ?? '';
  } catch {
    // Storage blocked. Everything then shares one bucket, which is no worse
    // than having no cache at all.
    return '';
  }

  if (!token) return '';
  if (token !== decodedFor) {
    decodedFor = token;
    decodedId = readerKey(token);
  }
  return decodedId;
}

function publish(next) {
  state = { ...state, ...next };
  for (const listener of listeners) listener();
}

/** Abandons every held answer and every request still in flight. */
function invalidate() {
  summaryRequest = null;
  plansRequest = null;
  summaryAttempt += 1;
  plansAttempt += 1;
}

/** Throws the cache away when the signed-in reader has changed. */
function syncSession() {
  const key = sessionKey();
  if (key === sessionOfState) return;

  sessionOfState = key;
  invalidate();
  publish(NOTHING_KNOWN);
}

/* --------------------------------------------------------------- loading */

function ensureSummary() {
  syncSession();
  if (summaryRequest) return summaryRequest;

  const attempt = (summaryAttempt += 1);
  publish({ subscription: { loading: true, known: false, value: null } });

  summaryRequest = billingApi
    .me()
    .then((data) => {
      if (attempt !== summaryAttempt) return;

      /*
        A guard against a future, not against a present.

        Nothing can reach this today: the only call is `billingApi.me()` with
        no arguments, which sends `payerType: 'user'`, so `subjectType` always
        comes back `'user'`. It is kept because the day somebody passes a
        subject here the failure is silent — a community's live plan read as
        the reader's own tells `useCanOfferUpgrade` the reader already pays,
        and every upgrade offer on every screen quietly goes away.

        Firing is not free either, which is the other reason to want it
        unreachable rather than merely present: it publishes `known: false`
        and drops the held request, so the next screen asks again, gets the
        same community answer, and asks again — honest about having no answer,
        and never getting one.
      */
      if (data?.subjectType && data.subjectType !== 'user') {
        summaryRequest = null;
        publish({ subscription: { loading: false, known: false, value: null } });
        return;
      }

      publish({
        subscription: { loading: false, known: true, value: data?.subscription ?? null },
      });
    })
    .catch(() => {
      if (attempt !== summaryAttempt) return;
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

  const attempt = (plansAttempt += 1);
  publish({ plans: { loading: true, standing: 'unknown' } });

  plansRequest = billingApi
    .plans('reader')
    .then((list) => {
      if (attempt !== plansAttempt) return;
      publish({ plans: { loading: false, standing: list.length > 0 ? 'some' : 'none' } });
    })
    .catch(() => {
      if (attempt !== plansAttempt) return;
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
  invalidate();
  publish(NOTHING_KNOWN);
  return Promise.all([ensureSummary(), ensurePlans()]);
}

/* ----------------------------------------------------------------- hooks */

function subscribe(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/**
 * The cache answers only for the reader it was filled for.
 *
 * `syncSession` runs inside `ensureSummary`/`ensurePlans`, which consumers
 * reach from an effect — that is, after paint. On a shared device that is one
 * frame too late: reader A signs out, reader B signs in and lands on the home
 * screen, and B's first render would read A's live snapshot and paint A's
 * plan name beside B's username before the effect noticed. Checked here
 * instead, during render, where it is in time. `NOTHING_KNOWN` is a constant,
 * so this stays a stable reference for `useSyncExternalStore`.
 */
function getSnapshot() {
  return sessionKey() === sessionOfState ? state : NOTHING_KNOWN;
}

/**
 * The reader's own subscription: `{ loading, known, value }`.
 *
 * `value` is the `subscription` object the server sends, so it is either
 * `{ subscribed: false, standing }` or the full live plan. `known` is not
 * optional for a caller to read: it is the difference between "no plan" and
 * "we could not ask", and a caller that drops it renders one as the other.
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
 *
 * Note the subject this speaks for. It asks `plans('reader')` and weighs the
 * reader's own standing, so a yes means "there is a plan this *person* can buy
 * for themselves". A limit the server weighs against a community is a
 * different subject, a different plan audience and a different buyer — only an
 * owner may commit a community to a payment — so a surface about those limits
 * asks `CommunityPlanCard` instead. Answering both from here would mean one
 * yes standing for two unrelated questions.
 */
export function useCanOfferUpgrade() {
  const subscription = useBillingSummary();
  const plans = usePlansOnSale();

  return subscription.known && !subscription.value?.subscribed && plans.standing === 'some';
}
