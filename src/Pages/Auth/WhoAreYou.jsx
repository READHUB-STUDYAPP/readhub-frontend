import { useState } from 'react';
import { FiBookOpen, FiEdit3, FiUser } from 'react-icons/fi';
import { useNavigate } from 'react-router-dom';

/**
 * The first question ReadHub asks.
 *
 * It decides one thing today: whether sign-up is the ordinary one or the
 * author-flavoured one, and where somebody lands afterwards. Student and
 * Reader are recorded and otherwise identical — shipping a distinction
 * nobody has designed is how two onboarding flows appear that neither gets
 * maintained, and storing the answer costs nothing while it waits to be
 * useful.
 *
 * Choosing Author does NOT create a different kind of account. An author is
 * a reader who also has an author profile: one login, one library. The
 * backend has always modelled it that way — `AuthorProfile` is one-to-one
 * with a user — and an author who cannot read on the platform they sell on
 * would be a strange product.
 *
 * The choice is carried to sign-up in the route, not in storage. A reader who
 * abandons the form and comes back later should be asked again rather than
 * silently resuming a decision they have forgotten making.
 */

const CHOICES = [
  {
    value: 'student',
    Icon: FiUser,
    title: 'Student',
    blurb: "I'm in school and want to use the app to study.",
  },
  {
    value: 'reader',
    Icon: FiBookOpen,
    title: 'Reader',
    blurb: 'I want to use the app to read books.',
  },
  {
    value: 'author',
    Icon: FiEdit3,
    title: 'Author',
    blurb: 'I write and I want to publish my books to readers.',
  },
];

export default function WhoAreYou() {
  const navigate = useNavigate();
  const [choice, setChoice] = useState('student');

  const go = () => {
    navigate(`/signup?as=${choice}`);
  };

  return (
    <div className="mx-auto flex min-h-dvh w-full max-w-md flex-col justify-center gap-6 px-4 py-10">
      <div className="flex flex-col items-center gap-2 text-center">
        <h1 className="text-headline_Small font-extrabold text-ink">Welcome to ReadHub Study</h1>
        <p className="text-body_Medium text-ink-soft">
          Who are you? This helps us set the app up the way you will use it.
        </p>
      </div>

      <fieldset className="flex flex-col gap-3">
        <legend className="sr-only">Who are you?</legend>

        {CHOICES.map(({ value, Icon, title, blurb }) => {
          const selected = choice === value;
          return (
            <label
              key={value}
              className={`flex cursor-pointer items-start gap-3 rounded-xl border p-4 transition-colors ${
                selected
                  ? 'border-brand bg-brand/5'
                  : 'border-line bg-surface hover:border-brand/50'
              }`}
            >
              <input
                type="radio"
                name="accountKind"
                value={value}
                checked={selected}
                onChange={() => setChoice(value)}
                className="mt-1 h-4 w-4 shrink-0 accent-[var(--brand-500)]"
              />
              <Icon
                size={20}
                className={`mt-0.5 shrink-0 ${selected ? 'text-brand' : 'text-ink-faint'}`}
                aria-hidden="true"
              />
              <span className="flex min-w-0 flex-col">
                <span className="text-label_Large font-semibold text-ink">{title}</span>
                <span className="text-body_Small text-ink-soft">{blurb}</span>
              </span>
            </label>
          );
        })}
      </fieldset>

      <button
        type="button"
        onClick={go}
        className="h-12 w-full rounded-full text-label_Large font-semibold text-white"
        style={{ backgroundColor: 'var(--brand-500)' }}
      >
        Continue
      </button>

      <p className="text-center text-body_Small text-ink-soft">
        Already have an account?{' '}
        <button
          type="button"
          onClick={() => navigate('/login')}
          className="font-semibold text-brand underline"
        >
          Sign in
        </button>
      </p>

      {/*
        Said plainly, because the designs show a separate "Create your author
        account" screen and somebody could reasonably read that as a second
        account to manage.
      */}
      {choice === 'author' && (
        <p className="rounded-lg border border-line bg-surface-variant p-3 text-center text-label_Small text-ink-soft">
          You will still have an ordinary ReadHub account — your library, your reading buddies, all
          of it. Publishing is something you add to it.
        </p>
      )}
    </div>
  );
}
