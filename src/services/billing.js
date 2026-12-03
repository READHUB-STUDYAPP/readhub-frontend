import { apiEndpoints } from '../Util/apiEndpoints';
import axiosConfig from '../Util/axiosConfig';

/**
 * Billing, from the buyer's side — whoever the buyer is.
 *
 * Thin on purpose. The decisions that matter — what a plan grants, whether a
 * payment actually succeeded, what a subscription is worth today — are all
 * made on the server, and this file exists so screens do not each invent
 * their own URL for asking.
 *
 * Every call that touches a subscription now names its subject, because there
 * are two: a reader buying for themselves, and a community whose owner buys
 * for it. The defaults are the reader, so a screen that only ever sells to a
 * person passes nothing and reads as it always did.
 */

/**
 * A number we can actually believe, or null.
 *
 * `Number()` reads null, '' and [] all as 0, so a bare `Number.isFinite`
 * check turns a field the JSON never carried into the figure zero. An amount
 * and a commission rate both have to be able to say "we do not know" instead,
 * so the type is checked before the value is.
 */
function readNumber(value) {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

/**
 * Money, written the way a Nigerian reader expects to see it.
 *
 * Returns null when there is no readable amount, rather than falling back to
 * zero. `Number(undefined) || 0` would advertise an unpriced plan as free,
 * next to a working Choose button -- the caller must be able to tell "this
 * costs nothing" from "we do not know what this costs".
 *
 * `null` is unreadable, not zero. It is how JSON carries a missing numeric
 * field, and the guard here used to be `Number.isFinite(Number(amountMinor))`,
 * which let it through as ₦0 -- on the book review screen that rendered a
 * priceless listing as a deliberate-looking free book, and a reviewer approved
 * somebody's earnings away.
 */
export function formatMoney(amountMinor, currency = 'NGN') {
  const minor = readNumber(amountMinor);
  if (minor === null) return null;

  const major = minor / 100;
  try {
    return new Intl.NumberFormat('en-NG', {
      style: 'currency',
      currency,
      // Whole naira. A plan priced at ₦500.00 reads as fussier than it is.
      minimumFractionDigits: major % 1 === 0 ? 0 : 2,
      maximumFractionDigits: 2,
    }).format(major);
  } catch {
    // An unknown currency code should not blank the price.
    return `${currency} ${major.toLocaleString()}`;
  }
}

/**
 * Basis points as the percentage a person reads, or null when there is no
 * rate to show.
 *
 * A label and nothing else: commission is carried as an integer of basis
 * points and no amount is ever worked out from this. Null for an absent rate
 * for the same reason `formatMoney` returns it -- "ReadHub commission (0%)"
 * printed beside a commission amount tells an author they keep every naira of
 * every sale, which is a promise nobody on the server made.
 */
export function bpsToPercent(bps) {
  const value = readNumber(bps);
  return value === null ? null : value / 100;
}

/** "every month", "every 3 months" — how a renewal reads in a sentence. */
export function intervalWords(interval) {
  if (interval === 'monthly') return 'every month';
  if (interval === 'quarterly') return 'every 3 months';
  if (interval === 'yearly') return 'every year';
  return interval ?? '';
}

/**
 * Whether a string could be a community id at all.
 *
 * Not validation in any meaningful sense — only the server knows whether a
 * community exists — but a shape check is enough to keep a malformed id out of
 * a URL and out of a request. The server answers an unparseable id with a 400
 * carrying a developer's sentence, so asking it is both a wasted round trip
 * and a worse answer than "that community is not available".
 */
export function looksLikeCommunityId(value) {
  return typeof value === 'string' && /^[0-9a-fA-F]{24}$/.test(value);
}

/**
 * Where to send somebody to buy a plan for a particular subject.
 *
 * One function rather than three call sites assembling a query string, because
 * getting it wrong is silent: `/plans` without the subject sells a reader plan
 * to somebody who was refused in a community, takes their money, and changes
 * nothing they came to change. A missing or non-community subject falls back
 * to the reader page, which is the correct answer for every other refusal.
 */
export function plansPath(subject) {
  const id = subject?.subjectId;
  if (subject?.subjectType !== 'community' || !id) return '/plans';
  return `/plans?for=community&communityId=${encodeURIComponent(id)}`;
}

/** Where the subject of an open checkout is parked. */
const CHECKOUT_SUBJECT_KEY = 'rh_pendingCheckoutSubject';

/**
 * Who the checkout about to open is being bought for.
 *
 * `GET /billing/confirm` answers with a status and nothing else — deliberately,
 * since the reason a payment failed is diagnostic — so the return screen cannot
 * work out on its own whether somebody just bought a plan for themselves or for
 * a community. It is parked here rather than carried in the return URL, because
 * that URL comes back through Flutterwave and into the address bar, where
 * anybody can edit it.
 *
 * Nothing is decided from this but where to offer to go next. Written on every
 * checkout and cleared on a reader's, so a community purchase from an hour ago
 * cannot send the next reader purchase somewhere it does not belong.
 */
export function rememberCheckoutSubject(subject) {
  try {
    if (subject) sessionStorage.setItem(CHECKOUT_SUBJECT_KEY, JSON.stringify(subject));
    else sessionStorage.removeItem(CHECKOUT_SUBJECT_KEY);
  } catch {
    /* private mode, or storage is full — the journey still works, it just
       ends on the home screen */
  }
}

/**
 * The parked subject, or null. Never throws: this is a convenience, not a fact.
 *
 * The shape is checked on the way out rather than trusted. Session storage is
 * the one input here that is neither the server's nor the router's — anybody
 * can type into it — and the id read from it is about to be interpolated into
 * a path.
 */
export function readCheckoutSubject() {
  try {
    const raw = sessionStorage.getItem(CHECKOUT_SUBJECT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return null;
    if (!looksLikeCommunityId(parsed.communityId)) return null;
    return {
      communityId: parsed.communityId,
      communityName: typeof parsed.communityName === 'string' ? parsed.communityName : '',
    };
  } catch {
    return null;
  }
}

export const billingApi = {
  /**
   * Plans a given audience can buy.
   *
   * The server returns only plans that are active and finished being set up
   * at Flutterwave, so anything that comes back here is genuinely purchasable.
   *
   * The two audiences never mix. A reader plan bought by a community lifts
   * nothing the community was refused, and the reverse is just as useless, so
   * a screen asks for the one it is actually selling.
   */
  async plans(audience = 'reader') {
    const { data } = await axiosConfig.get(apiEndpoints.BILLING_PLANS, {
      params: { audience },
    });
    return Array.isArray(data) ? data : [];
  },

  /**
   * Opens a checkout and hands back where to send the browser.
   *
   * `reused` means an attempt was already in flight and this is that same
   * one — not a second charge. Worth surfacing rather than hiding: a reader
   * who clicked Pay twice should be reassured, not billed again.
   */
  async checkout({ planId, payerType = 'user', communityId } = {}) {
    const { data } = await axiosConfig.post(apiEndpoints.BILLING_CHECKOUT, {
      planId,
      payerType,
      ...(communityId ? { communityId } : {}),
    });
    return data;
  },

  /**
   * Asks the server what actually happened to a payment.
   *
   * Takes only the reference. Flutterwave appends its own `status` to the
   * return URL and that value is attacker-controlled — anyone can type
   * `?status=successful` — so the server ignores it and asks the provider
   * directly. This client does the same: it sends the reference and believes
   * the answer, not the address bar.
   */
  async confirm(txRef) {
    const { data } = await axiosConfig.get(apiEndpoints.BILLING_CONFIRM, {
      params: { tx_ref: txRef },
    });
    return data;
  },

  /**
   * A subject's subscription, entitlements and client-enforced limits.
   *
   * A community answers for any member, not only its owner: being refused a
   * reading group is something any member runs into, and "this community is at
   * its limit" is the answer they need. `canManage` — present only for a
   * community — says whether this member is the owner, and so the only one who
   * may buy or cancel.
   *
   * Somebody outside the community gets a 404. That is the server declining to
   * confirm the community exists to a stranger, the same way the rest of the
   * community API does, so a caller should read it as "not found" rather than
   * as something that went wrong.
   *
   * The answer echoes `subjectType` and `subjectId` back. A caller holding
   * more than one of these has no other way to tell them apart.
   */
  async me({ payerType = 'user', communityId } = {}) {
    const { data } = await axiosConfig.get(apiEndpoints.BILLING_ME, {
      params: { payerType, ...(communityId ? { communityId } : {}) },
    });
    return data;
  },

  /**
   * Stops the next charge. Access continues to the end of the paid period,
   * which is the whole difference between cancelling and refunding.
   */
  async cancel({ payerType = 'user', communityId } = {}) {
    const { data } = await axiosConfig.post(apiEndpoints.BILLING_CANCEL, {
      payerType,
      ...(communityId ? { communityId } : {}),
    });
    return data;
  },
};
