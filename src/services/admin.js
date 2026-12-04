import { apiEndpoints } from '../Util/apiEndpoints';
import axiosConfig from '../Util/axiosConfig';

/**
 * The admin API.
 *
 * Every one of the panel's endpoints in one place, each returning the shape the
 * screens actually use rather than the envelope it arrives in. The list
 * endpoints all answer `{ data, page, limit, total, totalPages }`, so they are
 * unwrapped the same way and a screen never has to remember which.
 *
 * There is no separate admin sign-in on the server: an admin signs in through
 * the ordinary login and `requireAdmin` gates these routes by the role held in
 * the database. `me` is what confirms it.
 */
export const adminApi = {
  /** The signed-in admin, and the check that this account really is one. */
  async me() {
    const { data } = await axiosConfig.get(apiEndpoints.ADMIN_ME);
    return data?.admin ?? null;
  },

  /** Everything the dashboard shows, in one request. */
  async overview() {
    const { data } = await axiosConfig.get(apiEndpoints.ADMIN_OVERVIEW);
    return {
      stats: data?.stats ?? {},
      weekMinutes: Array.isArray(data?.weekMinutes) ? data.weekMinutes : [],
      popularBooks: Array.isArray(data?.popularBooks) ? data.popularBooks : [],
      recentActivity: Array.isArray(data?.recentActivity) ? data.recentActivity : [],
    };
  },

  readers(params) {
    return page(apiEndpoints.ADMIN_READERS, params);
  },

  books(params) {
    return page(apiEndpoints.ADMIN_BOOKS, params);
  },

  /** Outstanding invitations to become an admin. */
  async invites() {
    const { data } = await axiosConfig.get(apiEndpoints.ADMIN_INVITES);
    return Array.isArray(data?.invites) ? data.invites : [];
  },

  /**
   * Invites someone to become an admin, at a chosen role.
   *
   * Defaults to manager rather than owner. Getting this wrong generously
   * hands somebody the ability to invite more admins and pause payments.
   */
  async invite(email, adminRole = 'manager') {
    const { data } = await axiosConfig.post(apiEndpoints.ADMIN_INVITE, { email, adminRole });
    return data;
  },

  /** Accepts an invitation. The only admin route that needs no session. */
  async acceptInvite(payload) {
    const { data } = await axiosConfig.post(apiEndpoints.ADMIN_ACCEPT_INVITE, payload);
    return data;
  },

  /**
   * Billing.
   *
   * Prices and feature gating live on the server and are set from here, so
   * changing what ReadHub sells is a thing an administrator does rather than a
   * thing that needs a deploy.
   */
  billing: {
    async overview() {
      const { data } = await axiosConfig.get(apiEndpoints.ADMIN_BILLING_OVERVIEW);
      return {
        subscriptions: data?.subscriptions ?? { active: 0, pastDue: 0, cancelling: 0 },
        pendingIntents: data?.pendingIntents ?? 0,
        needsAttention: Array.isArray(data?.needsAttention) ? data.needsAttention : [],
        ungrantedPayments: data?.ungrantedPayments ?? 0,
        uncancellableSubscriptions: data?.uncancellableSubscriptions ?? 0,
      };
    },

    /** Runs the reconciliation sweep now, for when somebody is waiting. */
    async reconcile() {
      const { data } = await axiosConfig.post(apiEndpoints.ADMIN_BILLING_RECONCILE, {});
      return data ?? {};
    },

    async plans() {
      const { data } = await axiosConfig.get(apiEndpoints.ADMIN_BILLING_PLANS);
      return Array.isArray(data) ? data : [];
    },

    async createPlan(payload) {
      const { data } = await axiosConfig.post(apiEndpoints.ADMIN_BILLING_PLANS, payload);
      return data;
    },

    async updatePlan(planId, payload) {
      const { data } = await axiosConfig.patch(
        `${apiEndpoints.ADMIN_BILLING_PLANS}/${planId}`,
        payload,
      );
      return data;
    },

    /** Finishes a plan whose half at Flutterwave never got made. */
    async retryPlanSetup(planId) {
      const { data } = await axiosConfig.post(
        `${apiEndpoints.ADMIN_BILLING_PLANS}/${planId}/retry-setup`,
        {},
      );
      return data;
    },

    /**
     * Changes what a plan costs.
     *
     * Not a PATCH, because it is not an edit: the server archives this plan
     * and returns a new one carrying the same name and entitlements at the
     * new price. A subscriber keeps the price they agreed to -- their card is
     * charged against the plan they joined, so editing an amount in place
     * would bill people something they never said yes to.
     */
    async repricePlan(planId, payload) {
      const { data } = await axiosConfig.post(
        `${apiEndpoints.ADMIN_BILLING_PLANS}/${planId}/reprice`,
        payload,
      );
      return data;
    },

    /**
     * What a year costs against paying twelve months.
     *
     * Read as basis points, because a percentage with a decimal point in it
     * is the kind of number that arrives as 0.2 when somebody meant 20.
     */
    async yearlyDiscount() {
      const { data } = await axiosConfig.get(apiEndpoints.ADMIN_BILLING_YEARLY_DISCOUNT);
      return {
        discountBps: data?.discountBps ?? 0,
        maxBps: data?.maxBps ?? 0,
        note: data?.note,
        changedAt: data?.changedAt,
      };
    },

    /**
     * Sets it, and says which yearly plans no longer match.
     *
     * The ones already on sale are not repriced by this. Each is a price
     * somebody may be paying, so bringing one into line is a decision taken
     * per plan -- `outOfStep` is the list, not a warning to dismiss.
     */
    async setYearlyDiscount(payload) {
      const { data } = await axiosConfig.patch(apiEndpoints.ADMIN_BILLING_YEARLY_DISCOUNT, payload);
      return {
        setting: data?.setting ?? null,
        outOfStep: Array.isArray(data?.outOfStep) ? data.outOfStep : [],
      };
    },

    /**
     * Sells an existing monthly tier by the year as well.
     *
     * The price is derived on the server from the monthly amount and the
     * discount in force -- never sent from here. One place for the
     * arithmetic means the saving a plans page advertises is the saving the
     * card is actually charged.
     */
    async offerYearly(planId) {
      const { data } = await axiosConfig.post(
        `${apiEndpoints.ADMIN_BILLING_PLANS}/${planId}/offer-yearly`,
        {},
      );
      return data;
    },

    /** Takes a plan off sale. Never deletes it: people are subscribed to it. */
    async archivePlan(planId) {
      const { data } = await axiosConfig.delete(`${apiEndpoints.ADMIN_BILLING_PLANS}/${planId}`);
      return data;
    },

    /**
     * Who is subscribed, not just how many.
     *
     * Paged on the server: this grows with the business, and a screen that
     * asks for every subscription stops loading on the day it matters most.
     */
    async subscriptions(params) {
      const { data } = await axiosConfig.get(apiEndpoints.ADMIN_BILLING_SUBSCRIPTIONS, { params });
      return {
        rows: Array.isArray(data?.data) ? data.data : [],
        page: data?.page ?? 1,
        total: data?.total ?? 0,
        totalPages: data?.totalPages ?? 1,
      };
    },

    async features() {
      const { data } = await axiosConfig.get(apiEndpoints.ADMIN_BILLING_FEATURES);
      return Array.isArray(data) ? data : [];
    },

    async setGate(featureKey, gated) {
      const { data } = await axiosConfig.patch(
        `${apiEndpoints.ADMIN_BILLING_FEATURES}/${encodeURIComponent(featureKey)}`,
        { gated },
      );
      return data;
    },
  },

  /**
   * The payments kill switch.
   *
   * Stops new checkouts only. Renewals already enrolled at the provider
   * continue, reconciliation keeps settling what was taken moments earlier,
   * and cancelling stays available -- the one thing worse than being unable
   * to pay is being unable to stop paying.
   */
  paymentsSwitch: {
    async get() {
      const { data } = await axiosConfig.get(apiEndpoints.ADMIN_BILLING_SWITCH);
      return { on: data?.on !== false, message: data?.message };
    },

    async set(on, message) {
      const { data } = await axiosConfig.patch(apiEndpoints.ADMIN_BILLING_SWITCH, {
        acceptingPayments: Boolean(on),
        message: message?.trim() || undefined,
      });
      return { on: data?.on !== false, message: data?.message };
    },
  },

  /**
   * The audit trail.
   *
   * Read-only, and there is nothing here to change that. No update call, no
   * delete call -- the value of the trail rests on an administrator being
   * unable to tidy it afterwards.
   */
  audit: {
    async list(params) {
      const { data } = await axiosConfig.get(apiEndpoints.ADMIN_AUDIT, { params });
      return {
        rows: Array.isArray(data?.data) ? data.data : [],
        page: data?.page ?? 1,
        total: data?.total ?? 0,
        totalPages: data?.totalPages ?? 1,
      };
    },

    async filters() {
      const { data } = await axiosConfig.get(apiEndpoints.ADMIN_AUDIT_FILTERS);
      return {
        categories: Array.isArray(data?.categories) ? data.categories : [],
        actions: Array.isArray(data?.actions) ? data.actions : [],
      };
    },

    async summary() {
      const { data } = await axiosConfig.get(apiEndpoints.ADMIN_AUDIT_SUMMARY);
      return {
        since: data?.since,
        byCategory: data?.byCategory ?? {},
        failures: data?.failures ?? 0,
        recent: Array.isArray(data?.recent) ? data.recent : [],
      };
    },
  },
};

/* ----------------------------------------------------------------- money */

/**
 * Minor units per major unit, mirroring the server's own table.
 *
 * Duplicated rather than fetched because it is a property of the currencies
 * themselves, not of our configuration -- a hundred kobo have made a naira for
 * longer than this codebase has existed. The server stays the authority for
 * what is actually charged; this is only how the number is typed and shown.
 */
const MINOR_UNITS = { NGN: 100, USD: 100, GHS: 100, KES: 100, ZAR: 100 };

export const CURRENCIES = Object.keys(MINOR_UNITS);

/** "₦1,500.00" from 150000 kobo. */
export function formatMoney(amountMinor, currency = 'NGN') {
  const per = MINOR_UNITS[currency] ?? 100;
  const major = Number(amountMinor ?? 0) / per;

  try {
    return new Intl.NumberFormat(undefined, { style: 'currency', currency }).format(major);
  } catch {
    // An unknown code should still show the number rather than nothing.
    return `${currency} ${major.toFixed(2)}`;
  }
}

/**
 * What an administrator typed, as minor units.
 *
 * Rounded, and never allowed through as a float: a price is stored as a whole
 * number of kobo, and 1500.1 naira is 150010 kobo, not 150009.99999.
 */
export function toMinorUnits(major, currency = 'NGN') {
  const per = MINOR_UNITS[currency] ?? 100;
  const value = Number(major);
  if (!Number.isFinite(value) || value <= 0) return NaN;
  return Math.round(value * per);
}

async function page(
  endpoint,
  { page = 1, limit = 20, search = '', status = 'all', sort = 'newest' } = {},
) {
  const { data } = await axiosConfig.get(endpoint, {
    params: { page, limit, search, status, sort },
  });

  return {
    rows: Array.isArray(data?.data) ? data.data : [],
    page: data?.page ?? page,
    total: data?.total ?? 0,
    totalPages: data?.totalPages ?? 1,
  };
}

/** Minutes as hours and minutes, the way the design writes them: "15h 22m". */
export function readingTime(minutes) {
  const total = Math.max(0, Math.round(Number(minutes) || 0));
  const hours = Math.floor(total / 60);
  const rest = total % 60;

  if (hours === 0) return `${rest}m`;
  return `${hours}h ${rest}m`;
}

/** "2m ago", and a date once that stops being useful. */
export function timeAgo(iso) {
  if (!iso) return 'Never';

  const minutes = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000));
  if (minutes < 1) return 'Just now';
  if (minutes < 60) return `${minutes}m ago`;

  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours}h ago`;

  const days = Math.round(hours / 24);
  if (days < 7) return `${days}d ago`;

  return new Date(iso).toLocaleDateString();
}
