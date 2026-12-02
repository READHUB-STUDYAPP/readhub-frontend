import { useCallback, useEffect, useRef, useState } from 'react';
import { FiCheck, FiFileText, FiUploadCloud, FiX } from 'react-icons/fi';
import { useNavigate } from 'react-router-dom';
import { toast } from 'react-toastify';

import {
  ACCEPTED_DOCUMENT_TYPES,
  authorsApi,
  ID_TYPES,
  MAX_DOCUMENT_BYTES,
} from '../../services/authors';
import { formatMoney } from '../../services/billing';
import {
  ACCEPTED_BOOK_TYPES,
  ACCEPTED_COVER_TYPES,
  authorListingApi,
  BOOK_GENRES,
  BOOK_LANGUAGES,
  nairaToMinor,
} from '../../services/listings';

/**
 * Author setup.
 *
 * Identity first, profile second — the order the designs use, and the right
 * one: somebody should find out whether they can sell here before they spend
 * an afternoon writing their shop window. The backend allows the document to
 * be uploaded before a profile exists for exactly this reason.
 *
 * The document never passes through ReadHub. The server mints a short-lived
 * presigned PUT into a private bucket and the browser writes the file straight
 * there, so an identity document is never in our logs, our memory or our temp
 * directory. What comes back is an object key, which opens nothing without
 * credentials.
 *
 * Steps three and four — adding a book and pricing it — are only reachable
 * once the author is verified, because the server refuses a listing from
 * anybody who is not. An author still waiting goes straight to the last step
 * rather than being shown a form that would be rejected.
 *
 * The price split on step four is asked of the server on every change and
 * never worked out here. It is the platform's half of a deal with the author,
 * so the number they agree to has to be the number the server produced; a
 * copy of the rule in this file would drift from it the first time the
 * commission rate moved, and the author would be reading a promise nobody
 * made.
 */

const TOTAL_STEPS = 5;

/** A courtesy ceiling, the same shape as the identity one: a presigned PUT
    carries no size condition, so this stops an honest mistake rather than an
    attack. */
const MAX_COVER_BYTES = 5 * 1024 * 1024;
const MAX_BOOK_BYTES = 50 * 1024 * 1024;

/*
  Naira, named once.

  The currency travels with the amount everywhere it goes — a price is an
  integer of minor units and a currency code, never a bare number — and this
  is the only place the default is written down.
*/
const CURRENCY = 'NGN';

/** Bytes, as a person would say them. */
function fileSize(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}


/**
 * An amount, or a visible admission that we cannot read it.
 *
 * `formatMoney` returns null rather than zero for an unreadable amount, and
 * that distinction has to survive to the screen. An author shown "₦0" where
 * their earnings should be would believe they are selling for nothing; shown
 * "unknown", they know to look again.
 */
function Money({ amountMinor, currency }) {
  const text = formatMoney(amountMinor, currency);
  if (text === null) return <span className="text-warning">unknown</span>;
  return <>{text}</>;
}

/** The step rail across the top. */
function Stepper({ step }) {
  return (
    <div className="flex flex-col gap-2">
      <span className="text-label_Small text-ink-faint">{`Step ${step} of ${TOTAL_STEPS}`}</span>
      <div className="flex gap-1.5" aria-hidden="true">
        {Array.from({ length: TOTAL_STEPS }, (_, index) => (
          <span
            key={index}
            className={`h-1 flex-1 rounded-full ${
              index < step ? 'bg-brand' : 'bg-surface-variant'
            }`}
          />
        ))}
      </div>
    </div>
  );
}

/** What happens after they submit — the sidebar from the designs. */
function WhatHappensNext({ submitted, reviewing, verified }) {
  const rows = [
    { label: 'Details submitted', done: submitted },
    { label: 'Under review', done: reviewing },
    { label: 'Verified author badge', done: verified },
  ];

  return (
    <aside className="flex h-fit flex-col gap-3 rounded-xl border border-line bg-surface-variant p-4">
      <h2 className="text-label_Large font-semibold text-ink">What happens next</h2>
      <ol className="flex flex-col gap-3">
        {rows.map((row) => (
          <li key={row.label} className="flex items-center gap-2.5">
            <span
              className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full ${
                row.done ? 'bg-success/20 text-success' : 'bg-surface text-ink-faint'
              }`}
            >
              <FiCheck size={12} aria-hidden="true" />
            </span>
            <span className={`text-body_Small ${row.done ? 'text-ink' : 'text-ink-faint'}`}>
              {row.label}
            </span>
          </li>
        ))}
      </ol>
      <p className="text-label_Small text-ink-faint">
        A person reads every submission. We will tell you either way, and if something is wrong we
        will say what.
      </p>
    </aside>
  );
}

export default function AuthorSetup() {
  const navigate = useNavigate();
  const fileInput = useRef(null);

  const [step, setStep] = useState(1);
  const [loading, setLoading] = useState(true);
  const [kyc, setKyc] = useState(null);
  const [profileExists, setProfileExists] = useState(false);
  const [error, setError] = useState('');

  // Step 1 — identity
  const [idType, setIdType] = useState('nin');
  const [legalName, setLegalName] = useState('');
  const [publishedWorkUrl, setPublishedWorkUrl] = useState('');
  const [file, setFile] = useState(null);
  const [documentKey, setDocumentKey] = useState('');
  const [progress, setProgress] = useState(0);
  const [uploading, setUploading] = useState(false);

  // Step 2 — the public profile
  const [penName, setPenName] = useState('');
  const [bio, setBio] = useState('');
  const [genres, setGenres] = useState([]);
  const [location, setLocation] = useState('');
  const [saving, setSaving] = useState(false);

  // Step 3 — the book itself
  const coverInput = useRef(null);
  const manuscriptInput = useRef(null);
  const [cover, setCover] = useState(null);
  const [coverUrl, setCoverUrl] = useState('');
  const [manuscript, setManuscript] = useState(null);
  const [manuscriptUrl, setManuscriptUrl] = useState('');
  const [bookTitle, setBookTitle] = useState('');
  const [bookGenre, setBookGenre] = useState('');
  const [bookLanguage, setBookLanguage] = useState('English');
  const [pageCount, setPageCount] = useState('');
  const [bookId, setBookId] = useState('');
  // '' | 'cover' | 'manuscript' | 'saving' — also the label on the button.
  const [bookBusy, setBookBusy] = useState('');
  const [bookProgress, setBookProgress] = useState(0);

  // Step 4 — the price
  const [priceText, setPriceText] = useState('');
  const [freePreview, setFreePreview] = useState(false);
  const [split, setSplit] = useState(null);
  const [splitLoading, setSplitLoading] = useState(false);
  const [splitError, setSplitError] = useState('');
  const [publishing, setPublishing] = useState('');
  // What they did on step 4, so the last step can say so rather than guess.
  const [listingOutcome, setListingOutcome] = useState('');

  const priceMinor = nairaToMinor(priceText);

  const load = useCallback(async () => {
    try {
      /*
        Not swallowed per call.

        An earlier version caught each rejection into `null`, which made the
        outer catch unreachable: with the API down, an author who already had
        a submission under review was shown a pristine upload form and sent a
        second photograph of their passport for a 409.
      */
      const [status, profile] = await Promise.all([authorsApi.kycStatus(), authorsApi.me()]);
      setKyc(status);
      setProfileExists(Boolean(profile));

      if (profile) {
        setPenName(profile.penName ?? '');
        setBio(profile.bio ?? '');
        setGenres(profile.genres ?? []);
        setLocation(profile.location ?? '');
      }

      /*
        Where to land, decided by what has actually happened.

        The ordering matters and an earlier version got it wrong: "a profile
        exists" was treated as "identity is done", so somebody whose
        submission had failed after their profile was created landed on step
        2, filled it in, clicked Continue, and was told their details were
        with us. Nothing had been submitted and the queue was empty. They
        would have waited forever.

        Identity is the only thing that gates selling, so the absence of a
        submission always wins.
      */
      const submissionStatus = status?.submission?.status;

      if (status?.status === 'verified') setStep(3);
      else if (!submissionStatus || submissionStatus === 'rejected') setStep(1);
      else setStep(2);

      setError('');
    } catch {
      setError('Could not load your author setup. Reload the page rather than starting again.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const pickFile = (chosen) => {
    setError('');
    if (!chosen) return;

    if (!ACCEPTED_DOCUMENT_TYPES.includes(chosen.type)) {
      setError('Send a photo of your ID as a JPG, PNG, WebP, HEIC or PDF.');
      return;
    }
    if (chosen.size > MAX_DOCUMENT_BYTES) {
      setError(`That file is ${fileSize(chosen.size)}. The limit is 5 MB.`);
      return;
    }

    setFile(chosen);
    setDocumentKey('');
    setProgress(0);
  };

  const upload = async () => {
    setUploading(true);
    setError('');
    try {
      const key = await authorsApi.uploadDocument(file, setProgress);
      setDocumentKey(key);
    } catch (err) {
      setError(err?.response?.data?.message || 'That upload did not finish. Try again.');
      setProgress(0);
    } finally {
      setUploading(false);
    }
  };

  const submitIdentity = async () => {
    if (!legalName.trim()) return setError('Enter the name exactly as it appears on the ID.');
    if (!documentKey) return setError('Upload a photo of your ID first.');

    setSaving(true);
    setError('');
    try {
      /*
        The profile is created alongside, because a submission belongs to one.
        The pen name defaults to the legal name and is edited on the next step
        — an author should not have to invent a public identity before they
        are allowed to prove a private one.

        Everything is sent, not just the name. The server `$set`s each field
        and coerces an absent array to `[]`, so a resubmission that sent only
        the name silently erased the genres an author picked the first time
        round — and the reload afterwards read the emptied profile back, which
        made the loss invisible.
      */
      await authorsApi.saveProfile({
        penName: penName.trim() || legalName.trim(),
        bio: bio.trim(),
        genres,
        location: location.trim(),
      });

      await authorsApi.submitKyc({
        idType,
        legalName: legalName.trim(),
        documentKey,
        publishedWorkUrl: publishedWorkUrl.trim() || undefined,
      });

      toast.success('Your details are with us.');
      await load();
      setStep(2);
    } catch (err) {
      setError(err?.response?.data?.message || 'That could not be submitted.');
    } finally {
      setSaving(false);
    }
  };

  const saveProfile = async () => {
    if (!penName.trim()) return setError('Readers need a name to find you by.');

    setSaving(true);
    setError('');
    try {
      await authorsApi.saveProfile({
        penName: penName.trim(),
        bio: bio.trim(),
        genres,
        location: location.trim(),
      });
      toast.success('Your author page is saved.');
      /*
        Only a verified author can list a book — the server returns 403 to
        everybody else. Sending somebody still in the queue to the upload
        form would be inviting them to fill in a page that cannot be
        submitted, so they go to the last step instead.
      */
      setStep(kyc?.status === 'verified' ? 3 : 5);
    } catch (err) {
      setError(err?.response?.data?.message || 'That could not be saved.');
    } finally {
      setSaving(false);
    }
  };

  /* ------------------------------------------------------ 3. add a book */

  // A local preview, revoked when it is replaced. Object URLs are not
  // garbage-collected on their own, and an author trying three covers would
  // otherwise leave three images pinned in memory for the session.
  const [coverPreview, setCoverPreview] = useState('');
  useEffect(() => {
    if (!cover) {
      setCoverPreview('');
      return undefined;
    }
    const url = URL.createObjectURL(cover);
    setCoverPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [cover]);

  const pickCover = (chosen) => {
    setError('');
    if (!chosen) return;
    if (!ACCEPTED_COVER_TYPES.includes(chosen.type)) {
      setError('A cover is a JPG, PNG or WebP.');
      return;
    }
    if (chosen.size > MAX_COVER_BYTES) {
      setError(`That cover is ${fileSize(chosen.size)}. The limit is 5 MB.`);
      return;
    }
    setCover(chosen);
    // The uploaded copy no longer matches the chosen file, so it is dropped
    // rather than left to be attached to a book it is not the cover of.
    setCoverUrl('');
  };

  const pickManuscript = (chosen) => {
    setError('');
    if (!chosen) return;
    if (!ACCEPTED_BOOK_TYPES.includes(chosen.type)) {
      setError('Send the book as a PDF, EPUB, Word document or plain text.');
      return;
    }
    if (chosen.size > MAX_BOOK_BYTES) {
      setError(`That file is ${fileSize(chosen.size)}. The limit is 50 MB.`);
      return;
    }
    setManuscript(chosen);
    setManuscriptUrl('');
  };

  /**
   * Uploads whatever is not uploaded yet, then creates the book.
   *
   * Each result is kept in state, so a failure at the last hop does not make
   * the author send a 40MB manuscript up the wire a second time.
   */
  const continueToPrice = async () => {
    if (!bookTitle.trim()) return setError('Give the book its title.');
    if (!cover && !coverUrl) return setError('Readers need a cover to recognise the book by.');
    if (!manuscript && !manuscriptUrl) return setError('Choose the book file itself.');

    const pages = Number(pageCount);
    if (!Number.isInteger(pages) || pages < 1) {
      return setError('How many pages is it? A whole number.');
    }

    setError('');
    try {
      let coverAt = coverUrl;
      if (!coverAt) {
        setBookBusy('cover');
        setBookProgress(0);
        coverAt = await authorListingApi.uploadCover(cover, setBookProgress);
        setCoverUrl(coverAt);
      }

      let fileAt = manuscriptUrl;
      if (!fileAt) {
        setBookBusy('manuscript');
        setBookProgress(0);
        fileAt = await authorListingApi.uploadManuscript(manuscript, setBookProgress);
        setManuscriptUrl(fileAt);
      }

      setBookBusy('saving');
      const book = await authorListingApi.create({
        title: bookTitle.trim(),
        coverImageUrl: coverAt,
        fileUrl: fileAt,
        pages,
      });

      /*
        No id, no pricing step. A listing is submitted against a book id, so
        advancing without one would walk the author through choosing a price
        and then fail on "book not found" at the last click, with the upload
        already done and nothing to point at.
      */
      if (!book?._id) throw new Error('That book was saved without an id. Try again.');

      setBookId(book._id);
      setStep(4);
    } catch (err) {
      setError(
        err?.response?.data?.message ||
          err?.response?.data?.error ||
          // Only for the errors raised here, which carry a sentence worth
          // showing. An axios failure's own `message` is "Request failed with
          // status code 500", which tells an author nothing.
          (err?.response ? '' : err?.message) ||
          'That book could not be saved. Try again.',
      );
    } finally {
      setBookBusy('');
      setBookProgress(0);
    }
  };

  /* ---------------------------------------------------- 4. set the price */

  /*
    The split, from the server, on every change.

    Debounced so typing "3500" is one question rather than four, and aborted
    on the next keystroke so a slow answer for "35" cannot land after the
    answer for "3500" and show the author the wrong earnings.
  */
  useEffect(() => {
    if (step !== 4 || priceMinor === null) {
      setSplit(null);
      setSplitError('');
      return undefined;
    }

    const controller = new AbortController();
    const timer = setTimeout(async () => {
      setSplitLoading(true);
      try {
        const result = await authorListingApi.priceSplit(
          { priceMinor, currency: CURRENCY },
          { signal: controller.signal },
        );
        setSplit(result);
        setSplitError('');
      } catch (err) {
        if (controller.signal.aborted) return;
        setSplit(null);
        /*
          Deliberately not computed here as a fallback.

          Showing a split this screen invented would be telling the author
          what they will earn on the platform's behalf, and the moment the
          commission rate changed it would be wrong. Better a gap with an
          explanation than a confident wrong number.
        */
        setSplitError(
          err?.response?.data?.message ||
            'We could not work out your share just now. Your price is still fine to save.',
        );
      } finally {
        if (!controller.signal.aborted) setSplitLoading(false);
      }
    }, 400);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [step, priceMinor]);

  const finishListing = async (asDraft) => {
    if (priceMinor === null) {
      return setError('Enter a price in naira. Use 0 for a free book.');
    }

    setPublishing(asDraft ? 'draft' : 'publish');
    setError('');
    try {
      await authorListingApi.submit({
        bookId,
        genre: bookGenre || undefined,
        language: bookLanguage || undefined,
        priceMinor,
        currency: CURRENCY,
        draft: asDraft,
      });

      setListingOutcome(asDraft ? 'draft' : 'pending');
      toast.success(asDraft ? 'Saved as a draft.' : 'Your book is with us for review.');
      setStep(5);
    } catch (err) {
      setError(err?.response?.data?.message || 'That listing could not be saved.');
    } finally {
      setPublishing('');
    }
  };

  /**
   * A clean step three for the next book.
   *
   * Every field is cleared, `bookId` above all: leaving the last book's id in
   * place would make "add another book" re-list the previous one at the new
   * price, quietly replacing a listing the author had already had approved.
   */
  const startAnotherBook = () => {
    setListingOutcome('');
    setBookId('');
    setCover(null);
    setCoverUrl('');
    setManuscript(null);
    setManuscriptUrl('');
    setBookTitle('');
    setBookGenre('');
    setPageCount('');
    setPriceText('');
    setSplit(null);
    setSplitError('');
    setFreePreview(false);
    setError('');
    setStep(3);
  };

  if (loading) {
    return (
      <div className="mx-auto w-full max-w-4xl px-4 py-10">
        <div className="h-64 animate-pulse rounded-xl bg-surface-variant" />
      </div>
    );
  }

  const submission = kyc?.submission ?? null;
  const verified = kyc?.status === 'verified';

  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-6 px-4 py-6">
      <div className="flex flex-col gap-1">
        <h1 className="text-headline_Small font-extrabold text-ink">Author setup</h1>
        <p className="text-body_Medium text-ink-soft">
          Sell your books and talk to readers on ReadHub.
        </p>
      </div>

      <Stepper step={step} />

      {error && (
        <p
          role="alert"
          className="rounded-lg border border-danger/30 bg-danger/10 p-4 text-body_Medium text-danger"
        >
          {error}
        </p>
      )}

      {submission?.status === 'rejected' && step === 1 && (
        <p className="rounded-lg border border-warning/30 bg-warning/10 p-4 text-body_Medium text-ink">
          <strong className="font-semibold">We could not verify you last time.</strong>{' '}
          {submission.rejectionReason} Send it again once that is sorted.
        </p>
      )}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[1fr_280px]">
        <div className="flex min-w-0 flex-col gap-5 rounded-xl border border-line bg-surface p-5">
          {/* ------------------------------------------- 1. identity */}
          {step === 1 && (
            <>
              <div className="flex flex-col gap-1">
                <h2 className="text-tittle_Large font-bold text-ink">
                  Verify your author identity
                </h2>
                <p className="text-body_Medium text-ink-soft">
                  This is how ReadHub knows an author is real before their books go on sale. Your ID
                  is stored privately, is seen only by the person reviewing it, and is deleted after
                  the review.
                </p>
              </div>

              <label className="flex flex-col gap-1">
                <span className="text-label_Medium text-ink-soft">Which ID are you sending?</span>
                <select
                  value={idType}
                  onChange={(event) => setIdType(event.target.value)}
                  className="h-11 rounded-lg border border-line bg-surface px-3 text-body_Medium text-ink outline-none focus:border-brand"
                >
                  {ID_TYPES.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </select>
              </label>

              <label className="flex flex-col gap-1">
                <span className="text-label_Medium text-ink-soft">Name, exactly as on the ID</span>
                <input
                  value={legalName}
                  onChange={(event) => setLegalName(event.target.value)}
                  placeholder="Chidera Obi"
                  className="h-11 rounded-lg border border-line bg-surface px-3 text-body_Medium text-ink outline-none focus:border-brand"
                />
              </label>

              {/* Upload a valid ID */}
              <div className="flex flex-col gap-2">
                <span className="text-label_Medium text-ink-soft">Upload a valid ID</span>

                {file ? (
                  <div className="flex items-center gap-3 rounded-lg border border-line bg-surface-variant p-3">
                    <FiFileText className="shrink-0 text-brand" size={18} aria-hidden="true" />
                    <span className="flex min-w-0 flex-1 flex-col">
                      <span className="truncate text-body_Small text-ink">{file.name}</span>
                      <span className="text-label_Small text-ink-faint">
                        {fileSize(file.size)}
                        {documentKey ? ' · uploaded' : uploading ? ` · ${progress}%` : ''}
                      </span>
                    </span>
                    {!uploading && (
                      <button
                        type="button"
                        onClick={() => {
                          setFile(null);
                          setDocumentKey('');
                        }}
                        aria-label="Remove this file"
                        /* -m-2/p-2 keeps the hit area at 44px without growing
                           the icon, per the codebase's own touch guidance. */
                        className="-m-2 shrink-0 rounded-full p-2 text-ink-faint hover:text-ink"
                      >
                        <FiX size={16} />
                      </button>
                    )}
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => fileInput.current?.click()}
                    className="flex flex-col items-center gap-2 rounded-lg border border-dashed border-line p-6 text-center transition-colors hover:border-brand"
                  >
                    <FiUploadCloud className="text-ink-faint" size={24} aria-hidden="true" />
                    <span className="text-body_Medium text-ink">Choose a file</span>
                    <span className="text-label_Small text-ink-faint">
                      JPG, PNG or PDF, up to 5 MB
                    </span>
                  </button>
                )}

                <input
                  ref={fileInput}
                  type="file"
                  accept={ACCEPTED_DOCUMENT_TYPES.join(',')}
                  className="hidden"
                  onChange={(event) => {
                    pickFile(event.target.files?.[0]);
                    // Cleared so choosing the SAME path again still fires a
                    // change: otherwise somebody who shrinks an oversized file
                    // and re-picks it sees nothing happen at all.
                    event.target.value = '';
                  }}
                />

                {uploading && (
                  <div
                    role="progressbar"
                    aria-valuenow={progress}
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-label="Uploading your ID"
                    className="h-1.5 w-full overflow-hidden rounded-full bg-surface-variant"
                  >
                    <span
                      className="block h-full rounded-full bg-brand transition-[width]"
                      style={{ width: `${progress}%` }}
                    />
                  </div>
                )}

                {file && !documentKey && (
                  <button
                    type="button"
                    onClick={upload}
                    disabled={uploading}
                    className="h-11 rounded-full border border-line text-label_Large font-semibold text-ink disabled:opacity-60"
                  >
                    {uploading ? `Uploading… ${progress}%` : 'Upload this ID'}
                  </button>
                )}
              </div>

              <label className="flex flex-col gap-1">
                <span className="text-label_Medium text-ink-soft">
                  Link to your published work <span className="text-ink-faint">(optional)</span>
                </span>
                <input
                  value={publishedWorkUrl}
                  onChange={(event) => setPublishedWorkUrl(event.target.value)}
                  placeholder="https://"
                  inputMode="url"
                  className="h-11 rounded-lg border border-line bg-surface px-3 text-body_Medium text-ink outline-none focus:border-brand"
                />
              </label>

              <button
                type="button"
                onClick={submitIdentity}
                disabled={saving || uploading}
                className="h-11 rounded-full text-label_Large font-semibold text-white disabled:opacity-60"
                style={{ backgroundColor: 'var(--brand-500)' }}
              >
                {saving ? 'Submitting…' : 'Submit for review'}
              </button>
            </>
          )}

          {/* -------------------------------------------- 2. profile */}
          {step === 2 && (
            <>
              <div className="flex flex-col gap-1">
                <h2 className="text-tittle_Large font-bold text-ink">Create your profile</h2>
                <p className="text-body_Medium text-ink-soft">
                  Readers see this on your author page.
                </p>
              </div>

              <label className="flex flex-col gap-1">
                <span className="text-label_Medium text-ink-soft">Author name</span>
                <input
                  value={penName}
                  onChange={(event) => setPenName(event.target.value)}
                  placeholder="Chidera Obi"
                  className="h-11 rounded-lg border border-line bg-surface px-3 text-body_Medium text-ink outline-none focus:border-brand"
                />
                {/*
                  Changing a verified author's name sends them back for review
                  on the server. Said here, because the alternative is finding
                  out when your books stop selling.
                */}
                {verified && (
                  <span className="text-label_Small text-warning">
                    Changing your author name means we have to verify you again, and your books stop
                    selling until we do.
                  </span>
                )}
              </label>

              <label className="flex flex-col gap-1">
                <span className="text-label_Medium text-ink-soft">Short bio</span>
                <textarea
                  value={bio}
                  onChange={(event) => setBio(event.target.value)}
                  rows={3}
                  placeholder="I write literary fiction about family and place."
                  className="rounded-lg border border-line bg-surface p-3 text-body_Medium text-ink outline-none focus:border-brand"
                />
              </label>

              <fieldset className="flex flex-col gap-2">
                <legend className="pb-1 text-label_Medium text-ink-soft">Genres</legend>
                <div className="flex flex-wrap gap-2">
                  {BOOK_GENRES.map((genre) => {
                    const on = genres.includes(genre);
                    return (
                      <button
                        key={genre}
                        type="button"
                        aria-pressed={on}
                        onClick={() =>
                          setGenres((current) =>
                            on ? current.filter((item) => item !== genre) : [...current, genre],
                          )
                        }
                        className={`h-9 rounded-full border px-4 text-label_Medium transition-colors ${
                          on
                            ? 'border-brand bg-brand/10 font-semibold text-brand'
                            : 'border-line text-ink-soft hover:text-ink'
                        }`}
                      >
                        {genre}
                      </button>
                    );
                  })}
                </div>
              </fieldset>

              <label className="flex flex-col gap-1">
                <span className="text-label_Medium text-ink-soft">Location</span>
                <input
                  value={location}
                  onChange={(event) => setLocation(event.target.value)}
                  placeholder="Lagos, Nigeria"
                  className="h-11 rounded-lg border border-line bg-surface px-3 text-body_Medium text-ink outline-none focus:border-brand"
                />
              </label>

              <button
                type="button"
                onClick={saveProfile}
                disabled={saving}
                className="h-11 rounded-full text-label_Large font-semibold text-white disabled:opacity-60"
                style={{ backgroundColor: 'var(--brand-500)' }}
              >
                {saving ? 'Saving…' : 'Continue'}
              </button>
            </>
          )}

          {/* ------------------------------------------ 3. add a book */}
          {step === 3 && (
            <>
              <div className="flex flex-col gap-1">
                <h2 className="text-tittle_Large font-bold text-ink">Add a book</h2>
                <p className="text-body_Medium text-ink-soft">
                  A person reads every listing before it goes on sale. You set the price next.
                </p>
              </div>

              {/* Cover. Stacks under the preview on a phone rather than
                  squeezing a 112px image and a button onto one 390px row. */}
              <div className="flex flex-col gap-2">
                <span className="text-label_Medium text-ink-soft">Book cover</span>
                <div className="flex flex-col gap-3 sm:flex-row sm:items-start">
                  {coverPreview ? (
                    <img
                      src={coverPreview}
                      alt=""
                      className="h-40 w-28 shrink-0 self-start rounded-lg border border-line object-cover"
                    />
                  ) : (
                    <span className="flex h-40 w-28 shrink-0 items-center justify-center self-start rounded-lg border border-dashed border-line text-ink-faint">
                      <FiUploadCloud size={22} aria-hidden="true" />
                    </span>
                  )}

                  <div className="flex min-w-0 flex-1 flex-col gap-2">
                    <button
                      type="button"
                      onClick={() => coverInput.current?.click()}
                      className="h-11 rounded-full border border-line text-label_Large font-semibold text-ink"
                    >
                      {cover ? 'Choose a different cover' : 'Choose a cover'}
                    </button>
                    {cover && (
                      <span className="truncate text-label_Small text-ink-faint">
                        {cover.name} · {fileSize(cover.size)}
                        {coverUrl ? ' · uploaded' : ''}
                      </span>
                    )}
                    <span className="text-label_Small text-ink-faint">
                      JPG, PNG or WebP, up to 5 MB. A portrait shape looks right beside other books.
                    </span>
                  </div>
                </div>

                <input
                  ref={coverInput}
                  type="file"
                  accept={ACCEPTED_COVER_TYPES.join(',')}
                  className="hidden"
                  onChange={(event) => {
                    pickCover(event.target.files?.[0]);
                    // Cleared so re-picking the same path still fires a change.
                    event.target.value = '';
                  }}
                />
              </div>

              <label className="flex flex-col gap-1">
                <span className="text-label_Medium text-ink-soft">Book title</span>
                <input
                  value={bookTitle}
                  onChange={(event) => setBookTitle(event.target.value)}
                  placeholder="The Harmattan Year"
                  className="h-11 rounded-lg border border-line bg-surface px-3 text-body_Medium text-ink outline-none focus:border-brand"
                />
              </label>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <label className="flex min-w-0 flex-col gap-1">
                  <span className="text-label_Medium text-ink-soft">Genre</span>
                  <select
                    value={bookGenre}
                    onChange={(event) => setBookGenre(event.target.value)}
                    className="h-11 rounded-lg border border-line bg-surface px-3 text-body_Medium text-ink outline-none focus:border-brand"
                  >
                    <option value="">Choose one</option>
                    {BOOK_GENRES.map((genre) => (
                      <option key={genre} value={genre}>
                        {genre}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="flex min-w-0 flex-col gap-1">
                  <span className="text-label_Medium text-ink-soft">Language</span>
                  <select
                    value={bookLanguage}
                    onChange={(event) => setBookLanguage(event.target.value)}
                    className="h-11 rounded-lg border border-line bg-surface px-3 text-body_Medium text-ink outline-none focus:border-brand"
                  >
                    {BOOK_LANGUAGES.map((language) => (
                      <option key={language} value={language}>
                        {language}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              <label className="flex flex-col gap-1">
                <span className="text-label_Medium text-ink-soft">Number of pages</span>
                <input
                  value={pageCount}
                  onChange={(event) => setPageCount(event.target.value.replace(/[^0-9]/g, ''))}
                  inputMode="numeric"
                  placeholder="320"
                  className="h-11 rounded-lg border border-line bg-surface px-3 text-body_Medium text-ink outline-none focus:border-brand"
                />
              </label>

              {/*
                The manuscript is not in the designs for this step, which draw
                only a cover. It is here because a listing describes a book
                that already exists — the server's listing route takes a book
                id — so without a file there is nothing to price or to sell.
              */}
              <div className="flex flex-col gap-2">
                <span className="text-label_Medium text-ink-soft">The book file</span>
                {manuscript ? (
                  <div className="flex items-center gap-3 rounded-lg border border-line bg-surface-variant p-3">
                    <FiFileText className="shrink-0 text-brand" size={18} aria-hidden="true" />
                    <span className="flex min-w-0 flex-1 flex-col">
                      <span className="truncate text-body_Small text-ink">{manuscript.name}</span>
                      <span className="text-label_Small text-ink-faint">
                        {fileSize(manuscript.size)}
                        {manuscriptUrl ? ' · uploaded' : ''}
                      </span>
                    </span>
                    {!bookBusy && (
                      <button
                        type="button"
                        onClick={() => {
                          setManuscript(null);
                          setManuscriptUrl('');
                        }}
                        aria-label="Remove this file"
                        className="-m-2 shrink-0 rounded-full p-2 text-ink-faint hover:text-ink"
                      >
                        <FiX size={16} />
                      </button>
                    )}
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => manuscriptInput.current?.click()}
                    className="flex flex-col items-center gap-2 rounded-lg border border-dashed border-line p-6 text-center transition-colors hover:border-brand"
                  >
                    <FiUploadCloud className="text-ink-faint" size={24} aria-hidden="true" />
                    <span className="text-body_Medium text-ink">Choose the book file</span>
                    <span className="text-label_Small text-ink-faint">
                      PDF, EPUB, Word or text, up to 50 MB
                    </span>
                  </button>
                )}

                <input
                  ref={manuscriptInput}
                  type="file"
                  accept={ACCEPTED_BOOK_TYPES.join(',')}
                  className="hidden"
                  onChange={(event) => {
                    pickManuscript(event.target.files?.[0]);
                    event.target.value = '';
                  }}
                />
              </div>

              {bookBusy && bookBusy !== 'saving' && (
                <div
                  role="progressbar"
                  aria-valuenow={bookProgress}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-label={bookBusy === 'cover' ? 'Uploading the cover' : 'Uploading the book'}
                  className="h-1.5 w-full overflow-hidden rounded-full bg-surface-variant"
                >
                  <span
                    className="block h-full rounded-full bg-brand transition-[width]"
                    style={{ width: `${bookProgress}%` }}
                  />
                </div>
              )}

              <button
                type="button"
                onClick={continueToPrice}
                disabled={Boolean(bookBusy)}
                className="h-11 rounded-full text-label_Large font-semibold text-white disabled:opacity-60"
                style={{ backgroundColor: 'var(--brand-500)' }}
              >
                {bookBusy === 'cover'
                  ? `Uploading the cover… ${bookProgress}%`
                  : bookBusy === 'manuscript'
                    ? `Uploading the book… ${bookProgress}%`
                    : bookBusy === 'saving'
                      ? 'Saving…'
                      : 'Continue to pricing'}
              </button>

              {/*
                The escape. Nothing has been created at this point, so it
                leaves no half-made book behind — and an author who came here
                to get verified should not be held on an upload form to
                finish.
              */}
              <button
                type="button"
                onClick={() => setStep(5)}
                disabled={Boolean(bookBusy)}
                className="h-11 self-center rounded-full px-5 text-label_Large font-semibold text-ink-soft underline disabled:opacity-60"
              >
                Upload a book later
              </button>
            </>
          )}

          {/* --------------------------------------- 4. set your price */}
          {step === 4 && (
            <>
              <div className="flex flex-col gap-1">
                <h2 className="text-tittle_Large font-bold text-ink">Set your price</h2>
                <p className="text-body_Medium text-ink-soft">
                  What a reader pays once for {bookTitle.trim() || 'this book'}. You can change it
                  later; a change sends the listing back for review.
                </p>
              </div>

              <label className="flex flex-col gap-1">
                <span className="text-label_Medium text-ink-soft">Price</span>
                <span className="flex h-11 items-center gap-1 rounded-lg border border-line bg-surface px-3 focus-within:border-brand">
                  <span aria-hidden="true" className="text-body_Medium text-ink-faint">
                    ₦
                  </span>
                  <input
                    value={priceText}
                    onChange={(event) => setPriceText(event.target.value)}
                    inputMode="decimal"
                    placeholder="3500"
                    aria-label="Price in naira"
                    className="min-w-0 flex-1 bg-transparent text-body_Medium text-ink outline-none"
                  />
                </span>
                <span className="text-label_Small text-ink-faint">
                  {/* Zero is a real answer, not an empty field. */}
                  Naira. Enter 0 to give the book away.
                </span>
                {priceText.trim() !== '' && priceMinor === null && (
                  <span className="text-label_Small text-danger">
                    That is not an amount we can read. Digits, and at most two decimal places.
                  </span>
                )}
              </label>

              {/*
                The split, exactly as the server returned it.

                Nothing in this block is multiplied or subtracted here. When
                the request fails the rows are absent and the reason is shown
                — an invented figure would read as a promise.
              */}
              <div className="flex flex-col gap-2 rounded-xl border border-line bg-surface-variant p-4">
                {splitLoading && !split ? (
                  <span className="text-body_Small text-ink-faint">Working out your share…</span>
                ) : split ? (
                  <dl className="flex flex-col gap-2">
                    <div className="flex items-baseline justify-between gap-3">
                      <dt className="text-label_Medium text-ink-soft">Book price</dt>
                      <dd className="text-label_Medium font-semibold text-ink">
                        <Money amountMinor={split.priceMinor} currency={split.currency} />
                      </dd>
                    </div>
                    <div className="flex items-baseline justify-between gap-3">
                      <dt className="text-label_Medium text-ink-soft">
                        ReadHub commission
                        {Number.isFinite(Number(split.commissionBps)) && (
                          <span className="text-ink-faint">
                            {' '}
                            ({Number(split.commissionBps) / 100}%)
                          </span>
                        )}
                      </dt>
                      <dd className="text-label_Medium text-ink">
                        {/* The minus belongs to the sentence, not the number:
                            the amount itself is never negative, and it is not
                            printed at all when we cannot read it. */}
                        {split.commissionMinor > 0 && formatMoney(split.commissionMinor, split.currency) !== null
                          ? '-'
                          : ''}
                        <Money amountMinor={split.commissionMinor} currency={split.currency} />
                      </dd>
                    </div>
                    <div className="flex items-baseline justify-between gap-3 border-t border-line pt-2">
                      <dt className="text-label_Medium text-ink-soft">You earn per sale</dt>
                      <dd className="text-tittle_Medium font-bold text-success">
                        <Money
                          amountMinor={split.authorEarningsMinor}
                          currency={split.currency}
                        />
                      </dd>
                    </div>
                  </dl>
                ) : splitError ? (
                  <span className="text-body_Small text-warning">{splitError}</span>
                ) : (
                  <span className="text-body_Small text-ink-faint">
                    Enter a price and we will show what you keep.
                  </span>
                )}
              </div>

              {/* Free preview */}
              <div className="flex items-start justify-between gap-3">
                <span className="flex min-w-0 flex-col gap-0.5">
                  <span className="text-label_Medium text-ink">Free preview</span>
                  <span className="text-label_Small text-ink-faint">
                    Let readers open the opening pages before they buy.
                  </span>
                  {/*
                    Said out loud rather than left to be discovered. There is
                    no preview on the reader's side yet and nowhere on the
                    book to record this, so a toggle that quietly did nothing
                    would be a promise to an author about how their book is
                    sold.
                  */}
                  {freePreview && (
                    <span className="text-label_Small text-warning">
                      Previews are not open to readers yet. We will turn this on for your book when
                      they are.
                    </span>
                  )}
                </span>

                <button
                  type="button"
                  role="switch"
                  aria-checked={freePreview}
                  aria-label="Free preview"
                  onClick={() => setFreePreview((on) => !on)}
                  className={`relative h-6 w-11 shrink-0 rounded-full transition-colors ${
                    freePreview ? 'bg-brand' : 'border border-line bg-surface-variant'
                  }`}
                >
                  <span className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-[left] ${
                      freePreview ? 'left-[1.375rem]' : 'left-0.5'
                    }`} />
                </button>
              </div>

              <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
                <button
                  type="button"
                  onClick={() => finishListing(true)}
                  disabled={Boolean(publishing)}
                  className="h-11 rounded-full border border-line px-5 text-label_Large font-semibold text-ink disabled:opacity-60"
                >
                  {publishing === 'draft' ? 'Saving…' : 'Save as draft'}
                </button>
                <button
                  type="button"
                  onClick={() => finishListing(false)}
                  disabled={Boolean(publishing)}
                  className="h-11 rounded-full px-5 text-label_Large font-semibold text-white disabled:opacity-60"
                  style={{ backgroundColor: 'var(--brand-500)' }}
                >
                  {publishing === 'publish' ? 'Sending…' : 'Publish book'}
                </button>
              </div>

              <p className="text-label_Small text-ink-faint">
                A draft stays yours and is not shown to anybody, reviewers included.
              </p>
            </>
          )}

          {/*
            A way back to the profile while review is pending.

            Without it, submitting identity made the profile step unreachable
            until a decision came back — so an author's public page kept
            whatever pen name was auto-filled from their legal name, with no
            bio and no genres, for as long as the queue took.
          */}
          {step === 5 && profileExists && (
            <button
              type="button"
              onClick={() => setStep(2)}
              className="h-11 self-center rounded-full border border-line px-5 text-label_Large font-semibold text-ink"
            >
              Edit your author page
            </button>
          )}

          {/* --------------------------------------- 5. waiting, or done */}
          {step === 5 && (
            <div className="flex flex-col items-center gap-3 py-6 text-center">
              <span
                className={`flex h-12 w-12 items-center justify-center rounded-full ${
                  verified ? 'bg-success/15 text-success' : 'bg-warning/15 text-warning'
                }`}
              >
                <FiCheck size={22} aria-hidden="true" />
              </span>

              <h2 className="text-tittle_Large font-bold text-ink">
                {listingOutcome === 'pending'
                  ? 'Your book is with us'
                  : listingOutcome === 'draft'
                    ? 'Saved as a draft'
                    : verified
                      ? 'You are a verified author'
                      : 'Your details are with us'}
              </h2>

              <p className="max-w-sm text-body_Medium text-ink-soft">
                {listingOutcome === 'pending'
                  ? 'A person reads every listing before it goes on sale. We will tell you either way, and if something is wrong we will say what.'
                  : listingOutcome === 'draft'
                    ? 'Nobody else can see it. Come back and publish it whenever you are ready.'
                    : verified
                      ? 'You can publish books on ReadHub whenever you are ready.'
                      : 'A person reads every submission. We will let you know either way, and if something is wrong we will say what.'}
              </p>

              {/* Only once they can actually list something — the server
                  refuses a listing from an unverified author. */}
              {verified && (
                <button
                  type="button"
                  onClick={startAnotherBook}
                  className="h-11 rounded-full border border-line px-6 text-label_Large font-semibold text-ink"
                >
                  {listingOutcome ? 'Add another book' : 'Add a book'}
                </button>
              )}

              <button
                type="button"
                onClick={() => navigate('/profile')}
                className="h-11 rounded-full px-6 text-label_Large font-semibold text-white"
                style={{ backgroundColor: 'var(--brand-500)' }}
              >
                Back to ReadHub
              </button>
            </div>
          )}
        </div>

        <WhatHappensNext
          // A rejected submission is not a submitted one: showing it ticked
          // beside "we could not verify you, send it again" is a contradiction.
          submitted={Boolean(submission) && submission.status !== 'rejected'}
          reviewing={submission?.status === 'pending'}
          verified={verified}
        />
      </div>
    </div>
  );
}
