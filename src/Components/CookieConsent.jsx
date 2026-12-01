import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';

/**
 * The cookie notice.
 *
 * ReadHub sets one kind of cookie that matters here: the refresh token that
 * keeps somebody signed in. That is strictly necessary — without it the app
 * cannot do the thing the person came for — and under both GDPR and the NDPR a
 * strictly necessary cookie does not need consent. What it does need is to be
 * disclosed.
 *
 * So this is a notice with an acknowledgement, not a consent gate with
 * Accept/Reject. A Reject button here would be theatre: there is nothing to
 * switch off, and offering a choice that changes nothing is worse than
 * offering none. If analytics or advertising cookies are ever added, this
 * becomes a real consent dialog with real toggles, and the stored shape below
 * is versioned so that day forces a fresh decision rather than inheriting an
 * acknowledgement of something else.
 */

const STORAGE_KEY = 'rh_cookie_notice';

/*
  Bump when what we store changes.

  An acknowledgement of "we keep you signed in" is not an acknowledgement of
  "we track you across sites". Changing this number is what makes the notice
  come back instead of quietly inheriting the old answer.
*/
const NOTICE_VERSION = 1;

function alreadyAcknowledged() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return false;
    return JSON.parse(raw)?.version === NOTICE_VERSION;
  } catch {
    // Private mode, or storage blocked. Show the notice rather than assume
    // consent we cannot prove we were given.
    return false;
  }
}

export default function CookieConsent() {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    /*
      Checked after mount, never during render.

      localStorage is not available while a component renders on some
      browsers, and reading it during render would also mean the banner
      flashes for everybody who has already dismissed it.
    */
    if (!alreadyAcknowledged()) setOpen(true);
  }, []);

  const dismiss = () => {
    setOpen(false);
    try {
      localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({ version: NOTICE_VERSION, at: new Date().toISOString() }),
      );
    } catch {
      // Dismissing it for this visit still matters, even if we cannot
      // remember the choice for the next one.
    }
  };

  if (!open) return null;

  return (
    <div
      role="region"
      aria-label="Cookie notice"
      className="fixed inset-x-0 bottom-0 z-[70] p-3 sm:p-4"
    >
      {/*
        One fixed treatment, not the app's theme tokens.

        This notice appears on two surfaces with different rules: the app,
        which follows light or dark, and the landing page, which is locked
        light so it renders the same everywhere. Using `bg-surface` meant a
        visitor on a dark-mode phone got a dark bar sitting on a light page.
        A notice that looks deliberate on both grounds is worth more than one
        that matches whichever theme happened to resolve.
      */}
      <div
        className="mx-auto flex max-w-3xl flex-col gap-3 rounded-xl p-4 shadow-lg sm:flex-row sm:items-center sm:gap-4"
        style={{ backgroundColor: '#0f1a2e', border: '1px solid rgb(255 255 255 / 0.1)' }}
      >
        <p className="min-w-0 flex-1 text-body_Small leading-relaxed" style={{ color: '#a9b6cb' }}>
          We use a cookie to keep you signed in. It is needed for ReadHub to work and we do not use
          cookies to track you or to advertise.{' '}
          <Link
            to="/privacy"
            className="font-semibold hover:underline"
            style={{ color: '#7fb0ff' }}
          >
            Read the privacy policy
          </Link>
          .
        </p>

        <button
          type="button"
          onClick={dismiss}
          className="shrink-0 rounded-full px-5 py-2.5 text-body_Small font-semibold text-white transition-opacity hover:opacity-90"
          style={{ backgroundColor: '#2563eb' }}
        >
          Got it
        </button>
      </div>
    </div>
  );
}
