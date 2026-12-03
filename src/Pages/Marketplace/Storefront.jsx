import { useEffect, useRef, useState } from 'react';
import { FiSearch, FiX } from 'react-icons/fi';
import { Link, useSearchParams } from 'react-router-dom';
import { toast } from 'react-toastify';

import { BOOK_GENRES } from '../../services/listings';
import { marketplaceApi, PAGE_SIZE } from '../../services/marketplace';
import { Cover, Price, Stars } from './parts';

/**
 * The shop.
 *
 * Until now the selling half of ReadHub only had an author's end and an
 * administrator's: a book could be written, priced and approved, and then sat
 * where nobody could find it. This is the shelf it sits on.
 *
 * Everything here has been approved and is on sale — the server returns
 * nothing else — so the page never has to explain why a book it is showing
 * cannot be bought.
 *
 * The search and the genre live in the query string rather than in state, for
 * the same reason the plans page takes its audience from there: a shelf is
 * something a reader sends to a friend, and a page that held its filters in
 * state would send them a different shop from the one they were looking at.
 */

/**
 * The shelf, waiting.
 *
 * Cover-shaped rather than grey bars, so the grid does not reflow into a
 * different layout the moment the books land.
 */
function Shelf() {
  return (
    <ul className="-mx-2 grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4">
      {[0, 1, 2, 3, 4, 5, 6, 7].map((key) => (
        <li key={key} className="flex flex-col gap-2 p-2">
          <div className="aspect-[2/3] w-full animate-pulse rounded-lg bg-surface-variant" />
          <div className="h-4 w-4/5 animate-pulse rounded bg-surface-variant" />
          <div className="h-3 w-1/2 animate-pulse rounded bg-surface-variant" />
        </li>
      ))}
    </ul>
  );
}

/** One book on the shelf. The whole card is the link, not just the title. */
function Listing({ book }) {
  return (
    <li className="min-w-0">
      <Link
        to={`/marketplace/${book._id}`}
        className="flex h-full min-w-0 flex-col gap-2 rounded-xl p-2 transition-colors hover:bg-surface-variant"
      >
        <div className="relative">
          <Cover book={book} className="aspect-[2/3] w-full" />
          {/*
            Said on the cover rather than only in the price line. A reader
            scanning a shelf for something new needs to skip what they already
            have without reading each card.
          */}
          {book.owned && (
            <span className="absolute left-1 top-1 rounded-full bg-success px-2 py-0.5 text-label_Small font-semibold text-white">
              Owned
            </span>
          )}
        </div>

        {/*
          A fixed two-line box for the title, as on Explore. Titles here run
          from two words to a sentence, and letting each take the height it
          needs leaves the prices on a ragged line across the row.
        */}
        <p className="line-clamp-2 min-h-[2.5em] text-label_Large font-semibold leading-tight text-ink">
          {book.title}
        </p>

        {book.author?.penName && (
          <p className="truncate text-label_Medium text-ink-soft">{book.author.penName}</p>
        )}

        <div className="mt-auto flex flex-col gap-1 pt-1">
          <Stars average={book.ratingAverage} count={book.ratingCount} size={12} />
          {book.owned ? (
            <span className="text-label_Large font-bold text-success">In your library</span>
          ) : (
            <Price
              priceMinor={book.priceMinor}
              currency={book.currency}
              className="text-label_Large font-bold"
            />
          )}
        </div>
      </Link>
    </li>
  );
}

export default function Storefront() {
  const [params, setParams] = useSearchParams();
  const q = (params.get('q') ?? '').trim();
  const genre = params.get('genre') ?? '';

  /*
    The box's own text, which is not the search until it is submitted.

    One request per search rather than one per keystroke: most of these
    readers are on Nigerian mobile data, and a live-filtering shop spends
    their bundle on the six prefixes of the word they were typing. Explore's
    book search is submitted for the same reason.
  */
  const [term, setTerm] = useState(q);
  /*
    Back, forward, or a link into the shop changes the query string without
    going through the box. React's own pattern for resetting state when the
    thing it mirrors changes; an effect would do it one render too late and
    the box would show the previous search under the new results.
  */
  const [lastQ, setLastQ] = useState(q);
  if (q !== lastQ) {
    setLastQ(q);
    setTerm(q);
  }

  const [books, setBooks] = useState([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [more, setMore] = useState(false);
  const [attempt, setAttempt] = useState(0);

  /*
    Which ask owns the shelf.

    `axiosConfig` sets no timeout, so a hung request can land minutes late —
    after the reader has changed genre twice. A counter settles ownership, and
    the cleanup disowns the run so an answer about Poetry cannot paint over
    the Fiction the reader is looking at.
  */
  const requestId = useRef(0);

  useEffect(() => {
    const mine = (requestId.current += 1);

    (async () => {
      setLoading(true);
      /*
        The previous filter's books go before the next ones are asked for.
        Leaving them up under a new genre heading is the shop telling the
        reader those books are in that genre.
      */
      setBooks([]);
      setTotal(0);
      setError('');

      try {
        const page = await marketplaceApi.books({ q, genre, skip: 0, limit: PAGE_SIZE });
        if (requestId.current !== mine) return;
        setBooks(page.books);
        setTotal(page.total);
      } catch (err) {
        if (requestId.current !== mine) return;
        setError(err?.response?.data?.message || 'Could not open the shop just now.');
      } finally {
        if (requestId.current === mine) setLoading(false);
      }
    })();
  }, [q, genre, attempt]);

  const showMore = async () => {
    const mine = requestId.current;
    setMore(true);
    try {
      const page = await marketplaceApi.books({ q, genre, skip: books.length, limit: PAGE_SIZE });
      // The filter may have changed while this was in flight, and appending
      // then would mix two shops into one shelf.
      if (requestId.current !== mine) return;
      setBooks((current) => [...current, ...page.books]);
      setTotal(page.total);
    } catch (err) {
      if (requestId.current !== mine) return;
      /*
        A toast, not the page's error state. That state replaces the shelf,
        and taking away the books the reader is already looking at because
        the next twenty did not arrive loses them their place for nothing.
      */
      toast.error(err?.response?.data?.message || 'Could not load any more just now.');
    } finally {
      if (requestId.current === mine) setMore(false);
    }
  };

  /** Rewrites the query string, and always drops back to the first page. */
  const apply = (next) => {
    const draft = new URLSearchParams(params);
    for (const [key, value] of Object.entries(next)) {
      if (value) draft.set(key, value);
      else draft.delete(key);
    }
    setParams(draft);
  };

  const filtered = Boolean(q || genre);
  const left = total - books.length;

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-col gap-1">
        <h1 className="text-headline_Small font-extrabold text-ink">Bookshop</h1>
        <p className="text-body_Medium text-ink-soft">
          Books by Nigerian authors, sold here and read in your library.
        </p>
      </header>

      <div className="flex flex-col gap-4">
        <form
          onSubmit={(event) => {
            event.preventDefault();
            apply({ q: term.trim() });
          }}
          className="flex gap-2"
          role="search"
        >
          <div className="relative min-w-0 flex-1">
            <FiSearch
              size={18}
              aria-hidden="true"
              className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-faint"
            />
            <input
              type="search"
              value={term}
              onChange={(event) => setTerm(event.target.value)}
              aria-label="Search the bookshop"
              placeholder="Search by title or author"
              className="h-11 w-full rounded-full border border-line bg-surface pl-10 pr-10 text-body_Medium text-ink outline-none placeholder:text-ink-faint focus:border-brand"
            />
            {term && (
              <button
                type="button"
                onClick={() => {
                  setTerm('');
                  apply({ q: '' });
                }}
                aria-label="Clear the search"
                className="absolute right-2 top-1/2 -translate-y-1/2 rounded-full p-1.5 text-ink-faint transition-colors hover:bg-surface-variant hover:text-ink"
              >
                <FiX size={16} />
              </button>
            )}
          </div>
          <button
            type="submit"
            className="h-11 shrink-0 rounded-full px-5 text-label_Large font-semibold text-white"
            style={{ backgroundColor: 'var(--brand-500)' }}
          >
            Search
          </button>
        </form>

        {/*
          The genres scroll in their own box rather than wrapping. Six chips
          and an All wrap to three lines at 390px, which pushes the first book
          below the fold on the screen most of these readers are using.
        */}
        <div className="no-scrollbar -mx-1 flex gap-2 overflow-x-auto px-1 pb-1">
          {['', ...BOOK_GENRES].map((name) => {
            const active = genre === name;
            return (
              <button
                key={name || 'all'}
                type="button"
                onClick={() => apply({ genre: name })}
                aria-pressed={active}
                className={[
                  'h-9 shrink-0 rounded-full border px-4 text-label_Medium font-semibold transition-colors',
                  active
                    ? 'border-brand bg-brand-wash text-brand'
                    : 'border-line text-ink-soft hover:bg-surface-variant',
                ].join(' ')}
              >
                {name || 'All'}
              </button>
            );
          })}
        </div>
      </div>

      {/*
        An error and an emptiness are never both on the screen. "No books are
        on sale yet" is a statement about the shop, and a request that failed
        is not evidence for it.
      */}
      {error ? (
        <div className="flex flex-col items-start gap-3 rounded-xl border border-line bg-surface p-8">
          <p className="text-body_Medium text-ink-soft">{error}</p>
          <button
            type="button"
            onClick={() => setAttempt((count) => count + 1)}
            className="h-11 rounded-full border border-line px-5 text-label_Large font-semibold text-ink"
          >
            Try again
          </button>
        </div>
      ) : loading ? (
        <Shelf />
      ) : books.length === 0 ? (
        /*
          Two different nothings.

          A search that matched nothing is the reader's filter and is fixed by
          changing it. An empty shop is ours, and telling somebody to try a
          different search when there is nothing at all to find would send
          them round a shelf that is bare whatever they type.
        */
        <div className="flex flex-col items-start gap-3 rounded-xl border border-line bg-surface p-8">
          {filtered ? (
            <>
              <p className="text-body_Medium text-ink">Nothing here matches that.</p>
              <p className="text-body_Medium text-ink-soft">
                Try a different word, or look through every genre.
              </p>
              <button
                type="button"
                onClick={() => {
                  setTerm('');
                  apply({ q: '', genre: '' });
                }}
                className="h-11 rounded-full border border-line px-5 text-label_Large font-semibold text-ink"
              >
                Show everything
              </button>
            </>
          ) : (
            <>
              <p className="text-body_Medium text-ink">The shop is not open yet.</p>
              <p className="text-body_Medium text-ink-soft">
                No books are on sale at the moment. Authors are still writing them — check back, or
                read something from your own library in the meantime.
              </p>
              <Link
                to="/library"
                className="flex h-11 items-center rounded-full border border-line px-5 text-label_Large font-semibold text-ink"
              >
                Go to my library
              </Link>
            </>
          )}
        </div>
      ) : (
        <>
          <ul className="-mx-2 grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4">
            {books.map((book) => (
              <Listing key={book._id} book={book} />
            ))}
          </ul>

          {left > 0 && (
            <button
              type="button"
              onClick={showMore}
              disabled={more}
              className="h-11 self-center rounded-full border border-line px-6 text-label_Large font-semibold text-ink disabled:opacity-60"
            >
              {more ? 'Loading…' : `Show more (${left} left)`}
            </button>
          )}
        </>
      )}
    </div>
  );
}
