import React, { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  FiBookOpen,
  FiCheck,
  FiClock,
  FiEdit3,
  FiFileText,
  FiPlus,
  FiTrendingUp,
  FiUploadCloud,
} from "react-icons/fi";

import ContCard from "../Components/ContCard";
import LoadingContCard from "../Components/LoadingContCard";
import PlanBadge from "../Components/PlanBadge";
import UpgradeNudge from "../Components/UpgradeNudge";
import { useFiles } from "../Context/FileContext";
import { discoverApi, readerLabel } from "../services/discover";
import { useCanOfferUpgrade } from "../services/billingSummary";
import { apiEndpoints } from "../Util/apiEndpoints";
import axiosConfig from "../Util/axiosConfig";
import { isReading, pageOf } from "../Util/readingProgress";

/**
 * How the dashboard greets somebody.
 *
 * By their clock, not the server's: "Good evening" at nine in the morning is
 * the kind of small wrongness that makes a page feel like it is not actually
 * looking at you.
 */
function greetingFor(date = new Date()) {
  const hour = date.getHours();
  if (hour < 12) return "Good morning";
  if (hour < 17) return "Good afternoon";
  return "Good evening";
}

/**
 * One figure, with its own colour.
 *
 * The tints are fixed across themes on purpose -- they identify the four
 * figures the way a folder colour does, and each is only ever a ground for a
 * white glyph, so neither theme can make one unreadable.
 */
function StatTile({ icon, tint, value, label }) {
  return (
    <div className="flex flex-col gap-2 rounded-xl bg-surface p-3.5">
      <span
        className="flex h-8 w-8 items-center justify-center rounded-[9px] text-white"
        style={{ backgroundColor: tint }}
      >
        {icon}
      </span>
      {/* tabular-nums so a row of tiles does not jitter as the figures tick. */}
      <span className="text-[22px] font-bold leading-none tabular-nums text-ink">{value}</span>
      <span className="text-[11px] leading-tight text-ink-soft">{label}</span>
    </div>
  );
}

/**
 * The lifetime total, for a reader whose plan does not include it.
 *
 * Shaped like the tiles beside it rather than reusing the Profile page's
 * LockedStat, which is built for a two-up grid of taller cards. The em dash
 * is the point: `?? 0` would turn "we are not telling you" into "you have
 * read nothing", which is the one thing the server went out of its way not
 * to say.
 */
function LockedHoursTile({ canOffer, onSeePlans }) {
  const body = (
    <>
      <span className="flex h-8 w-8 items-center justify-center rounded-[9px] bg-brand-wash">
        <FiClock size={16} className="text-brand" aria-hidden="true" />
      </span>
      <span className="text-[22px] font-bold leading-none text-ink-faint" aria-hidden="true">
        —
      </span>
      <span className="text-[11px] leading-tight text-ink-soft">
        Total Hours
        <span className="sr-only">: not shown on your plan</span>
      </span>
      {canOffer && <span className="text-[11px] font-semibold text-brand">See plans</span>}
    </>
  );

  const shell = "flex flex-col gap-2 rounded-xl bg-surface p-3.5";

  if (!canOffer) return <div className={shell}>{body}</div>;

  return (
    <button
      type="button"
      onClick={onSeePlans}
      className={`${shell} text-left transition-colors hover:bg-surface-variant`}
    >
      {body}
    </button>
  );
}

const Home = () => {
  const navigate = useNavigate();
  const canOffer = useCanOfferUpgrade();

  const {
    files,
    getProgress,
    setSelectedFile,
    currentPage,
    fetchBooks,
    loading,
    readingGoal,
    liveReadingMinutes,
    highlights: highlightMap,
  } = useFiles();

  const [user, setUser] = useState(null);
  const [stats, setStats] = useState(null);
  const [noteCount, setNoteCount] = useState(0);
  const [suggested, setSuggested] = useState([]);
  const [suggestedLoading, setSuggestedLoading] = useState(true);
  const [addingId, setAddingId] = useState(null);
  const [isFetchingUserInfo, setIsFetchingUserInfo] = useState(true);

  useEffect(() => {
    const fetchUserProfile = async () => {
      setIsFetchingUserInfo(true);
      try {
        const { data } = await axiosConfig.get(apiEndpoints.USER_PROFILE);
        setUser(data.user);
      } catch (error) {
        console.error("Error fetching user profile:", error);
      } finally {
        setIsFetchingUserInfo(false);
      }
    };
    fetchUserProfile();
  }, []);

  useEffect(() => {
    fetchBooks();
  }, [fetchBooks]);

  useEffect(() => {
    const fetchStats = async () => {
      try {
        const response = await axiosConfig.get(apiEndpoints.BOOK_STATS);
        setStats(response.data);
      } catch (error) {
        console.error("Error fetching book stats:", error);
      }
    };
    fetchStats();
  }, []);

  /*
    Notes are counted here rather than taken from the stats endpoint, which
    does not return them. A failure is silent and leaves the count at zero
    highlights-only: a dashboard that refuses to render because one tile could
    not be filled is worse than a tile that is briefly low.
  */
  useEffect(() => {
    const fetchNotes = async () => {
      try {
        const { data } = await axiosConfig.get(apiEndpoints.NOTES);
        setNoteCount(Array.isArray(data) ? data.length : 0);
      } catch (error) {
        console.error("Error fetching notes:", error);
      }
    };
    fetchNotes();
  }, []);

  useEffect(() => {
    const fetchSuggested = async () => {
      setSuggestedLoading(true);
      try {
        setSuggested(await discoverApi.recommended(4));
      } catch (error) {
        console.error("Error fetching recommendations:", error);
        setSuggested([]);
      } finally {
        setSuggestedLoading(false);
      }
    };
    fetchSuggested();
  }, []);

  const dailyGoal = stats?.dailyGoal ?? readingGoal ?? 30;
  const todayMinutes = (stats?.todayReadingMinutes ?? 0) + (liveReadingMinutes || 0);
  const todayMinutesDisplay = Math.min(dailyGoal, Math.max(0, Math.round(todayMinutes)));
  const progressPct =
    dailyGoal > 0 ? Math.min(100, Math.round((todayMinutes / dailyGoal) * 100)) : 0;
  const remainingMinutes = Math.max(0, Math.ceil(dailyGoal - todayMinutes));

  /*
    Books finished, counted the way the Library counts them.

    The same arithmetic the Profile page used before this tile moved here, and
    the same reason: a reader who sees eleven finished books in their Library
    and fourteen on their dashboard trusts neither number.
  */
  const completedBooks = useMemo(() => {
    const list = Array.isArray(files) ? files : [];
    return list.reduce((count, book) => {
      const id = book?._id;
      const pages = Number(book?.pages || 0);
      if (!id || !Number.isFinite(pages) || pages <= 0) return count;

      const page = Number(currentPage?.[id] ?? book?.lastPageRead ?? 0);
      if (!Number.isFinite(page)) return count;

      return page >= pages ? count + 1 : count;
    }, 0);
  }, [files, currentPage]);

  const totalHighlights = useMemo(
    () =>
      Object.values(highlightMap || {}).reduce(
        (sum, items) => sum + (Array.isArray(items) ? items.length : 0),
        0,
      ),
    [highlightMap],
  );

  const openBook = useCallback(
    (file) => {
      setSelectedFile(file);
      navigate(file.fileUrl?.endsWith(".pdf") ? `/viewpdf/${file._id}` : `/viewepub/${file._id}`);
    },
    [navigate, setSelectedFile],
  );

  const addSuggested = useCallback(async (book) => {
    setAddingId(book._id);
    try {
      await discoverApi.add(book._id);
      setSuggested((list) =>
        list.map((entry) => (entry._id === book._id ? { ...entry, inLibrary: true } : entry)),
      );
    } catch (error) {
      console.error("Error adding book:", error);
    } finally {
      setAddingId(null);
    }
  }, []);

  // Shared with the Library, so the two screens cannot disagree about what
  // "still reading" means -- and so a book of unknown length still counts.
  const reading = (files || []).filter((book) => isReading(book, pageOf(book, currentPage)));

  const hasAnyBook = Array.isArray(files) && files.length > 0;

  if (isFetchingUserInfo) {
    return (
      <div className="flex flex-col gap-6 pb-10">
        <div className="h-[60px] animate-pulse rounded-xl bg-[var(--border)]" />
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-5">
          {[0, 1, 2, 3, 4].map((key) => (
            <div key={key} className="h-[128px] animate-pulse rounded-xl bg-[var(--border)]" />
          ))}
        </div>
        <div className="grid gap-4 lg:grid-cols-[1.6fr_1fr]">
          <div className="h-[177px] animate-pulse rounded-[20px] bg-[var(--border)]" />
          <div className="h-[177px] animate-pulse rounded-[20px] bg-[var(--border)]" />
        </div>
        <LoadingContCard />
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-6 pb-10">
      <style>{`
        @media (prefers-reduced-motion: reduce) {
          .rh-streak-glow,
          .rh-fire-alive {
            animation: none !important;
          }
        }
        @keyframes rh_streak_glow {
          0% { box-shadow: 0 0 0 rgba(255,91,4,0.0); transform: translateZ(0); }
          50% { box-shadow: 0 0 14px rgba(255,91,4,0.28), 0 0 28px rgba(255,91,4,0.14); }
          100% { box-shadow: 0 0 0 rgba(255,91,4,0.0); }
        }
        @keyframes rh_fire_alive {
          0% { transform: translateY(0) rotate(-2deg) scale(1); filter: saturate(1); }
          35% { transform: translateY(-1px) rotate(2deg) scale(1.03); filter: saturate(1.15); }
          70% { transform: translateY(0) rotate(-1deg) scale(1.01); filter: saturate(1.05); }
          100% { transform: translateY(0) rotate(-2deg) scale(1); filter: saturate(1); }
        }
      `}</style>

      {/*
        The greeting and the streak.

        `min-w-0` on the left column and `shrink-0` on the pill: the pill's
        text is nowrap and cannot shrink, so without this a long username
        pushes the row past the viewport on a 320px phone, which nothing in
        the shell clips.
      */}
      <header className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 flex-col">
          <h1 className="truncate text-tittle_Large font-bold text-ink">
            {greetingFor()}, {user?.username || "Reader"}
          </h1>
          <p className="truncate text-label_Medium text-ink-soft">
            Let&rsquo;s hit your reading goal today!
          </p>
          <PlanBadge className="mt-1 max-w-full self-start" />
        </div>

        <div
          className="rh-streak-glow relative flex h-9 w-fit shrink-0 items-center justify-center gap-1 overflow-hidden rounded-full border border-[#ff5b04] bg-[#ff5800]/40 px-2 text-label_Medium font-medium text-[#ff5b04] sm:px-5"
          style={{ animation: "rh_streak_glow 2.6s ease-in-out infinite" }}
        >
          <span className="pointer-events-none absolute inset-[-10px] bg-[#ff5b04]/10 opacity-40 blur-xl" />
          <p className="relative z-10 whitespace-nowrap tabular-nums">
            {stats?.currentStreak ?? 0} day streak
          </p>
          <img
            src="/fire.svg"
            alt=""
            className="rh-fire-alive relative z-10 w-[18px] sm:w-[22px]"
            style={{ animation: "rh_fire_alive 1.35s ease-in-out infinite" }}
          />
        </div>
      </header>

      {/*
        The figures.

        Two to a row on a phone, five across on a wide browser. Total Hours is
        the fifth and is plan-gated: it moved here from the Profile page with
        its lock intact, because the tile that sells a plan belongs on the
        screen everybody opens rather than the one they visit to change their
        password.
      */}
      <section className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-5">
        <StatTile
          icon={<FiBookOpen size={18} aria-hidden="true" />}
          tint="#F59E0B"
          value={completedBooks}
          label="Books Read"
        />
        <StatTile
          icon={<FiFileText size={18} aria-hidden="true" />}
          tint="var(--brand)"
          value={stats?.pagesToday ?? 0}
          label="Pages Today"
        />
        <StatTile
          icon={<FiTrendingUp size={18} aria-hidden="true" />}
          tint="#10B981"
          value={stats?.currentStreak ?? 0}
          label="Days Reading Streak"
        />
        <StatTile
          icon={<FiEdit3 size={18} aria-hidden="true" />}
          tint="#A855F7"
          value={totalHighlights + noteCount}
          label="Notes & Highlights"
        />
        {stats?.advanced === false ? (
          <LockedHoursTile canOffer={canOffer} onSeePlans={() => navigate("/plans")} />
        ) : (
          <StatTile
            icon={<FiClock size={18} aria-hidden="true" />}
            tint="#0EA5E9"
            value={`${stats?.totalHoursRead ?? 0}h`}
            label="Total Hours"
          />
        )}
      </section>

      {/* The goal, and the quote beside it on a wide browser. */}
      <section className="grid gap-4 lg:grid-cols-[1.6fr_1fr]">
        <div
          className="relative flex min-h-[177px] flex-col justify-between overflow-hidden rounded-[20px] px-4 py-5 text-white"
          style={{ backgroundColor: "var(--brand-500)" }}
        >
          {/*
            The two decorative blooms.

            Pinned to the corners this card has nothing in, and behind
            everything: one of them used to sit directly under the Start
            Reading button, which made the button look like a rendering
            fault rather than a control.
          */}
          <span className="pointer-events-none absolute -bottom-[45px] -right-[25px] h-[120px] w-[120px] rounded-full bg-white/10" />
          <span className="pointer-events-none absolute -top-[55px] -left-[40px] h-[110px] w-[110px] rounded-full bg-white/10" />

          <div className="relative z-10 flex flex-wrap items-center gap-3">
            <div className="flex items-center">
              <img src="/Group2.svg" alt="" className="h-[20px] w-[20px]" />
              <p className="pl-2 font-medium">Daily Reading Goal</p>
            </div>
            {/*
              The shortcut to a reading session, beside the heading rather
              than across the card from it.

              It is also the one-tap route to Focus now that the four
              shortcut tiles are gone: on a phone the bottom bar carries
              Home, Library, Notes and Explore, and Focus is otherwise only
              reachable through the More sheet.
            */}
            <button
              type="button"
              onClick={() => navigate("/focus")}
              className="shrink-0 rounded-full bg-white/25 px-3.5 py-1.5 text-label_Small font-semibold text-white transition-colors hover:bg-white/40"
            >
              Start Reading
            </button>
          </div>

          <div className="relative z-10 flex flex-col">
            <span className="flex items-baseline gap-1">
              <p className="text-display_Medium leading-10 tabular-nums">{todayMinutesDisplay}</p>
              <p>/ {dailyGoal} min</p>
            </span>
            {/*
              A track the fill can be seen against.

              `bg-brand-wash` is a near-white tint meant for a white page.
              On this blue card it rendered as a full-width white bar, and
              `bg-brand-strong` -- blue on blue -- was invisible inside it.
              A reader at nought minutes was shown what reads as a completed
              goal. Translucent white track, solid white fill: the only
              pairing that stays legible at every value on this ground.
            */}
            <span className="mt-1 flex h-[12px] w-full overflow-hidden rounded-full bg-white/25">
              <span
                className="h-full rounded-full bg-white transition-all duration-300"
                style={{ width: `${progressPct}%` }}
              />
            </span>
          </div>

          <p className="relative z-10 font-medium">
            {remainingMinutes === 0
              ? "You have reached your goal of today"
              : `${remainingMinutes} minutes to reach your goal`}
          </p>
        </div>

        <div className="flex min-h-[133px] flex-col justify-between gap-3 rounded-[20px] bg-surface p-5">
          <p className="text-tittle_Small text-ink-soft">Daily Inspiration</p>
          <p className="text-body_Medium font-medium leading-snug text-ink">
            &ldquo;Reading is essential for those who seek to rise above the ordinary&rdquo;
          </p>
          <p className="text-tittle_Small text-primary">- Jim John</p>
        </div>
      </section>

      <UpgradeNudge
        variant="card"
        title="Room to grow"
        message="Everything you read today stays free. A plan lifts the limits on reading buddies, the communities you run and your reading statistics."
      />

      {/*
        Continue reading, or the first-run prompt.

        The dashed box is for a reader with no books at all. A reader who has
        books but none in progress gets a different line, because telling them
        to upload their first book when their library is full reads as the
        page having lost their work.
      */}
      {loading ? (
        <LoadingContCard />
      ) : reading.length > 0 ? (
        <section className="flex flex-col gap-4">
          <h2 className="text-tittle_Medium font-semibold text-ink">Continue Reading</h2>
          <div className="grid gap-4 lg:grid-cols-2">
            {reading.map((file) => {
              const page = currentPage[file._id] ?? file.lastPageRead ?? 0;
              return (
                <ContCard
                  key={file._id}
                  fileName={file.title}
                  page={page}
                  totalPage={file.pages}
                  progress={getProgress(page, file.pages)}
                  progPercent={`${getProgress(page, file.pages)}%`}
                  continueRead={page < 1 ? "Start Reading" : "Continue Reading"}
                  coverImage={file.coverImageUrl}
                  file={file}
                  onOpen={() => openBook(file)}
                  dense
                  className="flex h-full flex-col justify-between"
                />
              );
            })}
          </div>
        </section>
      ) : hasAnyBook ? (
        <section className="rounded-[20px] border border-line bg-surface p-8 text-center">
          <p className="text-body_Medium text-ink-soft">
            Nothing in progress. Open something from your library to pick up again.
          </p>
          <button
            type="button"
            onClick={() => navigate("/library")}
            className="mt-4 rounded-full bg-brand px-5 py-2 text-label_Large font-semibold text-white transition-colors hover:bg-brand-strong"
          >
            Go to Library
          </button>
        </section>
      ) : (
        <section className="flex flex-col items-center gap-4 rounded-[20px] border-2 border-dashed border-brand bg-surface px-6 py-10 text-center">
          <p className="text-body_Medium text-ink-soft">
            You haven&rsquo;t started reading any book yet.
            <br />
            Upload your first book to get started.
          </p>
          <button
            type="button"
            onClick={() => navigate("/library")}
            className="flex items-center gap-2 rounded-full bg-brand px-5 py-2 text-label_Large font-semibold text-white transition-colors hover:bg-brand-strong"
          >
            <FiUploadCloud size={16} aria-hidden="true" />
            Upload
          </button>
        </section>
      )}

      {/*
        Suggested.

        Hidden entirely when there is nothing to suggest, rather than showing
        an empty heading -- on a fresh instance nobody has shared a book yet
        and a permanently empty shelf is worse than no shelf.
      */}
      {(suggestedLoading || suggested.length > 0) && (
        <section className="flex flex-col gap-1">
          <h2 className="text-tittle_Medium font-semibold text-ink">Suggested for you</h2>
          <p className="text-label_Medium text-ink-soft">Based on your reading interests</p>

          <div className="mt-3 grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4">
            {suggestedLoading
              ? [0, 1, 2, 3].map((key) => (
                  <div key={key} className="h-[300px] animate-pulse rounded-xl bg-surface" />
                ))
              : suggested.map((book) => (
                  <article
                    key={book._id}
                    className="flex flex-col gap-2 rounded-xl bg-surface p-3"
                  >
                    {/*
                      The cover is capped and centred rather than filling the
                      card.

                      Four cards across a 6xl column are 235px wide, and a
                      2:3 cover at that width is 350px tall -- the suggestion
                      shelf came out taller than everything above it put
                      together. Capping the width keeps the proportions a
                      book cover actually has; cropping to a shorter box
                      would cut the top off the artwork.
                    */}
                    <img
                      src={book.coverImageUrl || "/note_stack.svg"}
                      alt={`Cover of ${book.title}`}
                      loading="lazy"
                      className="mx-auto aspect-[2/3] w-full max-w-[140px] rounded-lg bg-surface-variant object-cover"
                    />
                    <p className="line-clamp-2 text-label_Large font-semibold text-ink">
                      {book.title}
                    </p>
                    {/*
                      Readers, not an author. `discover/recommended` returns
                      only the title, cover and page count -- there is no
                      author field on a shared book, and inventing one would
                      put a name under a cover that nobody wrote.
                    */}
                    <p className="text-label_Small text-ink-faint">
                      {readerLabel(book.readers) ??
                        (book.pages > 0 ? `${book.pages} pages` : "Shared book")}
                    </p>
                    <button
                      type="button"
                      onClick={() => addSuggested(book)}
                      disabled={book.inLibrary || addingId === book._id}
                      className={`mt-auto flex items-center justify-center gap-1 rounded-full py-2 text-label_Medium font-semibold text-white transition-colors ${
                        book.inLibrary ? "bg-success" : "bg-brand hover:bg-brand-strong"
                      }`}
                    >
                      {addingId === book._id ? (
                        <span
                          aria-hidden="true"
                          className="h-4 w-4 animate-spin rounded-full border-2 border-white/40 border-t-white"
                        />
                      ) : book.inLibrary ? (
                        <>
                          <FiCheck size={14} aria-hidden="true" /> In library
                        </>
                      ) : (
                        <>
                          <FiPlus size={14} aria-hidden="true" /> Add to Library
                        </>
                      )}
                    </button>
                  </article>
                ))}
          </div>
        </section>
      )}
    </div>
  );
};

export default Home;
