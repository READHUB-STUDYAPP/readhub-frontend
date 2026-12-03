/**
 * One place that hears "you need a plan for that".
 *
 * The server answers a gated feature with 402 and a body saying which feature
 * and what the ceiling was. Something has to turn that into an offer, and the
 * alternative — every call site catching 402 itself — guarantees that the one
 * nobody remembered shows a raw error instead.
 *
 * So the response interceptor publishes here, and a single component mounted
 * at the root subscribes and shows the prompt. Deliberately not a React
 * context: the publisher is an axios interceptor, which is not inside the
 * React tree and cannot reach one.
 *
 * A plain module with a Set rather than a library, because this is the whole
 * requirement and the app carries no state library to borrow.
 */

const listeners = new Set();

/** Subscribes to refusals. Returns the unsubscribe, for an effect cleanup. */
export function onUpgradeNeeded(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/**
 * Announces a refusal.
 *
 * Never throws into the caller: this runs inside an axios interceptor, and a
 * listener that blows up must not turn "you need a plan" into an unhandled
 * rejection that hides the original refusal.
 */
export function announceUpgradeNeeded(detail) {
  for (const listener of listeners) {
    try {
      listener(detail);
    } catch {
      /* a broken listener is not the caller's problem */
    }
  }
}

/**
 * Reads a 402 into the shape the prompt needs, or returns null.
 *
 * Checks `upgradeRequired` as well as the status code. 402 is a rare enough
 * code that something else using it is unlikely, but a payment provider
 * proxying one through would be exactly the case where showing a reader an
 * upgrade offer would be wrong.
 */
export function readPaymentRequired(error) {
  const response = error?.response;
  if (response?.status !== 402) return null;

  const body = response.data ?? {};
  if (!body.upgradeRequired) return null;

  return {
    feature: typeof body.feature === 'string' ? body.feature : undefined,
    // The server's own words. It knows what was refused and why; a generic
    // "upgrade to continue" here would throw that away.
    message: typeof body.message === 'string' ? body.message : undefined,
    // Present only when a ceiling was hit rather than a switch being off.
    limit: typeof body.limit === 'number' ? body.limit : undefined,
    /*
      Who the ceiling was weighed against, when that is not the caller.

      Absent means the caller, which is every reader-weighed refusal. Present
      and 'community' means the plan that lifts this belongs to the community
      and only its owner can buy it — and without being told, the only guess a
      client could make was the reader plans page, which sells something that
      changes nothing about the community the reader was just refused in.

      Read as a pair, never one without the other: an id with no type says
      nothing about whose plan it is.
    */
    ...(body.subjectType === 'community' && typeof body.subjectId === 'string' && body.subjectId
      ? { subjectType: 'community', subjectId: body.subjectId }
      : {}),
  };
}
