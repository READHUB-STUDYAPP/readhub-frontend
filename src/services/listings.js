import axios from 'axios';

import { apiEndpoints } from '../Util/apiEndpoints';
import axiosConfig from '../Util/axiosConfig';

/**
 * Putting a book on sale, and deciding whether it may be.
 *
 * Two audiences in one file because they are two ends of the same object: an
 * author submits a listing, an administrator decides it, and the shape that
 * travels between them is the book.
 *
 * The one rule this file exists to hold is that the money is never worked out
 * here. A price is carried as a whole number of minor units with its currency
 * beside it, and the split between ReadHub and the author is asked for, never
 * calculated. See `priceSplit`.
 */

/** Genres an author can file a book under. */
export const BOOK_GENRES = ['Fiction', 'Poetry', 'Education', 'Growth', 'Non-fiction', 'Self-help'];

/** Languages, as a Nigerian author would reach for them. */
export const BOOK_LANGUAGES = ['English', 'Pidgin', 'Yoruba', 'Igbo', 'Hausa', 'French'];

/** What the manuscript may be. Kept in step with the server's own list. */
export const ACCEPTED_BOOK_TYPES = [
  'application/pdf',
  'application/epub+zip',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'text/plain',
];

export const ACCEPTED_COVER_TYPES = ['image/jpeg', 'image/png', 'image/webp'];

/**
 * Naira as a person types it, into whole kobo.
 *
 * Done on the string rather than with `Math.round(Number(text) * 100)`,
 * because that route goes through a float: 3500.07 naira multiplies to
 * 350006.99999999994 and truncates to a price one kobo under what the author
 * typed. Splitting the text and padding the fraction cannot drift.
 *
 * Returns null for anything that is not a plain amount, rather than a number.
 * Coercing "3,5OO" to 35 would list somebody's book for thirty-five naira and
 * they would find out from a sale.
 */
export function nairaToMinor(input) {
  const text = String(input ?? '')
    .trim()
    .replace(/^₦/, '')
    .replace(/[\s,]/g, '');

  if (!text) return null;
  // Whole naira, or naira and at most two decimal places. Nothing else.
  if (!/^\d+(\.\d{0,2})?$/.test(text)) return null;

  const [whole, fraction = ''] = text.split('.');
  const kobo = `${fraction}00`.slice(0, 2);
  const value = Number(whole) * 100 + Number(kobo);

  return Number.isSafeInteger(value) ? value : null;
}

/** Kobo back into the text an author edits. Whole naira stay whole. */
export function minorToNaira(amountMinor) {
  const minor = Number(amountMinor);
  if (!Number.isFinite(minor)) return '';
  return minor % 100 === 0 ? String(minor / 100) : (minor / 100).toFixed(2);
}

/**
 * Puts a file in storage and hands back the URL the book will carry.
 *
 * The PUT goes out on a bare axios instance, for the same reason the identity
 * upload does: our own client attaches a bearer token and a refresh
 * interceptor, and sending an Authorization header to the storage host would
 * both leak it somewhere it does not belong and break the presigned
 * signature.
 */
async function putSignedFile(signatureEndpoint, file, onProgress) {
  const contentType = file?.type || 'application/octet-stream';
  const ext = (file?.name?.split('.').pop() || contentType.split('/')[1] || '').toLowerCase();

  const { data } = await axiosConfig.get(signatureEndpoint, { params: { ext, contentType } });
  if (!data?.uploadUrl) throw new Error('Storage did not give us anywhere to put that.');

  await axios.put(data.uploadUrl, file, {
    headers: { 'Content-Type': contentType },
    withCredentials: false,
    onUploadProgress: (event) => {
      if (!onProgress || !event.total) return;
      onProgress(Math.round((event.loaded / event.total) * 100));
    },
  });

  return data.publicUrl;
}

export const authorListingApi = {
  uploadCover(file, onProgress) {
    return putSignedFile(apiEndpoints.CLOUDINARY_SIGNATURE, file, onProgress);
  },

  uploadManuscript(file, onProgress) {
    return putSignedFile(apiEndpoints.BOOK_FILE_SIGNATURE, file, onProgress);
  },

  /**
   * Creates the book itself.
   *
   * A listing describes a book rather than creating one -- the server's
   * listing route takes a `bookId` and refuses anything else -- so the file
   * has to exist first. That is why the "add a book" step uploads a
   * manuscript as well as a cover even though the design only draws the
   * cover: without it there is no book to price.
   */
  async create({ title, coverImageUrl, fileUrl, pages }) {
    const { data } = await axiosConfig.post(apiEndpoints.BOOK_UPLOAD, {
      title,
      coverImageUrl,
      fileUrl,
      pages,
    });
    return data?.book ?? data;
  },

  /**
   * What ReadHub keeps and what the author earns, at the rate in force.
   *
   * The only way this screen learns the commission rate at all. It is asked
   * on every price change rather than fetched once and reapplied, because
   * "once and reapplied" is client-side arithmetic wearing a server's answer
   * as a hat.
   */
  async priceSplit({ priceMinor, currency = 'NGN' }, config = {}) {
    const { data } = await axiosConfig.get(apiEndpoints.AUTHOR_PRICING, {
      params: { priceMinor, currency },
      ...config,
    });
    return data;
  },

  /**
   * Submits the listing, or parks it as a draft.
   *
   * A draft is never shown to a reviewer, so "Save as draft" is genuinely a
   * way to stop for the day rather than a quieter kind of submission.
   */
  async submit({
    bookId,
    synopsis,
    genre,
    language,
    readingLevel,
    priceMinor,
    currency = 'NGN',
    draft = false,
  }) {
    const { data } = await axiosConfig.post(apiEndpoints.AUTHOR_BOOKS, {
      bookId,
      synopsis,
      genre,
      language,
      readingLevel,
      priceMinor,
      currency,
      draft,
    });
    return data;
  },
};

/** The reviewer's side. Every call needs the `books.review` capability. */
export const bookReviewApi = {
  async queue({ status = 'pending', page = 1, limit = 20 } = {}) {
    const { data } = await axiosConfig.get(apiEndpoints.ADMIN_BOOK_LISTINGS, {
      params: { status, page, limit },
    });
    return {
      rows: Array.isArray(data?.rows) ? data.rows : [],
      page: data?.page ?? 1,
      total: data?.total ?? 0,
      totalPages: data?.totalPages ?? 1,
      commissionBps: data?.commissionBps,
    };
  },

  async decide(bookId, { approve, reason }) {
    const { data } = await axiosConfig.post(
      `${apiEndpoints.ADMIN_BOOK_LISTINGS}/${bookId}/decision`,
      { approve, reason },
    );
    return data;
  },

  /** Withdraws an approved listing. Copies already in libraries are untouched. */
  async delist(bookId, { reason }) {
    const { data } = await axiosConfig.post(
      `${apiEndpoints.ADMIN_BOOK_LISTINGS}/${bookId}/delist`,
      { reason },
    );
    return data;
  },
};
