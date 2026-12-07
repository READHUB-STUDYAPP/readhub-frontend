import { useEffect, useState } from 'react';

import { marketplaceApi } from '../services/marketplace';

/**
 * Whether there is anything on sale.
 *
 * The shop is a real part of the app with nothing in it until an author lists
 * a book and an administrator approves it -- which is the state a fresh
 * environment is in, and the state production is in before a launch. A
 * permanent "Bookshop" in the navigation that leads to an empty shelf is a
 * promise the app has not kept yet, so the destination appears when the shop
 * has stock and not before.
 *
 * Deliberately not driven by the billing kill switch. That switch stops new
 * charges and leaves everything visible on purpose -- it is for an afternoon
 * when something is wrong, and hiding the shop then would turn a pause into
 * an outage people report. This is the other question: has the shop opened at
 * all.
 *
 * Hidden until proven otherwise. The one answer worth acting on is "there is
 * stock", and an error, a dropped connection or an expired session are all
 * "we do not know" -- showing the link on a guess is how a reader ends up
 * tapping into an empty page.
 */

/*
  Answered once per load, in module scope.

  The shell mounts on every signed-in screen, so a hook-local fetch would ask
  on every navigation. What is being asked -- "has this platform opened its
  shop" -- does not change between two clicks, and an administrator approving
  the first listing is a once-ever event that the next reload picks up.
*/
let known = null;
let inFlight = null;

function ask() {
  if (known !== null) return Promise.resolve(known);
  if (inFlight) return inFlight;

  /*
    One row is enough. `total` comes back beside the page, so asking for a
    single book answers "is there anything" without pulling a storefront's
    worth of covers into a navigation decision.
  */
  inFlight = marketplaceApi
    .books({ limit: 1 })
    .then((page) => {
      known = page.total > 0 || page.books.length > 0;
      return known;
    })
    .catch(() => {
      /*
        Not cached. A failure is not an answer, and remembering it would hide
        the shop for the rest of the session over one dropped request --
        including the request that happens to land while a token is being
        refreshed.
      */
      return false;
    })
    .finally(() => {
      inFlight = null;
    });

  return inFlight;
}

export default function useShopOpen() {
  const [open, setOpen] = useState(known ?? false);

  useEffect(() => {
    let alive = true;

    ask().then((answer) => {
      if (alive) setOpen(answer);
    });

    return () => {
      alive = false;
    };
  }, []);

  return open;
}
