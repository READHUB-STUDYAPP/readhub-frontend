import { useEffect, useRef } from 'react';

/**
 * The promises `aria-modal="true"` makes, kept.
 *
 * Declaring a dialog modal tells assistive technology the rest of the page is
 * unavailable. That is a claim about behaviour, and a dialog that makes it
 * without moving focus is worse than one that never claimed it: a keyboard
 * user tabs straight out into a page they have been told is not there, and a
 * screen-reader user is given no announcement at all because nothing was
 * focused.
 *
 * Extracted because there are now two of these and the second one was written
 * without any of it. The next one gets it for free.
 *
 * Returns the ref to put on the dialog element, which also needs
 * `tabIndex={-1}` so it can hold focus itself — focusing the dialog rather
 * than its first button means the heading is read before the actions.
 */
export function useDialog(open, onClose) {
  const dialogRef = useRef(null);
  const returnFocusTo = useRef(null);

  useEffect(() => {
    if (!open) return undefined;

    returnFocusTo.current = document.activeElement;
    dialogRef.current?.focus();

    /*
      The page behind must not scroll while a modal is over it. On a phone
      especially: dragging the sheet otherwise scrolls the list underneath and
      the reader loses their place.
    */
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const onKey = (event) => {
      if (event.key === 'Escape') {
        onClose();
        return;
      }
      if (event.key !== 'Tab') return;

      const focusable = dialogRef.current?.querySelectorAll(
        'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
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
      document.body.style.overflow = previousOverflow;

      // Back where they were, if it is still on the page.
      const target = returnFocusTo.current;
      if (target instanceof HTMLElement && document.contains(target)) target.focus();
    };
  }, [open, onClose]);

  return dialogRef;
}
