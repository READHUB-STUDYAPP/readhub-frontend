/**
 * Whether a count has reached a ceiling that may be absent.
 *
 * It exists for one reason: to stop a call site writing `count >= limit`
 * itself. A plan with no ceiling sends `null`, and `3 >= null` coerces to
 * `3 >= 0` — true — so the bare comparison tells the one reader who paid for
 * an unlimited allowance that they are the one who has run out.
 *
 * That is not hypothetical. It is what the buddy list did: an unlimited
 * subscriber was shown "that is the most you can have at once. End one to
 * start another" the moment they had a single buddy, which is the exact
 * opposite of what they had bought.
 *
 * `undefined` is read the same way as `null`. A server that has not sent the
 * field at all is not a server saying the ceiling is zero, and a screen that
 * refused on a missing field would turn a shape change into a lockout.
 *
 * The backend keeps an identical helper beside its own gates, for the
 * identical reason. Two copies rather than a shared package because there is
 * no shared package to put it in; the trap is in the language, not in either
 * codebase, so both ends need their own guard against it.
 */
export function atCapacity(count, limit) {
  if (limit === null || limit === undefined) return false;
  return count >= limit;
}
