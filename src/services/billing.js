import { apiEndpoints } from '../Util/apiEndpoints';
import axiosConfig from '../Util/axiosConfig';

/**
 * Billing, from the reader's side.
 *
 * Thin on purpose. The decisions that matter — what a plan grants, whether a
 * payment actually succeeded, what a subscription is worth today — are all
 * made on the server, and this file exists so screens do not each invent
 * their own URL for asking.
 */

/**
 * Money, written the way a Nigerian reader expects to see it.
 *
 * Returns null when there is no readable amount, rather than falling back to
 * zero. `Number(undefined) || 0` would advertise an unpriced plan as free,
 * next to a working Choose button -- the caller must be able to tell "this
 * costs nothing" from "we do not know what this costs".
 */
export function formatMoney(amountMinor, currency = 'NGN') {
  const minor = Number(amountMinor);
  if (!Number.isFinite(minor)) return null;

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

/** "every month", "every 3 months" — how a renewal reads in a sentence. */
export function intervalWords(interval) {
  if (interval === 'monthly') return 'every month';
  if (interval === 'quarterly') return 'every 3 months';
  if (interval === 'yearly') return 'every year';
  return interval ?? '';
}

export const billingApi = {
  /**
   * Plans a reader can buy.
   *
   * The server returns only plans that are active and finished being set up
   * at Flutterwave, so anything that comes back here is genuinely purchasable.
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

  /** The caller's subscription, entitlements and client-enforced limits. */
  async me() {
    const { data } = await axiosConfig.get(apiEndpoints.BILLING_ME);
    return data;
  },

  /**
   * Stops the next charge. Access continues to the end of the paid period,
   * which is the whole difference between cancelling and refunding.
   */
  async cancel() {
    const { data } = await axiosConfig.post(apiEndpoints.BILLING_CANCEL, {});
    return data;
  },
};
