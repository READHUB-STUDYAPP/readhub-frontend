import { useEffect, useRef, useState } from 'react';
import { FiArrowLeft } from 'react-icons/fi';
import { Link, useNavigate, useParams } from 'react-router-dom';

import { formatMoney } from '../../services/billing';
import { leaveForBookPayment, looksLikeBookId, marketplaceApi } from '../../services/marketplace';
import { Cover, Stars } from './parts';
import Reviews from './Reviews';

/**
 * One book, and the one button that matters on it.
 *
 * The server answers an unapproved, withdrawn or non-existent listing all
 * three with a 404, so this page treats them as one answer. That is the
 * point: a book waiting on review must not be viewable by guessing its id,
 * and a page that said "this book has not been approved yet" would confirm it
 * exists to whoever guessed.
 *
 * No price is worked out here and no total is shown. There is no service fee
 * — that was decided, not forgotten — so the figure on the button is the
 * figure the server sent and the figure the reader pays.
 */

/** Genre, language and reading level, as the few that are set. */
function Facts({ book }) {
  const facts = [
    ['Genre', book.genre],
    ['Language', book.language],
    ['Reading level', book.readingLevel],
  ].filter(([, value]) => Boolean(value));

  if (facts.length === 0) return null;

  return (
    <dl className="flex flex-wrap gap-2">
      {facts.map(([label, value]) => (
        <div
          key={label}
          className="flex min-w-0 items-baseline gap-1.5 rounded-full bg-surface-variant px-3 py-1.5"
        >
          <dt className="shrink-0 text-label_Small uppercase tracking-wide text-ink-faint">
            {label}
          </dt>
          <dd className="min-w-0 break-words text-label_Medium font-semibold text-ink">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

/**
 * Who wrote it.
 *
 * The pen name, the photograph and the biography the author wrote on their
 * own setup screen. Not a link: the web app has no reader-facing author page
 * to send anybody to, and a name styled as a link that goes nowhere is worse
 * than a name.
 */
function Author({ author }) {
  if (!author?.penName) return null;

  return (
    <section className="flex min-w-0 gap-3 rounded-xl border border-line bg-surface p-4">
      {author.photoUrl ? (
        <img
          src={author.photoUrl}
          alt=""
          loading="lazy"
          className="h-12 w-12 shrink-0 rounded-full bg-surface-variant object-cover"
        />
      ) : (
        <span
          aria-hidden="true"
          className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-brand-wash text-tittle_Medium font-bold text-brand"
        >
          {author.penName.slice(0, 1).toUpperCase()}
        </span>
      )}
      <div className="flex min-w-0 flex-col gap-1">
        <p className="text-label_Small uppercase tracking-wide text-ink-faint">Author</p>
        <p className="min-w-0 break-words text-label_Large font-semibold text-ink">
          {author.penName}
        </p>
        {author.bio && (
          <p className="whitespace-pre-wrap break-words text-body_Small text-ink-soft">
            {author.bio}
          </p>
        )}
      </div>
    </section>
  );
}

export default function BookPage() {
  const { bookId } = useParams();
  const navigate = useNavigate();

  const [book, setBook] = useState(null);
  const [loading, setLoading] = useState(true);
  /** 'missing' is the 404; 'error' is everything that might work next time. */
  const [problem, setProblem] = useState('');

  const [busy, setBusy] = useState(false);
  /** A checkout that was already open, held rather than toasted. See below. */
  const [resumed, setResumed] = useState(null);
  /** The server said payments are off, or that this is already bought. */
  const [refusal, setRefusal] = useState(null);

  const requestId = useRef(0);

  useEffect(() => {
    const mine = (requestId.current += 1);

    (async () => {
      setLoading(true);
      setBook(null);
      setProblem('');
      setResumed(null);
      setRefusal(null);

      /*
        An id that is not an id is a broken link rather than a question worth
        asking. The server answers it with a 400 and a developer's sentence,
        so this is both the better answer and one fewer request.
      */
      if (!looksLikeBookId(bookId)) {
        if (requestId.current === mine) {
          setProblem('missing');
          setLoading(false);
        }
        return;
      }

      try {
        const answer = await marketplaceApi.book(bookId);
        if (requestId.current !== mine) return;
        setBook(answer);
      } catch (err) {
        if (requestId.current !== mine) return;
        const status = err?.response?.status;
        setProblem(status === 404 || status === 400 ? 'missing' : 'error');
      } finally {
        if (requestId.current === mine) setLoading(false);
      }
    })();
  }, [bookId]);

  const buy = async () => {
    setBusy(true);
    setRefusal(null);

    try {
      const started = await marketplaceApi.checkout(bookId);

      if (!started?.link) {
        setBusy(false);
        setRefusal({
          kind: 'error',
          message: 'Checkout could not be opened. Nothing has been charged.',
        });
        return;
      }

      /*
        `reused` means an attempt was already open and this is that same one.
        Shown rather than hidden, and shown on the page rather than in a
        toast: the old plans screen fired a toast and assigned
        `window.location` in the same tick, so the document began tearing down
        before the one reassurance that stops somebody paying twice could
        paint.
      */
      if (started.reused) {
        setBusy(false);
        setResumed({ link: started.link });
        return;
      }

      leaveForBookPayment(started.link, { bookId, title: book?.title ?? '' });
    } catch (err) {
      setBusy(false);
      const status = err?.response?.status;
      const message = err?.response?.data?.message;

      /*
        Three answers, not one error.

        A 409 is a book this reader already owns — offering to buy it again is
        offering to take their money for nothing, so the button becomes the
        way to read it. A 503 is payments switched off for everybody, which is
        ours rather than theirs and says so. Anything else is a failure, and
        the only thing worth promising about a failure here is that no money
        moved: the request never reached a payment page.
      */
      if (status === 409) {
        setBook((current) => (current ? { ...current, owned: true } : current));
        setRefusal({ kind: 'owned', message });
        return;
      }
      if (status === 503) {
        setRefusal({ kind: 'paused', message });
        return;
      }
      setRefusal({ kind: 'error', message: message || 'Checkout could not be opened.' });
    }
  };

  if (loading) {
    return (
      <div className="flex flex-col gap-6 lg:flex-row lg:gap-8">
        <div className="mx-auto aspect-[2/3] w-full max-w-[240px] animate-pulse rounded-xl bg-surface-variant lg:mx-0 lg:w-[280px] lg:max-w-none lg:shrink-0" />
        <div className="flex min-w-0 flex-1 flex-col gap-3">
          <div className="h-7 w-3/4 animate-pulse rounded bg-surface-variant" />
          <div className="h-4 w-1/3 animate-pulse rounded bg-surface-variant" />
          <div className="h-24 w-full animate-pulse rounded bg-surface-variant" />
          <div className="h-11 w-48 animate-pulse rounded-full bg-surface-variant" />
        </div>
      </div>
    );
  }

  /*
    A 200 carrying nothing counts as not available.

    Everything below reads straight off `book`, and a listing that answered
    with an empty body would otherwise take the page down with it rather than
    saying the one thing that is certainly true: there is nothing here to buy.
  */
  if (problem || !book) {
    return (
      <div className="flex w-full flex-col items-start gap-4 py-6">
        <h1 className="text-headline_Small font-extrabold text-ink">
          {problem === 'missing' ? 'Not available' : 'Could not open that book'}
        </h1>
        <p className="text-body_Medium text-ink-soft">
          {problem === 'missing'
            ? 'This book is not on sale. It may have been withdrawn, or the link may be wrong.'
            : 'Something went wrong on our side. Nothing has been charged.'}
        </p>
        <Link
          to="/marketplace"
          className="flex h-11 items-center rounded-full px-5 text-label_Large font-semibold text-white"
          style={{ backgroundColor: 'var(--brand-500)' }}
        >
          Back to the bookshop
        </Link>
      </div>
    );
  }

  const price = formatMoney(book.priceMinor, book.currency);
  const owned = Boolean(book.owned) || refusal?.kind === 'owned';
  const paused = refusal?.kind === 'paused';

  return (
    <div className="flex flex-col gap-8">
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={() => navigate(-1)}
          aria-label="Go back"
          className="text-ink-soft transition-colors hover:text-ink"
        >
          <FiArrowLeft size={20} />
        </button>
        <Link to="/marketplace" className="text-label_Large font-semibold text-brand">
          Bookshop
        </Link>
      </div>

      <div className="flex flex-col gap-6 lg:flex-row lg:gap-8">
        {/*
          The cover is capped and centred on a phone rather than filling the
          width: a 390px-wide cover at 2:3 is 585px tall, so the title, the
          price and the button are all below the fold on the screen most of
          these readers are holding.
        */}
        <Cover
          book={book}
          className="mx-auto aspect-[2/3] w-full max-w-[240px] lg:mx-0 lg:w-[280px] lg:max-w-none lg:shrink-0"
        />

        <div className="flex min-w-0 flex-1 flex-col gap-4">
          <div className="flex min-w-0 flex-col gap-2">
            <h1 className="min-w-0 break-words text-headline_Small font-extrabold text-ink">
              {book.title}
            </h1>
            {book.author?.penName && (
              <p className="min-w-0 break-words text-body_Large text-ink-soft">
                by {book.author.penName}
              </p>
            )}
            <Stars average={book.ratingAverage} count={book.ratingCount} size={16} />
          </div>

          <Facts book={book} />

          <p className="flex flex-wrap items-baseline gap-2">
            <span className="text-headline_Small font-extrabold tabular-nums text-ink">
              {/* An unreadable amount must never render as free beside a
                  working Buy button. */}
              {price ?? 'Price unavailable'}
            </span>
            {owned && <span className="text-label_Large font-semibold text-success">Owned</span>}
          </p>

          {/* The resumed checkout, where it cannot be missed. */}
          {resumed && (
            <div className="flex flex-col gap-3 rounded-lg border border-warning/30 bg-warning/10 p-4">
              <p className="text-body_Medium text-ink">
                You already have a payment open for this book. Continuing takes you back to that
                same payment — you will not be charged twice.
              </p>
              <div className="flex flex-col-reverse gap-2 sm:flex-row">
                <button
                  type="button"
                  onClick={() => setResumed(null)}
                  className="h-11 rounded-full border border-line px-5 text-label_Large text-ink-soft"
                >
                  Not now
                </button>
                <button
                  type="button"
                  onClick={() =>
                    leaveForBookPayment(resumed.link, { bookId, title: book?.title ?? '' })
                  }
                  className="h-11 rounded-full px-5 text-label_Large font-semibold text-white"
                  style={{ backgroundColor: 'var(--brand-500)' }}
                >
                  Continue to payment
                </button>
              </div>
            </div>
          )}

          {paused && (
            <p className="rounded-lg border border-warning/30 bg-warning/10 p-4 text-body_Medium text-ink">
              {refusal.message || 'Payments are paused at the moment.'} Nothing has been charged,
              and the price above has not changed. Please try again a little later.
            </p>
          )}

          {refusal?.kind === 'error' && (
            <p className="rounded-lg border border-danger/30 bg-danger/10 p-4 text-body_Medium text-danger">
              {refusal.message}
            </p>
          )}

          {owned ? (
            <div className="flex flex-col gap-2">
              <Link
                to="/library"
                className="flex h-12 w-full items-center justify-center rounded-full px-6 text-label_Large font-semibold text-white sm:w-auto sm:self-start"
                style={{ backgroundColor: 'var(--brand-500)' }}
              >
                In your library
              </Link>
              <p className="text-label_Medium text-ink-faint">
                {refusal?.kind === 'owned'
                  ? refusal.message ||
                    'You have already bought this book, so it was not charged again.'
                  : 'You have already bought this book.'}
              </p>
            </div>
          ) : (
            <div className="flex flex-col gap-2">
              <button
                type="button"
                onClick={buy}
                disabled={busy || paused || !price}
                className="h-12 w-full rounded-full px-6 text-label_Large font-semibold text-white disabled:opacity-60 sm:w-auto sm:self-start"
                style={{ backgroundColor: 'var(--brand-500)' }}
              >
                {busy ? 'Opening checkout…' : price ? `Buy for ${price}` : 'Not for sale'}
              </button>
              <p className="text-label_Medium text-ink-faint">
                Payments are handled by Flutterwave. The price above is what you pay.
              </p>
            </div>
          )}
        </div>
      </div>

      {book.synopsis && (
        <section className="flex min-w-0 flex-col gap-2">
          <h2 className="text-tittle_Large font-bold text-ink">About this book</h2>
          <p className="whitespace-pre-wrap break-words text-body_Medium text-ink-soft">
            {book.synopsis}
          </p>
        </section>
      )}

      <Author author={book.author} />

      <Reviews bookId={bookId} />
    </div>
  );
}
