import { useEffect, useRef, useState } from 'react';
import { FiStar } from 'react-icons/fi';
import { toast } from 'react-toastify';

import { apiEndpoints } from '../../Util/apiEndpoints';
import axiosConfig from '../../Util/axiosConfig';
import { marketplaceApi } from '../../services/marketplace';
import { ReviewStars, Stars } from './parts';

/**
 * What readers have said about a book, and what this one wants to say.
 *
 * Who may write here is the server's decision, and the server's decision is
 * "anybody signed in": `upsertReview` checks that the rating is a whole
 * number from 1 to 5 and that the book exists, and nothing else. It does not
 * ask whether the reader bought the book, or even whether the book is on sale.
 *
 * So the form is offered to every signed-in reader, rather than only to
 * somebody holding `owned`. A gate drawn here and nowhere else would not be a
 * rule — the endpoint is one PUT away for anyone who opens a console — it
 * would be a picture of a rule, and the first person to go round it would
 * find the shelf rating itself while honest readers were refused. If reviews
 * are to be limited to buyers, that belongs in `upsertReview`, and this file
 * follows it the moment it is there.
 */

/** A date as a person would say it, or null if there isn't one. */
function when(iso) {
  if (!iso) return null;
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return null;
  return date.toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' });
}

/**
 * Choosing a rating.
 *
 * Radio buttons under the stars rather than five buttons, because a rating is
 * one choice out of five and that is what a radio group is. The stars are the
 * label; the input is what a keyboard and a screen reader actually operate.
 */
function RatingPicker({ value, onChange, disabled }) {
  return (
    <fieldset className="min-w-0">
      <legend className="text-label_Medium font-semibold text-ink">Your rating</legend>
      <div className="mt-2 flex items-center gap-1">
        {[1, 2, 3, 4, 5].map((score) => (
          <label
            key={score}
            className={`cursor-pointer rounded-md p-1 ${disabled ? 'opacity-60' : ''}`}
          >
            <input
              type="radio"
              name="rating"
              value={score}
              checked={value === score}
              disabled={disabled}
              onChange={() => onChange(score)}
              className="sr-only"
            />
            <span className="sr-only">{`${score} out of 5`}</span>
            <FiStar
              size={26}
              aria-hidden="true"
              className={score <= value ? 'fill-warning text-warning' : 'text-ink-faint'}
            />
          </label>
        ))}
      </div>
    </fieldset>
  );
}

export default function Reviews({ bookId }) {
  const [reviews, setReviews] = useState([]);
  const [average, setAverage] = useState(null);
  const [count, setCount] = useState(0);
  const [myId, setMyId] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [editing, setEditing] = useState(false);
  const [rating, setRating] = useState(0);
  const [body, setBody] = useState('');
  const [saving, setSaving] = useState(false);

  /*
    Which ask owns the list. The book page keeps this mounted while the reader
    walks from one listing to the next, so a slow answer about the previous
    book must not land under the new one's title.
  */
  const requestId = useRef(0);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const mine = (requestId.current += 1);

    (async () => {
      setLoading(true);
      setReviews([]);
      setError('');
      setEditing(false);

      try {
        /*
          Together, and the profile is allowed to fail on its own.

          It is only here to recognise which of these reviews is the reader's
          own, so losing it costs a label and an Edit button rather than the
          whole section. The reviews themselves are what the section is for.
        */
        const [answer, me] = await Promise.all([
          marketplaceApi.reviews(bookId),
          axiosConfig.get(apiEndpoints.USER_PROFILE).catch(() => null),
        ]);
        if (requestId.current !== mine) return;

        setReviews(answer.reviews);
        setAverage(answer.average);
        setCount(answer.count);
        setMyId(String(me?.data?.user?._id ?? ''));
      } catch (err) {
        if (requestId.current !== mine) return;
        setError(err?.response?.data?.message || 'Could not load the reviews just now.');
      } finally {
        if (requestId.current === mine) setLoading(false);
      }
    })();
  }, [bookId, attempt]);

  /*
    The reader's own, if it is in the page we were sent.

    The server returns the fifty most recent, so on a heavily reviewed book an
    old review of the reader's own may not be among them and the button below
    will read "Write a review". Saving still changes the one they already have
    rather than making a second — the endpoint is an upsert and one review per
    reader per book is its rule, not ours — so the worst case is a label, not
    a duplicate.
  */
  const mine = myId ? reviews.find((review) => String(review.user) === myId) : null;
  const others = mine ? reviews.filter((review) => review !== mine) : reviews;

  const open = () => {
    setRating(mine?.rating ?? 0);
    setBody(mine?.body ?? '');
    setEditing(true);
  };

  const save = async (event) => {
    event.preventDefault();
    if (rating < 1) {
      toast.error('Choose a rating from 1 to 5 first.');
      return;
    }

    setSaving(true);
    try {
      await marketplaceApi.saveReview(bookId, { rating, body: body.trim() });
      toast.success(mine ? 'Your review has been changed.' : 'Thanks for your review.');
      /*
        Asked again rather than patched in place. The average and the count
        are the server's running totals, and recomputing them here to save a
        round trip is how the stars on this page start disagreeing with the
        stars on the shelf.
      */
      setAttempt((number) => number + 1);
    } catch (err) {
      toast.error(err?.response?.data?.message || 'That could not be saved just now.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className="flex flex-col gap-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-tittle_Large font-bold text-ink">Reviews</h2>
        <Stars average={average} count={count} />
      </div>

      {editing ? (
        <form
          onSubmit={save}
          className="flex flex-col gap-4 rounded-xl border border-line bg-surface p-4"
        >
          <RatingPicker value={rating} onChange={setRating} disabled={saving} />

          <label className="flex flex-col gap-1.5">
            <span className="text-label_Medium font-semibold text-ink">
              What did you think? <span className="font-normal text-ink-faint">(optional)</span>
            </span>
            <textarea
              value={body}
              onChange={(event) => setBody(event.target.value)}
              rows={4}
              maxLength={2000}
              disabled={saving}
              placeholder="What worked, what did not, who else should read it."
              className="w-full resize-y rounded-xl border border-line bg-surface-variant px-4 py-3 text-body_Medium text-ink outline-none placeholder:text-ink-faint focus:border-brand focus:bg-surface"
            />
          </label>

          {/* Reversed on a phone so the action a thumb reaches first is the
              one that saves, not the one that throws the writing away. */}
          <div className="flex flex-col-reverse gap-2 sm:flex-row">
            <button
              type="button"
              onClick={() => setEditing(false)}
              disabled={saving}
              className="h-11 rounded-full border border-line px-5 text-label_Large font-semibold text-ink-soft disabled:opacity-60"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="h-11 rounded-full px-6 text-label_Large font-semibold text-white disabled:opacity-60"
              style={{ backgroundColor: 'var(--brand-500)' }}
            >
              {saving ? 'Saving…' : mine ? 'Save changes' : 'Post review'}
            </button>
          </div>
        </form>
      ) : (
        <div className="flex flex-col gap-3 rounded-xl border border-line bg-surface p-4">
          {mine ? (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-label_Medium font-semibold uppercase tracking-wide text-ink-faint">
                  Your review
                </p>
                <ReviewStars rating={mine.rating} size={15} />
              </div>
              {mine.body && (
                <p className="whitespace-pre-wrap break-words text-body_Medium text-ink-soft">
                  {mine.body}
                </p>
              )}
            </>
          ) : (
            <p className="text-body_Medium text-ink-soft">
              You have not reviewed this book. Readers deciding whether to buy it will read what you
              write.
            </p>
          )}
          <button
            type="button"
            onClick={open}
            disabled={loading}
            className="h-11 self-start rounded-full border border-line px-5 text-label_Large font-semibold text-ink disabled:opacity-60"
          >
            {mine ? 'Edit your review' : 'Write a review'}
          </button>
        </div>
      )}

      {error ? (
        <div className="flex flex-col items-start gap-3 rounded-xl border border-line bg-surface p-4">
          <p className="text-body_Medium text-ink-soft">{error}</p>
          <button
            type="button"
            onClick={() => setAttempt((number) => number + 1)}
            className="h-11 rounded-full border border-line px-5 text-label_Large font-semibold text-ink"
          >
            Try again
          </button>
        </div>
      ) : loading ? (
        <div className="flex flex-col gap-3">
          {[0, 1].map((key) => (
            <div key={key} className="h-20 animate-pulse rounded-xl bg-surface-variant" />
          ))}
        </div>
      ) : others.length === 0 ? (
        <p className="text-body_Medium text-ink-soft">
          {mine
            ? 'Nobody else has reviewed this book yet.'
            : 'No reviews yet. Yours would be the first.'}
        </p>
      ) : (
        <ul className="flex flex-col gap-3">
          {others.map((review) => (
            <li
              key={review._id}
              className="flex min-w-0 flex-col gap-2 rounded-xl border border-line bg-surface p-4"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                {/* A reader's name can be anything they typed, so it breaks
                    inside the card rather than widening it off a phone. */}
                <p className="min-w-0 break-words text-label_Large font-semibold text-ink">
                  {review.reviewerName || 'A reader'}
                </p>
                <ReviewStars rating={review.rating} size={15} />
              </div>
              {review.body && (
                <p className="whitespace-pre-wrap break-words text-body_Medium text-ink-soft">
                  {review.body}
                </p>
              )}
              {when(review.createdAt) && (
                <p className="text-label_Medium text-ink-faint">{when(review.createdAt)}</p>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
