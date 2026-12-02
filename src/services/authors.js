import axios from 'axios';

import { apiEndpoints } from '../Util/apiEndpoints';
import axiosConfig from '../Util/axiosConfig';

/**
 * Authors, and proving they are who they say they are.
 *
 * The identity document is the part worth reading carefully. It never passes
 * through the ReadHub API at all: the server mints a short-lived presigned PUT
 * into a private bucket, the browser writes the file straight there, and what
 * comes back is an object key. A key is not a URL — without credentials it
 * opens nothing — which is why it is safe to hold in a form and hand back on
 * submit.
 */

/** What an author may offer, and what each is called on screen. */
export const ID_TYPES = [
  { value: 'nin', label: 'National ID (NIN)' },
  { value: 'passport', label: 'International passport' },
  { value: 'drivers_licence', label: "Driver's licence" },
  { value: 'voters_card', label: "Voter's card" },
];

/** What the bucket will accept. Kept in step with the server's own list. */
export const ACCEPTED_DOCUMENT_TYPES = [
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/heic',
  'application/pdf',
];

/**
 * A ceiling the server cannot enforce. 5MB, as the setup screen promises.
 *
 * A query-presigned PUT carries no size condition — only a POST policy can —
 * so the server refuses to mint URLs pointlessly and this stops an honest
 * person uploading a 40MB scan by accident. It is a courtesy, not a control,
 * and is written down as such.
 */
export const MAX_DOCUMENT_BYTES = 5 * 1024 * 1024;

export const authorsApi = {
  /** The caller's own author profile, or null when they have none yet. */
  async me() {
    try {
      const { data } = await axiosConfig.get(apiEndpoints.AUTHOR_ME);
      return data ?? null;
    } catch (error) {
      if (error?.response?.status === 404) return null;
      throw error;
    }
  },

  /** Creates or updates the public half: pen name, bio, genres, links. */
  async saveProfile(profile) {
    const { data } = await axiosConfig.put(apiEndpoints.AUTHOR_ME, profile);
    return data;
  },

  /** Where the author stands, including why they were turned down. */
  async kycStatus() {
    const { data } = await axiosConfig.get(apiEndpoints.AUTHOR_KYC);
    return data;
  },

  /**
   * Puts the document in the private bucket and returns its key.
   *
   * The PUT goes out on a bare axios instance, deliberately. The app's own
   * client attaches a bearer token and a refresh interceptor, and sending our
   * Authorization header to the storage host would both leak it somewhere it
   * does not belong and break the presigned signature.
   */
  async uploadDocument(file, onProgress) {
    const { data } = await axiosConfig.post(apiEndpoints.AUTHOR_KYC_UPLOAD, {
      contentType: file.type,
    });

    await axios.put(data.uploadUrl, file, {
      headers: { 'Content-Type': file.type },
      withCredentials: false,
      onUploadProgress: (event) => {
        if (!onProgress || !event.total) return;
        onProgress(Math.round((event.loaded / event.total) * 100));
      },
    });

    return data.key;
  },

  /** Files the submission and joins the review queue. */
  async submitKyc({ idType, legalName, documentKey, publishedWorkUrl }) {
    const { data } = await axiosConfig.post(apiEndpoints.AUTHOR_KYC, {
      idType,
      legalName,
      documentKey,
      publishedWorkUrl,
    });
    return data;
  },
};

/** The reviewer's side. Every call here needs the `authors.verify` capability. */
export const authorReviewApi = {
  async queue({ status = 'pending', page = 1, limit = 20 } = {}) {
    const { data } = await axiosConfig.get(apiEndpoints.ADMIN_AUTHOR_KYC, {
      params: { status, page, limit },
    });
    return {
      rows: Array.isArray(data?.rows) ? data.rows : [],
      page: data?.page ?? 1,
      total: data?.total ?? 0,
      totalPages: data?.totalPages ?? 1,
    };
  },

  /**
   * Opens one document. Recorded in the audit log before the URL exists.
   *
   * The URL expires in about two minutes, and the server says so rather than
   * leaving a reviewer with a broken image after a coffee break.
   */
  async document(submissionId) {
    const { data } = await axiosConfig.get(
      `${apiEndpoints.ADMIN_AUTHOR_KYC}/${submissionId}/document`,
    );
    return data;
  },

  async decide(submissionId, { approve, reason }) {
    const { data } = await axiosConfig.post(
      `${apiEndpoints.ADMIN_AUTHOR_KYC}/${submissionId}/decision`,
      { approve, reason },
    );
    return data;
  },
};
