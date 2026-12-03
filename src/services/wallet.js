import { apiEndpoints } from '../Util/apiEndpoints';
import axiosConfig from '../Util/axiosConfig';

/**
 * An author's earnings, and asking for them.
 *
 * Nothing in this file works out what anybody is owed. The server recomputes
 * the whole summary from the sales every time it is asked — it stores no
 * balance, deliberately, because a stored one drifts from the rows underneath
 * it and the first anyone knows is an author saying the figure is wrong. A
 * copy of that sum in the browser would be a third version of the truth, and
 * the one the author actually reads.
 *
 * So every figure crossing this boundary is an integer of minor units with a
 * currency beside it, and the screens render it with `formatMoney`. There is
 * no arithmetic here and none belongs here.
 */

/**
 * How many sales a page of the statement holds.
 *
 * The server caps `limit` at 50. Twenty is a long scroll on a phone and still
 * short enough that Show more is a deliberate act rather than the only way to
 * see a second sale.
 */
export const STATEMENT_PAGE_SIZE = 20;

/**
 * Which refusals are about the author rather than about the request.
 *
 * The wallet routes answer 403 when a profile exists but is not verified and
 * 404 when there is no profile at all. They are different situations with
 * different next steps — finish setting up, or wait for a decision — and a
 * screen that collapsed them into "something went wrong" would send somebody
 * to refresh a page that is never going to load for them.
 */
export function walletGate(error) {
  const status = error?.response?.status;
  if (status === 403) return 'unverified';
  if (status === 404) return 'no-profile';
  return null;
}

/**
 * What a withdrawal's status means to the author it belongs to.
 *
 * `failed` is the one worth reading twice. It does NOT mean the money came
 * back: it means a transfer was attempted and nobody yet knows whether it
 * landed. The server keeps the hold on the balance for exactly that reason —
 * a bank's screen timing out is not evidence that the money stayed — and the
 * state is not terminal, because somebody has to read a statement and say
 * which it was. Worded as a refund, an author would ask for the same money a
 * second time, and that is precisely the double payment the hold exists to
 * prevent.
 *
 * `rejected` is the only status that gives the balance back, and it is only
 * reachable from a state where no transfer was attempted or where a person
 * has confirmed none landed.
 */
/**
 * What the server writes when an author cancels their own request.
 *
 * Cancelling and being refused are the same status underneath -- both unset
 * the hold and both read `rejected` -- so the note is the only thing that
 * tells them apart. Matched here rather than branched on at each call site,
 * because it is one fact about the server and it should be stated once.
 */
const CANCELLED_BY_AUTHOR = 'Cancelled by the author';

export function withdrawalMeaning(status, note) {
  switch (status) {
    case 'requested':
      return {
        label: 'Waiting',
        tone: 'waiting',
        detail:
          'Nobody has acted on this yet, so you can still cancel it and ask for a different amount.',
      };
    case 'approved':
      return {
        label: 'Approved',
        tone: 'waiting',
        detail:
          'Approved, and the transfer is being made by hand. It can no longer be cancelled here.',
      };
    case 'paid':
      return {
        label: 'Paid',
        tone: 'good',
        detail: 'The transfer has been made to the account you gave.',
      };
    case 'rejected':
      /*
        An author's own cancellation came back as a red "Turned down" -- the
        platform appearing to refuse them for something they did themselves.
        The note was underneath and recoverable, but the badge is what the
        eye lands on, and it said the wrong thing first.
      */
      if (note === CANCELLED_BY_AUTHOR) {
        return {
          label: 'Cancelled',
          tone: 'neutral',
          detail: 'You cancelled this one, and the amount is back in what you can withdraw.',
        };
      }
      return {
        label: 'Turned down',
        tone: 'bad',
        detail: 'This one was not paid, and the amount is back in what you can withdraw.',
      };
    case 'failed':
      return {
        label: 'Unresolved',
        tone: 'warn',
        detail:
          'A transfer was attempted and we do not yet know whether it reached you. This is not money back in your wallet — it is still held against this request while somebody checks with the bank. You will be told either way, and nothing here is lost.',
      };
    default:
      return { label: status ?? 'Unknown', tone: 'waiting', detail: '' };
  }
}

/** Only the author's own request, and only before anyone has acted on it. */
export function canCancel(request) {
  return request?.status === 'requested' && Boolean(request?._id);
}

export const walletApi = {
  /**
   * The whole picture: earned, clearing, disputed, withdrawable, and whatever
   * is already open.
   *
   * Asked for as one answer rather than assembled from several, because the
   * parts have to agree with each other. A balance fetched a second apart
   * from the request holding it is a screen offering somebody money that is
   * already spoken for.
   */
  async summary() {
    const { data } = await axiosConfig.get(apiEndpoints.AUTHOR_WALLET);
    return data;
  },

  /**
   * The sales behind the figure.
   *
   * `reversed` is the server's own word for a sale the wallet will not pay
   * for. It is carried through untouched: the statement and the balance
   * disagreeing with nothing on screen joining them is the exact complaint
   * this field was added to answer.
   */
  async earnings({ skip = 0, limit = STATEMENT_PAGE_SIZE } = {}) {
    const { data } = await axiosConfig.get(apiEndpoints.AUTHOR_EARNINGS, {
      params: { skip, limit },
    });
    return {
      sales: Array.isArray(data?.sales) ? data.sales : [],
      total: typeof data?.total === 'number' ? data.total : null,
    };
  },

  /**
   * Files a request. Moves no money.
   *
   * The amount is checked again on the server against what has actually
   * cleared, so what is sent here is a proposal rather than a figure this
   * client has decided is payable.
   */
  async requestWithdrawal({ amountMinor, bankName, accountNumber, accountName }) {
    const { data } = await axiosConfig.post(apiEndpoints.AUTHOR_WITHDRAWALS, {
      amountMinor,
      bankName,
      accountNumber,
      accountName,
    });
    return data;
  },

  /** Takes a request back, while it is still nobody else's. */
  async cancelWithdrawal(withdrawalId) {
    const { data } = await axiosConfig.post(apiEndpoints.authorWithdrawalCancel(withdrawalId));
    return data;
  },
};
