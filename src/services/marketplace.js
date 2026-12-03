import { apiEndpoints } from '../Util/apiEndpoints';
import axiosConfig from '../Util/axiosConfig';
import { rememberCheckoutSubject } from './billing';

/**
 * The shop, from the reader's side.
 *
 * The other half of `services/listings.js`: that file is an author putting a
 * book up for sale and an administrator deciding whether it may be, this one
 * is a reader browsing what survived that decision and paying for it.
 *
 * It holds no prices and works none out. A listing arrives as `priceMinor`
 * with its `currency` beside it and is rendered with `formatMoney` from the
 * billing service; nothing here multiplies, discounts or totals anything,
 * for the same reason the author's pricing screen asks the server what a
 * price leaves them instead of doing the arithmetic.
 */

/**
 * How many listings an ask brings back.
 *
 * The server caps `limit` at 50 and the grid is at most four across, so this
 * is three full rows on a desktop and a long scroll on a phone — enough that
 * Show more is a deliberate act rather than the only way to see a second
 * book.
 */
export const PAGE_SIZE = 20;

/**
 * Where a book purchase being paid for is parked.
 *
 * Deliberately NOT the key `services/billing` uses for a plan. The two
 * journeys come back through the same provider and the return screen has to
 * be able to tell them apart; sharing a key would mean the one that wrote it
 * last decides what the reader is told they just bought.
 */
const BOOK_SUBJECT_KEY = 'rh_pendingBookPurchase';

/**
 * Whether a string could be a book id at all.
 *
 * The same shape check `looksLikeCommunityId` makes, and for the same reason:
 * an id that is not an id is a broken link rather than a question worth
 * asking, and it is about to be interpolated into a path.
 */
export function looksLikeBookId(value) {
  return typeof value === 'string' && /^[0-9a-fA-F]{24}$/.test(value);
}

/**
 * Which book the checkout about to open is for.
 *
 * Parked rather than carried in the return URL, because that URL comes back
 * through Flutterwave and into the address bar where anybody can edit it.
 * Nothing is decided from this but what the reader is told they bought and
 * where they are offered to go next.
 */
export function rememberBookPurchase(book) {
  try {
    if (!book) {
      sessionStorage.removeItem(BOOK_SUBJECT_KEY);
      return;
    }
    sessionStorage.setItem(
      BOOK_SUBJECT_KEY,
      JSON.stringify({ bookId: String(book.bookId ?? ''), title: String(book.title ?? '') }),
    );
  } catch {
    /* private mode, or storage is full — the purchase still works, the
       return screen just has less to say about it */
  }
}

/** The parked book, or null. Never throws: this is a convenience, not a fact. */
export function readBookPurchase() {
  try {
    const raw = sessionStorage.getItem(BOOK_SUBJECT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return null;
    // Session storage is the one input here that is neither the server's nor
    // the router's, and the id is about to go into a path.
    if (!looksLikeBookId(parsed.bookId)) return null;
    return {
      bookId: parsed.bookId,
      title: typeof parsed.title === 'string' ? parsed.title : '',
    };
  } catch {
    return null;
  }
}

/**
 * The only door out of the shop to a payment page.
 *
 * `Plans.jsx` has one of these and the comment on it is worth reading: the
 * confirmation endpoint answers with a status and nothing else, so the return
 * screen learns what was being bought from what is parked on the way out and
 * from nothing else. One door means nothing can leave through it unlabelled.
 *
 * This one also clears the plan subject, which is the part that cannot be
 * left to chance. A reader who looked at community plans this morning and
 * buys a book this afternoon would otherwise come back to a screen naming
 * that community and announcing its locked reading groups are open — an
 * owner who then finds they are still refused has every reason to pay again.
 */
export function leaveForBookPayment(link, book) {
  rememberBookPurchase(book);
  rememberCheckoutSubject(null);
  // Assigning `href` pushes, so Back from Flutterwave returns to the book
  // rather than skipping the page entirely.
  window.location.href = link;
}

export const marketplaceApi = {
  /**
   * Approved, on-sale listings.
   *
   * `total` comes back beside the page so a storefront can say how much is
   * left rather than offering Show more into nothing. Both are read
   * defensively: a shop that renders a crash because a field arrived as null
   * is worse than one that shows an empty shelf.
   */
  async books({ q, genre, skip = 0, limit = PAGE_SIZE, signal } = {}) {
    const { data } = await axiosConfig.get(apiEndpoints.MARKETPLACE_BOOKS, {
      params: {
        ...(q ? { q } : {}),
        ...(genre ? { genre } : {}),
        skip,
        limit,
      },
      signal,
    });
    return {
      books: Array.isArray(data?.books) ? data.books : [],
      total: Number.isFinite(data?.total) ? data.total : 0,
    };
  },

  /**
   * One listing.
   *
   * A 404 here is not only "no such book": the server answers the same way
   * for a book that exists but was never approved, or was withdrawn. That is
   * deliberate, and the page treats all three as one answer rather than
   * confirming to a stranger that an unapproved manuscript exists.
   */
  async book(bookId, { signal } = {}) {
    const { data } = await axiosConfig.get(apiEndpoints.marketplaceBook(bookId), { signal });
    return data;
  },

  /**
   * Opens a checkout for a book and hands back where to send the browser.
   *
   * Three answers matter and none of them is a failure. `reused` means an
   * attempt was already open and this is that same one, not a second charge.
   * A 409 means the reader already owns it. A 503 means payments are switched
   * off and nothing was attempted. The caller is left to tell them apart —
   * they are three different things to say, not one error.
   */
  async checkout(bookId) {
    const { data } = await axiosConfig.post(apiEndpoints.marketplaceCheckout(bookId));
    return data;
  },

  /** A book's reviews, with the running average the server keeps. */
  async reviews(bookId, { signal } = {}) {
    const { data } = await axiosConfig.get(apiEndpoints.bookReviews(bookId), { signal });
    return {
      reviews: Array.isArray(data?.reviews) ? data.reviews : [],
      average: typeof data?.average === 'number' ? data.average : null,
      count: Number.isFinite(data?.count) ? data.count : 0,
    };
  },

  /** Leaves or changes this reader's review. One per reader per book. */
  async saveReview(bookId, { rating, body }) {
    const { data } = await axiosConfig.put(apiEndpoints.bookReviews(bookId), { rating, body });
    return data;
  },
};

/**
 * A rating as a reader reads it, or null when nobody has rated the book.
 *
 * Null rather than zero, for the reason `formatMoney` returns null for an
 * unreadable price: "0.0" under a book nobody has reviewed reads as a verdict
 * on it, and an unrated book is not a badly rated one.
 */
export function ratingLabel(average) {
  if (typeof average !== 'number' || !Number.isFinite(average)) return null;
  return average.toFixed(1);
}

/** "12 ratings", "1 rating", or null when there are none to count. */
export function ratingCountLabel(count) {
  const value = Number(count);
  if (!Number.isFinite(value) || value <= 0) return null;
  return `${value} ${value === 1 ? 'rating' : 'ratings'}`;
}
