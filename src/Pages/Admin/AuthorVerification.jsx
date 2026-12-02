import { useCallback, useEffect, useRef, useState } from 'react';
import { FiAlertTriangle, FiCheck, FiEye, FiX } from 'react-icons/fi';

import AdminShell from '../../Components/AdminShell';
import { AdminPager } from '../../Components/AdminTable';
import { authorReviewApi, ID_TYPES } from '../../services/authors';
import { timeAgo } from '../../services/admin';
import { useDialog } from '../../Util/useDialog';

/**
 * Deciding whether an author is who they say they are.
 *
 * Built around one uncomfortable fact: approving somebody here lets them sell
 * books to readers, and the only thing between a real author and anyone else
 * is whether a person actually looked at the document. So looking is a
 * deliberate act with its own button, its own audit entry, and a note saying
 * it was recorded — never a thumbnail that loads itself beside twenty others,
 * which would file an audit entry for every row a reviewer scrolled past.
 *
 * Documents are never preloaded and never listed. The queue says only whether
 * one exists.
 */

const STATUSES = [
  { value: 'pending', label: 'Waiting' },
  { value: 'approved', label: 'Approved' },
  { value: 'rejected', label: 'Rejected' },
  { value: 'all', label: 'All' },
];

const ID_LABELS = Object.fromEntries(ID_TYPES.map((row) => [row.value, row.label]));

function StatusPill({ status }) {
  const tone =
    status === 'approved'
      ? 'bg-success/15 text-success'
      : status === 'rejected'
        ? 'bg-danger/15 text-danger'
        : 'bg-warning/15 text-warning';

  const label = status === 'approved' ? 'Approved' : status === 'rejected' ? 'Rejected' : 'Waiting';

  return (
    <span
      className={`inline-flex whitespace-nowrap rounded-full px-2.5 py-1 text-label_Small font-semibold ${tone}`}
    >
      {label}
    </span>
  );
}

/**
 * The document itself.
 *
 * An `<img>` cannot render a PDF, and no desktop browser renders HEIC in one
 * — and both are formats we accept, a scanned passport PDF being the single
 * likeliest thing an author sends. The first version used an `<img>` for
 * everything, so the reviewer burned an audited look, got a broken-image
 * glyph, and had one obvious workaround: copy the image address into a new
 * tab. That puts a bearer credential for somebody's passport into browser
 * history, defeating the entire "key, not URL" design.
 *
 * So the type decides, and there is no anchor anywhere.
 */
function DocumentView({ url, idType, onBroken }) {
  const isPdf = /\.pdf(\?|$)/i.test(url) || idType === 'pdf';

  if (isPdf) {
    return (
      <object
        data={url}
        type="application/pdf"
        className="h-80 w-full rounded-lg border border-line"
      >
        <p className="p-4 text-body_Small text-ink-soft">
          This document is a PDF your browser will not display inline. Approving without seeing it
          is not a decision — ask the author to send a photograph instead.
        </p>
      </object>
    );
  }

  return (
    <img
      src={url}
      alt="The identity document this author submitted"
      onError={onBroken}
      className="max-h-80 w-full rounded-lg border border-line object-contain"
    />
  );
}

export default function AuthorVerification() {
  const [status, setStatus] = useState('pending');
  const [page, setPage] = useState(1);
  const [queue, setQueue] = useState({ rows: [], page: 1, total: 0, totalPages: 1 });
  const [loading, setLoading] = useState(true);
  const [listError, setListError] = useState('');

  const [open, setOpen] = useState(null);
  const [viewing, setViewing] = useState(false);
  const [documentUrl, setDocumentUrl] = useState('');
  const [documentExpired, setDocumentExpired] = useState(false);
  const [reason, setReason] = useState('');
  const [deciding, setDeciding] = useState('');
  /*
    The modal's own error.

    Separate from the list's, because the first version had one error line in
    the page body — behind a `fixed inset-0` backdrop. A reviewer clicking
    Reject with an empty box, or hitting the 503 that means "we could not
    record this look so we did not open it", saw nothing change at all.
  */
  const [modalError, setModalError] = useState('');

  const close = useCallback(() => {
    setOpen(null);
    // A bearer credential for somebody's passport, dropped on close rather
    // than left in state and in the DOM.
    setDocumentUrl('');
    setDocumentExpired(false);
    setReason('');
    setModalError('');
  }, []);

  const dialogRef = useDialog(Boolean(open), close);

  /*
    Ordering guard. Clicking "All" (a slow count) then "Waiting" could
    otherwise land the stale All response last, leaving the chip saying
    Waiting over a list of approved rows.
  */
  const requestId = useRef(0);
  useEffect(() => {
    const mine = (requestId.current += 1);
    let alive = true;

    (async () => {
      setLoading(true);
      try {
        const result = await authorReviewApi.queue({ status, page, limit: 20 });
        if (!alive || requestId.current !== mine) return;
        setQueue(result);
        setListError('');
      } catch (err) {
        if (!alive || requestId.current !== mine) return;
        setListError(
          err?.response?.status === 403
            ? 'Your role cannot review author identities.'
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
  }, [status, page]);

  const refresh = useCallback(() => {
    // Nudges the effect above by re-reading the same filters.
    setQueue((current) => ({ ...current }));
    requestId.current += 1;
    authorReviewApi
      .queue({ status, page, limit: 20 })
      .then(setQueue)
      .catch(() => {});
  }, [status, page]);

  const viewDocument = async () => {
    setViewing(true);
    setModalError('');
    setDocumentExpired(false);
    try {
      const { url, expiresInSeconds } = await authorReviewApi.document(open._id);
      setDocumentUrl(url);

      /*
        The server says how long it lasts; use it rather than printing a
        number and ignoring it. Without this the modal could sit open on a
        logged-in workstation with a live image of somebody's passport long
        after the copy claimed it had expired.
      */
      const ttl = Number(expiresInSeconds) || 120;
      window.setTimeout(() => {
        setDocumentUrl('');
        setDocumentExpired(true);
      }, ttl * 1000);
    } catch (err) {
      const code = err?.response?.status;
      setModalError(
        code === 410
          ? 'That document has been deleted under our retention policy.'
          : code === 503
            ? 'We could not record this access, so the document was not opened. Try again.'
            : code === 403
              ? 'Your role cannot open identity documents.'
              : err?.response?.data?.message || 'The document could not be opened.',
      );
    } finally {
      setViewing(false);
    }
  };

  const decide = async (approve) => {
    if (!approve && reason.trim().length < 4) {
      setModalError('Say why, so the author can put it right.');
      return;
    }

    setDeciding(approve ? 'approve' : 'reject');
    setModalError('');
    try {
      await authorReviewApi.decide(open._id, { approve, reason: reason.trim() });
      close();
      refresh();
    } catch (err) {
      setModalError(
        err?.response?.status === 409
          ? 'Somebody else has already decided this one.'
          : err?.response?.data?.message || 'That decision could not be saved.',
      );
    } finally {
      setDeciding('');
    }
  };

  return (
    <AdminShell title="Author verification">
      <div className="flex flex-col gap-5">
        <p className="text-body_Medium text-ink-soft">
          Approving an author lets them sell books. Open the document before deciding — every look
          is recorded against your name.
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
              className={`h-9 rounded-full border px-4 text-label_Medium transition-colors ${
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
                <div key={key} className="h-20 animate-pulse rounded-lg bg-surface-variant" />
              ))}
            </div>
          ) : queue.rows.length === 0 ? (
            <p className="p-8 text-center text-body_Medium text-ink-soft">
              {status === 'pending' ? 'Nobody is waiting.' : 'Nothing here.'}
            </p>
          ) : (
            <ul className="flex flex-col divide-y divide-line">
              {queue.rows.map((row) => (
                <li key={row._id} className="flex flex-col gap-3 p-4 lg:flex-row lg:items-center">
                  <div className="flex min-w-0 flex-1 flex-col gap-1">
                    <span className="flex flex-wrap items-center gap-2">
                      <span className="min-w-0 truncate text-label_Large font-semibold text-ink">
                        {row.author?.penName ?? 'Unnamed author'}
                      </span>
                      <StatusPill status={row.status} />
                    </span>

                    <span className="break-words text-label_Medium text-ink-soft">
                      {row.legalName}
                      {' · '}
                      {ID_LABELS[row.idType] ?? row.idType}
                    </span>

                    <span className="break-words text-label_Small text-ink-faint">
                      {row.account?.email}
                      {row.submittedAt ? ` · submitted ${timeAgo(row.submittedAt)}` : ''}
                    </span>

                    {!row.hasDocument && (
                      <span className="flex items-center gap-1.5 text-label_Small text-warning">
                        <FiAlertTriangle size={13} aria-hidden="true" />
                        No document — deleted under retention, or never uploaded
                      </span>
                    )}

                    {row.status === 'rejected' && row.rejectionReason && (
                      <span className="break-words text-label_Small text-ink-faint">
                        Reason: {row.rejectionReason}
                      </span>
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      setOpen(row);
                      setDocumentUrl('');
                      setDocumentExpired(false);
                      setReason('');
                      setModalError('');
                    }}
                    className={`h-10 shrink-0 rounded-full px-5 text-label_Large font-semibold ${
                      row.status === 'pending' ? 'text-white' : 'border border-line text-ink-soft'
                    }`}
                    style={
                      row.status === 'pending' ? { backgroundColor: 'var(--brand-500)' } : undefined
                    }
                  >
                    {/* Decided rows stay openable: a dispute weeks later is
                        answered by looking at what was actually submitted. */}
                    {row.status === 'pending' ? 'Review' : 'Open'}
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
            aria-label={`Review ${open.author?.penName ?? 'author'}`}
            tabIndex={-1}
            className="relative flex max-h-[90dvh] w-full max-w-lg flex-col gap-4 overflow-y-auto rounded-t-2xl bg-surface p-6 outline-none sm:rounded-2xl"
            style={{ paddingBottom: 'max(env(safe-area-inset-bottom), 1.5rem)' }}
          >
            <div className="flex items-start justify-between gap-3">
              <h2 className="min-w-0 break-words text-tittle_Large font-bold text-ink">
                {open.author?.penName ?? 'Author'}
              </h2>
              <button
                type="button"
                onClick={close}
                aria-label="Close"
                className="-m-2 shrink-0 rounded-full p-2 text-ink-faint hover:text-ink"
              >
                <FiX size={20} />
              </button>
            </div>

            {/* Inside the dialog, where the reviewer can actually see it. */}
            {modalError && (
              <p
                role="alert"
                className="rounded-lg border border-danger/30 bg-danger/10 p-3 text-body_Small text-danger"
              >
                {modalError}
              </p>
            )}

            <dl className="flex flex-col gap-2 rounded-lg bg-surface-variant p-3">
              <div className="flex justify-between gap-3">
                <dt className="shrink-0 text-label_Medium text-ink-soft">Name on the ID</dt>
                <dd className="min-w-0 break-words text-right text-label_Medium font-semibold text-ink">
                  {open.legalName}
                </dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="shrink-0 text-label_Medium text-ink-soft">Document</dt>
                <dd className="min-w-0 text-right text-label_Medium text-ink">
                  {ID_LABELS[open.idType] ?? open.idType}
                </dd>
              </div>
              {open.publishedWorkUrl && (
                <div className="flex justify-between gap-3">
                  <dt className="shrink-0 text-label_Medium text-ink-soft">Published work</dt>
                  <dd className="min-w-0 truncate text-right text-label_Medium">
                    <a
                      href={open.publishedWorkUrl}
                      target="_blank"
                      rel="noreferrer noopener"
                      className="text-brand underline"
                    >
                      {open.publishedWorkUrl}
                    </a>
                  </dd>
                </div>
              )}
            </dl>

            {documentUrl ? (
              <div className="flex flex-col gap-2">
                <DocumentView
                  url={documentUrl}
                  idType={open.idType}
                  onBroken={() =>
                    setModalError(
                      'Your browser cannot display this file. Do not copy the link — ask the author to send a photograph instead.',
                    )
                  }
                />
                <p className="text-label_Small text-ink-faint">
                  This view closes itself shortly. Opening it again is recorded again.
                </p>
              </div>
            ) : documentExpired ? (
              <button
                type="button"
                onClick={viewDocument}
                disabled={viewing}
                className="h-11 rounded-full border border-line text-label_Large font-semibold text-ink disabled:opacity-60"
              >
                The view expired — open it again
              </button>
            ) : (
              open.hasDocument && (
                <button
                  type="button"
                  onClick={viewDocument}
                  disabled={viewing}
                  className="flex h-11 items-center justify-center gap-2 rounded-full border border-line text-label_Large font-semibold text-ink disabled:opacity-60"
                >
                  <FiEye size={16} aria-hidden="true" />
                  {viewing ? 'Opening…' : 'Open the document'}
                </button>
              )
            )}

            {open.status === 'pending' ? (
              <>
                <label className="flex flex-col gap-1">
                  <span className="text-label_Medium text-ink-soft">
                    Reason — required to turn somebody down
                  </span>
                  <textarea
                    value={reason}
                    onChange={(event) => setReason(event.target.value)}
                    rows={3}
                    placeholder="What would they need to change?"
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
            ) : (
              <p className="text-label_Medium text-ink-faint">
                Decided {open.reviewedAt ? timeAgo(open.reviewedAt) : 'already'}. Open for reference
                only.
              </p>
            )}
          </div>
        </div>
      )}
    </AdminShell>
  );
}
