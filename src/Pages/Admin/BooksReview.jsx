import { useCallback, useEffect, useRef, useState } from 'react';
import { FiAlertTriangle, FiCheck, FiSlash, FiX } from 'react-icons/fi';

import AdminShell from '../../Components/AdminShell';
import { AdminPager } from '../../Components/AdminTable';
import { timeAgo } from '../../services/admin';
import { bpsToPercent, formatMoney } from '../../services/billing';
import { bookReviewApi } from '../../services/listings';
import { useDialog } from '../../Util/useDialog';

/**
 * Deciding whether a book may go on sale.
 *
 * The sibling of author verification, and built the same way on purpose: one
 * queue, one modal, one reason box, every decision audited on the server. A
 * reviewer who has used that screen already knows this one.
 *
 * What is different is the money. Approving here does not only publish a
 * book, it accepts a price and the share of it an author will be paid, so the
 * split is on the row and in the modal rather than left as a price the
 * reviewer has to do arithmetic on. The server sends that split -- the same
 * function the purchase path uses -- because a figure this screen worked out
 * for itself could disagree with what the author was quoted.
 *
 * Rejecting and delisting take a book off sale and do nothing else. No file is
 * removed, and no copy already in somebody's library is touched: a decision
 * about the shop is not a decision about what people already own.
 */

const STATUSES = [
  { value: 'pending', label: 'Waiting' },
  { value: 'approved', label: 'On sale' },
  { value: 'rejected', label: 'Rejected' },
  { value: 'delisted', label: 'Taken down' },
  { value: 'all', label: 'All' },
];

const STATUS_LABELS = {
  pending: 'Waiting',
  approved: 'On sale',
  rejected: 'Rejected',
  delisted: 'Taken down',
};

function ListingPill({ status }) {
  const tone =
    status === 'approved'
      ? 'bg-success/15 text-success'
      : status === 'rejected' || status === 'delisted'
        ? 'bg-danger/15 text-danger'
        : 'bg-warning/15 text-warning';

  return (
    <span
      className={`inline-flex whitespace-nowrap rounded-full px-2.5 py-1 text-label_Small font-semibold ${tone}`}
    >
      {STATUS_LABELS[status] ?? status}
    </span>
  );
}

/**
 * An amount, or a visible admission that we cannot read it.
 *
 * `formatMoney` returns null rather than zero for an unreadable amount, and
 * that distinction has to survive all the way to the screen. A listing whose
 * price did not come back must not be approved as if it were free -- that is
 * a decision about somebody's earnings taken by a rendering bug.
 */
function Money({ amountMinor, currency, className = '', deducted = false }) {
  const text = formatMoney(amountMinor, currency);

  if (text === null) {
    return (
      <span className={`inline-flex items-center gap-1 text-warning ${className}`}>
        <FiAlertTriangle size={12} aria-hidden="true" />
        Unknown
      </span>
    );
  }

  /*
    The minus belongs to the sentence, not to the number, and it is printed
    here rather than beside the component so it cannot outlive the amount: a
    bare '-' in the markup rendered an unreadable commission as "-Unknown" and
    a free book as "-₦0", neither of which is a deduction that happened. The
    author's own pricing screen already got this right, and this is the screen
    where the money decision is actually taken.
  */
  const sign = deducted && Number(amountMinor) > 0 ? '-' : '';
  return (
    <span className={className}>
      {sign}
      {text}
    </span>
  );
}

/** Price, commission, earnings — as the server split them. */
function SplitRows({ split, currency }) {
  if (!split) return null;

  // Null when the server sent no rate at all. Not 0%: see `bpsToPercent`.
  const commissionPercent = bpsToPercent(split.commissionBps);

  return (
    <dl className="flex flex-col gap-2 rounded-lg bg-surface-variant p-3">
      <div className="flex justify-between gap-3">
        <dt className="text-label_Medium text-ink-soft">Book price</dt>
        <dd className="text-label_Medium font-semibold text-ink">
          <Money amountMinor={split.priceMinor} currency={currency} />
        </dd>
      </div>
      <div className="flex justify-between gap-3">
        <dt className="text-label_Medium text-ink-soft">
          ReadHub commission
          {/* Basis points spelled out: 750 bps is not a unit anybody reads at
              a glance, and the reviewer is approving its effect. */}
          {commissionPercent !== null && (
            <span className="text-ink-faint"> ({commissionPercent}%)</span>
          )}
        </dt>
        <dd className="text-label_Medium text-ink">
          <Money amountMinor={split.commissionMinor} currency={currency} deducted />
        </dd>
      </div>
      <div className="flex justify-between gap-3 border-t border-line pt-2">
        <dt className="text-label_Medium text-ink-soft">Author earns per sale</dt>
        <dd className="text-label_Medium font-semibold text-success">
          <Money amountMinor={split.authorEarningsMinor} currency={currency} />
        </dd>
      </div>
    </dl>
  );
}

export default function BooksReview() {
  const [status, setStatus] = useState('pending');
  const [page, setPage] = useState(1);
  const [queue, setQueue] = useState({ rows: [], page: 1, total: 0, totalPages: 1 });
  const [loading, setLoading] = useState(true);
  const [listError, setListError] = useState('');

  const [open, setOpen] = useState(null);
  const [reason, setReason] = useState('');
  const [deciding, setDeciding] = useState('');
  /*
    Mirrored in a ref so `close` can stay a stable callback. `useDialog` tears
    its effect down and runs it again whenever the close handler's identity
    changes, which mid-dialog would re-read `document.activeElement` and lose
    the element focus is supposed to return to.
  */
  const decidingRef = useRef('');
  const beginDeciding = (kind) => {
    decidingRef.current = kind;
    setDeciding(kind);
  };
  /*
    The modal's own error line, kept apart from the list's.

    Same reason as the verification screen: the list's error sits in the page
    body, behind a `fixed inset-0` backdrop, so a reviewer who pressed Reject
    with an empty reason box would watch nothing at all happen.
  */
  const [modalError, setModalError] = useState('');

  const close = useCallback(() => {
    /*
      Not while a decision is in flight -- not by the backdrop and not by
      Escape. A modal dismissed mid-request looks exactly like one that closed
      on success, so a reviewer whose Approve then came back 500 would see the
      dialog go, see the row still saying "Waiting", read that as a stale list
      and walk away believing the book is on sale. The failure has to land
      somewhere they are still looking.
    */
    if (decidingRef.current) return;
    setOpen(null);
    setReason('');
    setModalError('');
  }, []);

  const dialogRef = useDialog(Boolean(open), close);

  /*
    Ordering guard. "All" is a slower count than "Waiting", so clicking one
    then the other could otherwise land the stale response last and leave the
    chip saying Waiting above a list of approved books.
  */
  const requestId = useRef(0);
  const [reloadToken, setReloadToken] = useState(0);

  useEffect(() => {
    const mine = (requestId.current += 1);
    let alive = true;

    (async () => {
      setLoading(true);
      try {
        const result = await bookReviewApi.queue({ status, page, limit: 20 });
        if (!alive || requestId.current !== mine) return;
        setQueue(result);
        setListError('');
      } catch (err) {
        if (!alive || requestId.current !== mine) return;
        setListError(
          err?.response?.status === 403
            ? 'Your role cannot review book listings.'
            : err?.response?.data?.message || 'Could not load the queue.',
        );
        setQueue({ rows: [], page: 1, total: 0, totalPages: 1 });
      } finally {
        if (alive && requestId.current === mine) setLoading(false);
      }
    })();

    return () => {
      alive = false;
    };
  }, [status, page, reloadToken]);

  const decide = async (approve) => {
    if (!approve && reason.trim().length < 4) {
      setModalError('Say why, so the author can put it right.');
      return;
    }

    beginDeciding(approve ? 'approve' : 'reject');
    setModalError('');
    try {
      await bookReviewApi.decide(open._id, { approve, reason: reason.trim() });
      beginDeciding('');
      close();
      setReloadToken((token) => token + 1);
    } catch (err) {
      setModalError(
        err?.response?.status === 409
          ? 'Somebody else has already decided this one.'
          : err?.response?.data?.message || 'That decision could not be saved.',
      );
    } finally {
      beginDeciding('');
    }
  };

  const delist = async () => {
    if (reason.trim().length < 4) {
      setModalError('Say why: the author is told, and so is the log.');
      return;
    }

    beginDeciding('delist');
    setModalError('');
    try {
      await bookReviewApi.delist(open._id, { reason: reason.trim() });
      beginDeciding('');
      close();
      setReloadToken((token) => token + 1);
    } catch (err) {
      setModalError(err?.response?.data?.message || 'That could not be saved.');
    } finally {
      beginDeciding('');
    }
  };

  return (
    <AdminShell title="Book review">
      <div className="flex flex-col gap-5">
        <p className="text-body_Medium text-ink-soft">
          Approving a listing puts a book in front of readers at the price below, and commits
          ReadHub to paying its author that share of every sale. Every decision is recorded against
          your name.
        </p>

        {listError && (
          <p
            role="alert"
            className="rounded-lg border border-danger/30 bg-danger/10 p-4 text-body_Medium text-danger"
          >
            {listError}
          </p>
        )}

        <div className="flex flex-wrap gap-2">
          {STATUSES.map((option) => (
            <button
              key={option.value}
              type="button"
              aria-pressed={status === option.value}
              onClick={() => {
                setStatus(option.value);
                setPage(1);
              }}
              className={`h-11 rounded-full border px-4 text-label_Medium transition-colors ${
                status === option.value
                  ? 'border-brand bg-brand/10 font-semibold text-brand'
                  : 'border-line text-ink-soft hover:text-ink'
              }`}
            >
              {option.label}
            </button>
          ))}
        </div>

        <div className="overflow-hidden rounded-xl border border-line bg-surface">
          {loading ? (
            <div className="flex flex-col gap-2 p-4">
              {[0, 1, 2].map((key) => (
                <div key={key} className="h-24 animate-pulse rounded-lg bg-surface-variant" />
              ))}
            </div>
          ) : queue.rows.length === 0 ? (
            <p className="p-8 text-center text-body_Medium text-ink-soft">
              {status === 'pending' ? 'No books are waiting.' : 'Nothing here.'}
            </p>
          ) : (
            <ul className="flex flex-col divide-y divide-line">
              {queue.rows.map((row) => (
                <li key={row._id} className="flex flex-col gap-3 p-4 lg:flex-row lg:items-center">
                  {/* Covers are the author's own uploads and are already
                      public once approved, so showing one here reveals
                      nothing a reader could not see. Unlike an identity
                      document, it needs no audited look. */}
                  {row.coverImageUrl ? (
                    <img
                      src={row.coverImageUrl}
                      alt=""
                      className="h-20 w-14 shrink-0 rounded-md border border-line object-cover"
                    />
                  ) : (
                    <span className="h-20 w-14 shrink-0 rounded-md bg-surface-variant" />
                  )}

                  <div className="flex min-w-0 flex-1 flex-col gap-1">
                    <span className="flex flex-wrap items-center gap-2">
                      <span className="min-w-0 truncate text-label_Large font-semibold text-ink">
                        {row.title}
                      </span>
                      <ListingPill status={row.listingStatus} />
                    </span>

                    <span className="break-words text-label_Medium text-ink-soft">
                      {row.author?.penName ?? 'Unnamed author'}
                      {row.genre ? ` · ${row.genre}` : ''}
                      {row.language ? ` · ${row.language}` : ''}
                      {row.pages ? ` · ${row.pages} pages` : ''}
                    </span>

                    <span className="flex flex-wrap items-center gap-x-2 gap-y-1 text-label_Small text-ink-faint">
                      <Money
                        amountMinor={row.priceMinor}
                        currency={row.currency}
                        className="font-semibold text-ink"
                      />
                      {row.split && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>
                            author keeps{' '}
                            <Money
                              amountMinor={row.split.authorEarningsMinor}
                              currency={row.currency}
                            />
                          </span>
                        </>
                      )}
                      {row.listingSubmittedAt && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>submitted {timeAgo(row.listingSubmittedAt)}</span>
                        </>
                      )}
                    </span>

                    {row.listingRejectionReason && (
                      <span className="break-words text-label_Small text-ink-faint">
                        Reason: {row.listingRejectionReason}
                      </span>
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      setOpen(row);
                      setReason('');
                      setModalError('');
                    }}
                    className={`h-11 shrink-0 rounded-full px-5 text-label_Large font-semibold ${
                      row.listingStatus === 'pending'
                        ? 'text-white'
                        : 'border border-line text-ink-soft'
                    }`}
                    style={
                      row.listingStatus === 'pending'
                        ? { backgroundColor: 'var(--brand-500)' }
                        : undefined
                    }
                  >
                    {/* Decided rows stay openable: a dispute weeks later is
                        answered by looking at what was actually approved, and
                        an approved listing is where a takedown starts. */}
                    {row.listingStatus === 'pending' ? 'Review' : 'Open'}
                  </button>
                </li>
              ))}
            </ul>
          )}

          <AdminPager
            page={queue.page}
            totalPages={queue.totalPages}
            total={queue.total}
            onPage={setPage}
          />
        </div>
      </div>

      {open && (
        <div className="fixed inset-0 z-50 flex items-end justify-center p-0 sm:items-center sm:p-6">
          <div className="absolute inset-0 bg-black/50" aria-hidden="true" onClick={close} />

          <div
            ref={dialogRef}
            role="dialog"
            aria-modal="true"
            aria-label={`Review ${open.title}`}
            tabIndex={-1}
            className="relative flex max-h-[90dvh] w-full max-w-lg flex-col gap-4 overflow-y-auto rounded-t-2xl bg-surface p-6 outline-none sm:rounded-2xl"
            style={{ paddingBottom: 'max(env(safe-area-inset-bottom), 1.5rem)' }}
          >
            <div className="flex items-start justify-between gap-3">
              <h2 className="min-w-0 break-words text-tittle_Large font-bold text-ink">
                {open.title}
              </h2>
              <button
                type="button"
                onClick={close}
                /* Greyed while a decision is saving, because `close` refuses
                   to run then and a control that looks live but does nothing
                   is its own small lie. */
                disabled={Boolean(deciding)}
                aria-label="Close"
                /* A 44px target rather than a 20px glyph with 8px round it:
                   the codebase's own guidance is that half of 44 is under what
                   a finger needs. The negative margin keeps the row at the
                   height the heading gives it. */
                className="-m-1.5 flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-ink-faint hover:text-ink disabled:opacity-60"
              >
                <FiX size={20} />
              </button>
            </div>

            {modalError && (
              <p
                role="alert"
                className="rounded-lg border border-danger/30 bg-danger/10 p-3 text-body_Small text-danger"
              >
                {modalError}
              </p>
            )}

            <div className="flex gap-4">
              {open.coverImageUrl && (
                <img
                  src={open.coverImageUrl}
                  alt={`Cover of ${open.title}`}
                  className="h-32 w-[5.5rem] shrink-0 rounded-lg border border-line object-cover"
                />
              )}
              <dl className="flex min-w-0 flex-1 flex-col gap-1.5">
                <div className="flex justify-between gap-3">
                  <dt className="shrink-0 text-label_Medium text-ink-soft">Author</dt>
                  <dd className="min-w-0 break-words text-right text-label_Medium font-semibold text-ink">
                    {open.author?.penName ?? 'Unnamed'}
                  </dd>
                </div>
                <div className="flex justify-between gap-3">
                  <dt className="shrink-0 text-label_Medium text-ink-soft">Genre</dt>
                  <dd className="min-w-0 text-right text-label_Medium text-ink">
                    {open.genre || '—'}
                  </dd>
                </div>
                <div className="flex justify-between gap-3">
                  <dt className="shrink-0 text-label_Medium text-ink-soft">Language</dt>
                  <dd className="min-w-0 text-right text-label_Medium text-ink">
                    {open.language || '—'}
                  </dd>
                </div>
                <div className="flex justify-between gap-3">
                  <dt className="shrink-0 text-label_Medium text-ink-soft">Pages</dt>
                  <dd className="min-w-0 text-right text-label_Medium text-ink">
                    {open.pages || '—'}
                  </dd>
                </div>
              </dl>
            </div>

            {/*
              Shown even when there is nothing in it. This is the only free
              text on the screen, and a reviewer asked to commit ReadHub to a
              revenue share on a title and a thumbnail should see that there is
              nothing to read rather than a layout that closes over the gap.
            */}
            {open.synopsis?.trim() ? (
              <p className="whitespace-pre-wrap break-words text-body_Small text-ink-soft">
                {open.synopsis}
              </p>
            ) : (
              <p className="text-body_Small text-ink-faint">
                No description was submitted with this book.
              </p>
            )}

            <SplitRows split={open.split} currency={open.currency} />

            {open.listingStatus === 'pending' ? (
              <>
                <label className="flex flex-col gap-1">
                  <span className="text-label_Medium text-ink-soft">
                    Reason — required to turn a listing down
                  </span>
                  <textarea
                    value={reason}
                    onChange={(event) => setReason(event.target.value)}
                    rows={3}
                    placeholder="What would the author need to change?"
                    className="w-full rounded-lg border border-line bg-surface p-3 text-body_Medium text-ink outline-none focus:border-brand"
                  />
                </label>

                <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
                  <button
                    type="button"
                    onClick={() => decide(false)}
                    disabled={Boolean(deciding)}
                    className="flex h-11 items-center justify-center gap-2 rounded-full border border-danger/40 px-5 text-label_Large font-semibold text-danger disabled:opacity-60"
                  >
                    <FiX size={16} aria-hidden="true" />
                    {deciding === 'reject' ? 'Saving…' : 'Reject'}
                  </button>
                  <button
                    type="button"
                    onClick={() => decide(true)}
                    disabled={Boolean(deciding)}
                    className="flex h-11 items-center justify-center gap-2 rounded-full px-5 text-label_Large font-semibold text-white disabled:opacity-60"
                    style={{ backgroundColor: 'var(--brand-500)' }}
                  >
                    <FiCheck size={16} aria-hidden="true" />
                    {deciding === 'approve' ? 'Saving…' : 'Approve'}
                  </button>
                </div>
              </>
            ) : open.listingStatus === 'approved' ? (
              <>
                <label className="flex flex-col gap-1">
                  <span className="text-label_Medium text-ink-soft">
                    Reason — the author is told this word for word
                  </span>
                  <textarea
                    value={reason}
                    onChange={(event) => setReason(event.target.value)}
                    rows={3}
                    placeholder="Why is this coming off sale?"
                    className="w-full rounded-lg border border-line bg-surface p-3 text-body_Medium text-ink outline-none focus:border-brand"
                  />
                </label>

                <button
                  type="button"
                  onClick={delist}
                  disabled={Boolean(deciding)}
                  className="flex h-11 items-center justify-center gap-2 rounded-full border border-danger/40 px-5 text-label_Large font-semibold text-danger disabled:opacity-60"
                >
                  <FiSlash size={16} aria-hidden="true" />
                  {deciding === 'delist' ? 'Saving…' : 'Take off sale'}
                </button>

                {/* Said plainly, because the opposite is what a reviewer
                    fears: that pulling a listing reaches into the libraries
                    of readers who already bought it. It does not. */}
                <p className="text-label_Small text-ink-faint">
                  This withdraws the offer. The book, its file, and every copy already in a
                  reader&apos;s library stay exactly as they are.
                </p>
              </>
            ) : (
              <p className="text-label_Medium text-ink-faint">
                Decided {open.listingReviewedAt ? timeAgo(open.listingReviewedAt) : 'already'}. Open
                for reference only.
              </p>
            )}
          </div>
        </div>
      )}
    </AdminShell>
  );
}
