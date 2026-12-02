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
 * Two of the five steps in the designs — adding a book and pricing it — are
 * not here yet. The stepper says five because that is what an author is
 * walking into, and claiming three would be a smaller lie that gets found out
 * on the next screen.
 */

const TOTAL_STEPS = 5;

/** Bytes, as a person would say them. */
function fileSize(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

const GENRES = ['Fiction', 'Poetry', 'Education', 'Growth', 'Non-fiction', 'Self-help'];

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
      setStep(3);
    } catch (err) {
      setError(err?.response?.data?.message || 'That could not be saved.');
    } finally {
      setSaving(false);
    }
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
                  {GENRES.map((genre) => {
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

          {/*
            A way back to the profile while review is pending.

            Without it, submitting identity made the profile step unreachable
            until a decision came back — so an author's public page kept
            whatever pen name was auto-filled from their legal name, with no
            bio and no genres, for as long as the queue took.
          */}
          {step === 3 && profileExists && (
            <button
              type="button"
              onClick={() => setStep(2)}
              className="h-11 self-center rounded-full border border-line px-5 text-label_Large font-semibold text-ink"
            >
              Edit your author page
            </button>
          )}

          {/* ------------------------------------- 3. waiting, or done */}
          {step >= 3 && (
            <div className="flex flex-col items-center gap-3 py-6 text-center">
              <span
                className={`flex h-12 w-12 items-center justify-center rounded-full ${
                  verified ? 'bg-success/15 text-success' : 'bg-warning/15 text-warning'
                }`}
              >
                <FiCheck size={22} aria-hidden="true" />
              </span>

              <h2 className="text-tittle_Large font-bold text-ink">
                {verified ? 'You are a verified author' : 'Your details are with us'}
              </h2>

              <p className="max-w-sm text-body_Medium text-ink-soft">
                {verified
                  ? 'You can publish books on ReadHub. Adding a book and setting its price are coming next.'
                  : 'A person reads every submission. We will let you know either way, and if something is wrong we will say what.'}
              </p>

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
