import { useCallback, useEffect, useRef, useState } from 'react';
import { FiArrowRight, FiLock, FiX } from 'react-icons/fi';
import { useLocation, useNavigate } from 'react-router-dom';

import { plansPath } from '../services/billing';
import { onUpgradeNeeded } from '../Util/upgradeSignal';

/**
 * What a reader sees when the server says a feature needs a plan.
 *
 * Mounted once, at the root. It listens to the axios interceptor rather than
 * being called by screens, so a feature gated next year needs no change here
 * and no change at its call site — the refusal already carries everything
 * this needs to say.
 *
 * It shows the server's own sentence. The server knows the feature was
 * refused because a community already runs three reading groups; a generic
 * "upgrade to continue" would throw that away and leave the reader guessing
 * what they did wrong.
 *
 * The refusal also says who the ceiling was weighed against, and "See plans"
 * follows it. Three of these features belong to a community rather than to the
 * person who tripped over them, and sending that person to the reader plans
 * would sell them something that changes nothing about the community they were
 * just refused in.
 */

/** Friendly names, for the headline. The body text comes from the server. */
const FEATURE_TITLES = {
  'buddies.extraActivePairs': 'More reading buddies',
  'buddies.advancedFilters': 'Advanced buddy matching',
  'communities.create': 'More communities of your own',
  'communities.unlimitedGroups': 'More reading groups',
  'communities.customCover': 'A custom community cover',
  'reader.offlineDownloads': 'More offline books',
  'insights.advancedStatistics': 'Advanced reading statistics',
};

export default function UpgradePrompt() {
  const navigate = useNavigate();
  const location = useLocation();
  const [refusal, setRefusal] = useState(null);

  useEffect(() => onUpgradeNeeded(setRefusal), []);

  const close = useCallback(() => setRefusal(null), []);

  /*
    Any navigation dismisses it.

    A modal that outlives the screen it was raised on is a bug, and the case
    that matters is a reader tapping "See plans": the prompt must not still be
    covering the very page it sent them to.

    Adjusted during render rather than in an effect. This is React's own
    pattern for resetting state when something it depends on changes, and it
    avoids the extra render pass an effect would cost -- the prompt would
    otherwise flash on the new screen before clearing.
  */
  const [lastPath, setLastPath] = useState(location.pathname);
  if (location.pathname !== lastPath) {
    setLastPath(location.pathname);
    if (refusal) setRefusal(null);
  }

  const dialogRef = useRef(null);
  const returnFocusTo = useRef(null);

  /*
    Keyboard and screen-reader handling.

    `aria-modal` tells assistive technology the rest of the page is
    unavailable, which is a promise this has to keep: focus moves into the
    dialog when it opens, Tab cycles inside it, Escape closes it, and focus
    returns to whatever the reader was on. Without the move, a 402 announces
    nothing at all -- the prompt simply appears, silently, somewhere the
    keyboard has not been.
  */
  useEffect(() => {
    if (!refusal) return undefined;

    returnFocusTo.current = document.activeElement;
    // The dialog itself takes focus, so the heading is read before the
    // buttons rather than a button being announced out of context.
    dialogRef.current?.focus();

    const onKey = (event) => {
      if (event.key === 'Escape') {
        close();
        return;
      }
      if (event.key !== 'Tab') return;

      const focusable = dialogRef.current?.querySelectorAll(
        'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])',
      );
      if (!focusable?.length) return;

      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      const on = document.activeElement;

      if (event.shiftKey && (on === first || on === dialogRef.current)) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && on === last) {
        event.preventDefault();
        first.focus();
      }
    };

    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      // Back where they were, if it is still on the page.
      const target = returnFocusTo.current;
      if (target instanceof HTMLElement && document.contains(target)) target.focus();
    };
  }, [refusal, close]);

  if (!refusal) return null;

  const title = FEATURE_TITLES[refusal.feature] ?? 'This needs a plan';

  /*
    Where the offer actually lives.

    `plansPath` falls back to `/plans` whenever the refusal names no subject,
    which is every reader-weighed one — the absence is the server saying "the
    caller", not a gap to fill in with a guess.

    `close()` first, rather than relying on the dismiss-on-navigation above:
    that watches `location.pathname`, and a reader already on `/plans` who is
    sent to `/plans?for=community&...` never changes pathname at all. The
    prompt would have stayed up over the page it had just opened.
  */
  const seePlans = () => {
    close();
    navigate(plansPath(refusal));
  };

  return (
    <div className="fixed inset-0 z-[100] flex items-end justify-center p-0 sm:items-center sm:p-6">
      {/* The backdrop is its own node, not the dialog: a dialog spanning the
          whole viewport reports the wrong bounds to assistive technology. */}
      <div className="absolute inset-0 bg-black/50" aria-hidden="true" onClick={close} />

      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="upgrade-prompt-title"
        tabIndex={-1}
        className="relative flex max-h-[85dvh] w-full max-w-md flex-col gap-4 overflow-y-auto rounded-t-2xl bg-surface p-6 outline-none sm:rounded-2xl"
        style={{
          // The codebase's own fix for the home indicator, which a 24px
          // bottom padding sits underneath on an iPhone.
          paddingBottom: 'max(env(safe-area-inset-bottom), 1.5rem)',
        }}
      >
        <div className="flex items-start justify-between gap-3">
          <span className="flex items-center gap-3">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-brand/15">
              <FiLock className="text-brand" size={18} aria-hidden="true" />
            </span>
            <h2 id="upgrade-prompt-title" className="text-tittle_Medium font-bold text-ink">
              {title}
            </h2>
          </span>

          <button
            type="button"
            onClick={close}
            aria-label="Close"
            className="shrink-0 rounded-full p-1 text-ink-faint transition-colors hover:text-ink"
          >
            <FiX size={20} />
          </button>
        </div>

        {/* The server's sentence, not ours: it knows what was actually refused. */}
        <p className="text-body_Medium text-ink-soft">
          {refusal.message ?? 'A plan is needed for this. Nothing has been changed.'}
        </p>

        {/*
          The ceiling, when one was hit. The server sends `limit` precisely so
          this can say what the number was rather than "you have reached your
          limit"; 0 means the feature is not included at all, which the
          message above already explains.
        */}
        {typeof refusal.limit === 'number' && refusal.limit > 0 && (
          <p className="text-label_Medium text-ink-faint">Your current limit is {refusal.limit}.</p>
        )}

        <div className="flex flex-col-reverse gap-2 pt-1 sm:flex-row sm:justify-end">
          <button
            type="button"
            onClick={close}
            className="h-11 rounded-full border border-line px-5 text-label_Large text-ink-soft transition-colors hover:text-ink"
          >
            Not now
          </button>
          <button
            type="button"
            onClick={seePlans}
            className="flex h-11 items-center justify-center gap-2 rounded-full px-5 text-label_Large font-semibold text-white"
            style={{ backgroundColor: 'var(--brand-500)' }}
          >
            See plans <FiArrowRight size={16} aria-hidden="true" />
          </button>
        </div>
      </div>
    </div>
  );
}
