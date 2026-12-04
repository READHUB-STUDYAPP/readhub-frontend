const apiOrigin = import.meta.env.VITE_API_BASE_URL || 'http://localhost:5000';

export const baseURL = `${apiOrigin.replace(/\/$/, '')}/api/`;

export const apiEndpoints = {
  LOGIN: 'auth/login',
  ADMIN_ME: 'admin/me',
  ADMIN_OVERVIEW: 'admin/overview',
  ADMIN_READERS: 'admin/readers',
  ADMIN_BOOKS: 'admin/books',
  ADMIN_INVITES: 'admin/invites',
  ADMIN_INVITE: 'admin/invite',
  ADMIN_ACCEPT_INVITE: 'admin/invite/accept',

  // Billing. Plans and feature gating are set here and nowhere else: a price
  // typed into a config file is a price nobody can change without a deploy.
  ADMIN_BILLING_OVERVIEW: 'admin/billing/overview',
  ADMIN_BILLING_RECONCILE: 'admin/billing/reconcile',
  ADMIN_BILLING_PLANS: 'admin/billing/plans',
  ADMIN_BILLING_FEATURES: 'admin/billing/features',
  // What a year costs against twelve months. One setting, applied when a
  // yearly plan is derived and frozen onto it, so changing it later never
  // silently reprices what somebody is already paying.
  ADMIN_BILLING_YEARLY_DISCOUNT: 'admin/billing/yearly-discount',

  // The audit trail. Read-only by design: there is no edit or delete
  // endpoint, because a log an administrator can tidy proves nothing.
  ADMIN_AUDIT: 'admin/audit',
  ADMIN_AUDIT_FILTERS: 'admin/audit/filters',
  ADMIN_AUDIT_SUMMARY: 'admin/audit/summary',
  ADMIN_BILLING_SWITCH: 'admin/billing/switch',
  ADMIN_BILLING_SUBSCRIPTIONS: 'admin/billing/subscriptions',

  /*
    Billing, from the reader's side.

    Separate from the ADMIN_BILLING_* block above and deliberately so: those
    set prices and gating, these spend a reader's own money. Nothing here
    needs an administrator, and nothing above should ever be called from a
    reader-facing screen.
  */
  BILLING_PLANS: 'billing/plans',
  BILLING_CHECKOUT: 'billing/checkout',
  // Where the browser lands back from Flutterwave. The query string it
  // arrives with is ignored; the server asks the provider what really
  // happened, because anyone can open that URL with status=successful.
  BILLING_CONFIRM: 'billing/confirm',
  BILLING_ME: 'billing/me',
  BILLING_CANCEL: 'billing/cancel',

  /*
    Authors.

    The identity routes deal in object keys, never URLs: `AUTHOR_KYC_UPLOAD`
    hands back a short-lived presigned PUT the browser writes the document to
    directly, so the file never passes through our server, and the key it
    returns is meaningless without credentials.
  */
  AUTHOR_ME: 'authors/me',
  AUTHOR_KYC: 'authors/me/kyc',
  AUTHOR_KYC_UPLOAD: 'authors/me/kyc/upload',

  /*
    What a price leaves the author, worked out by the server.

    Deliberately a round trip rather than arithmetic in the pricing screen.
    The split is one half of a deal with the author, so the figure they agree
    to has to be the figure the server produced -- a copy of the rule in the
    browser drifts from it the first time the rate changes, and the author is
    then reading a promise nobody made.
  */
  AUTHOR_PRICING: 'authors/me/pricing',
  AUTHOR_BOOKS: 'authors/me/books',

  /*
    The author's money.

    `AUTHOR_WALLET` is a summary the server works out from the sales every
    time it is asked; no balance is stored anywhere, and none is kept here.
    `AUTHOR_EARNINGS` is the statement those figures come from, carrying the
    commission frozen at each sale rather than today's rate.

    Both answer 403 to an author whose profile is not verified and 404 to
    somebody who has no profile at all — two different sentences, so a screen
    has to tell them apart rather than show one apology for both.
  */
  AUTHOR_WALLET: 'authors/me/wallet',
  AUTHOR_EARNINGS: 'authors/me/earnings',
  AUTHOR_WITHDRAWALS: 'authors/me/withdrawals',
  // Withdrawing a request, never deleting it: the row stays, as the record of
  // what was asked for and what became of it.
  authorWithdrawalCancel: (withdrawalId) => `authors/me/withdrawals/${withdrawalId}/cancel`,

  /*
    What a reader may see of a book, and what they may say about it.

    Under `authors/` rather than `marketplace/` because a review is about the
    book itself, not about it being for sale: the same two routes serve a
    listing in the shop and a book that was never listed at all.
  */
  bookReviews: (bookId) => `authors/books/${bookId}/reviews`,

  /*
    The shop.

    Separate from the AUTHOR_* block above, which is somebody putting a book
    up for sale, and from the ADMIN_BOOK_LISTINGS queue, which is somebody
    deciding whether it may be. Everything under here has already survived
    both: a listing a reader can reach is one an administrator approved and
    which is still on sale.
  */
  MARKETPLACE_BOOKS: 'marketplace/books',
  marketplaceBook: (bookId) => `marketplace/books/${bookId}`,
  marketplaceCheckout: (bookId) => `marketplace/books/${bookId}/checkout`,

  // Reviewing them. Opening a document is its own audited request.
  ADMIN_AUTHOR_KYC: 'admin/authors/kyc',

  /*
    The listing queue. Separate from ADMIN_BOOKS above, which is the library
    as a whole: this one is only books waiting on, or already given, a human
    decision about going on sale.
  */
  ADMIN_BOOK_LISTINGS: 'admin/books/listings',
  REGISTER: 'auth/register',
  REFRESH_TOKEN: 'auth/refresh',
  LOGOUT: 'auth/logout',
  GOOGLE_AUTH: 'auth/google',
  FORGOT_PASSWORD: 'auth/forget-password',
  PASSWORD_TOKEN_VERIFICATION: 'auth/password-token-verification',
  RESET_PASSWORD: 'auth/reset-password',
  USER_PROFILE: '/profile/',
  DELETE_PROFILE: '/profile/delete',
  UPDATE_PROFILE: '/profile/update',
  CLOUDINARY_SIGNATURE: '/cloudinary-signature/image',
  NOTES: 'notes',
  NOTES_BY_ID: 'notes/:id',
  USER_STATS: 'stats',
  BOOK_STATS: 'book/stats',
  BOOK_START_READING: 'book/start',
  BOOK_END_READING: 'book/end',
  BOOK_GOAL: 'book/goal',
  BOOKS: 'book',
  BOOK_BY_ID: 'book',
  BOOK_UPLOAD: 'book/upload',
  // A presigned PUT for the manuscript itself, mirroring the image one above.
  BOOK_FILE_SIGNATURE: '/cloudinary-signature/pdf',

  // Reading groups. Any reader can create one; joining is done by presenting
  // a code, which is what makes being visible to a group a choice.
  GROUPS: 'groups',
  GROUPS_JOIN: 'groups/join',

  // Sharing a book to Explore, and taking a copy of somebody else's.
  // The book id goes in the path, so these are built rather than constant.
  DISCOVER_TRENDING: 'discover/trending',
  DISCOVER_RECOMMENDED: 'discover/recommended',
  discoverAdd: (bookId) => `discover/${bookId}/add`,
  discoverVisibility: (bookId) => `discover/${bookId}/visibility`,

  // Groups. The id and the sub-resource go in the path.
  groupById: (groupId) => `groups/${groupId}`,
  groupLeave: (groupId) => `groups/${groupId}/members/me`,
  groupVisibility: (groupId) => `groups/${groupId}/visibility`,
  groupBooks: (groupId) => `groups/${groupId}/books`,
  groupBook: (groupId, bookId) => `groups/${groupId}/books/${bookId}`,
  groupSchedule: (groupId) => `groups/${groupId}/schedule`,
  groupProgress: (groupId) => `groups/${groupId}/progress`,
  groupMessages: (groupId) => `groups/${groupId}/messages`,
  groupMessage: (groupId, messageId) => `groups/${groupId}/messages/${messageId}`,

  BOOK_CONTENT: 'book/:bookId/content',
};
