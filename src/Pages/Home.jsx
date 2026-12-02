import React, { useState } from "react";
import ContCard from "../Components/ContCard";
import { useNavigate } from "react-router-dom";
import { useFiles } from "../Context/FileContext";
import { useEffect } from "react";
import { apiEndpoints } from "../Util/apiEndpoints";
import axiosConfig from "../Util/axiosConfig";
import LoadingContCard from "../Components/LoadingContCard";
import PlanBadge from "../Components/PlanBadge";
import UpgradeNudge from "../Components/UpgradeNudge";
import { isReading, pageOf } from "../Util/readingProgress";

/**
 * The shortcuts under the reading goal.
 *
 * The tints stay fixed across themes on purpose: they identify the four
 * destinations the way a folder colour does, they are the same four the phone
 * app uses, and each is only ever a ground for a white glyph.
 */
const QUICK_ACTIONS = [
  { label: 'Library', to: '/library', icon: '/library_books.svg', tint: 'var(--brand)' },
  { label: 'Notes', to: '/notes', icon: '/note_stack.svg', tint: '#F59E0B' },
  { label: 'Focus', to: '/focus', icon: '/lock_clock.svg', tint: '#10B981' },
  { label: 'Explore', to: '/explore', icon: '/explore.svg', tint: '#A855F7' },
];


const Home = () => {
  const navigate = useNavigate();
  const [continueRead, setContinueRead] = useState(false);
  const {
    files,
    getProgress,
    selectFile,
    setSelectedFile,
    currentPage,
    fetchBooks,
    loading,
    readingGoal,
    liveReadingMinutes,
  } = useFiles();
  const [user, setUser] = useState(null);
  const [image, setImage] = useState(null);
  const [stats, setStats] = useState(null);

  const [isFetchingUserInfo, setIsFetchingUserInfo] = useState(false)

  // for fetching the user details so that it displays the username
  useEffect(() => {
    const fetchUserProfile = async () => {

      setIsFetchingUserInfo(true);
      try {
        const { data } = await axiosConfig.get(apiEndpoints.USER_PROFILE);
        setUser(data.user);
        setImage(data.user.profilePicture);
      } catch (error) {
        console.error("Error fetching user profile:", error);
      } finally{
        setIsFetchingUserInfo(false)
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

  const dailyGoal = stats?.dailyGoal ?? readingGoal ?? 30;
  const todayMinutes =
    (stats?.todayReadingMinutes ?? 0) + (liveReadingMinutes || 0);
  const todayMinutesRounded = Math.max(0, Math.round(todayMinutes));
  const todayMinutesDisplay = Math.min(dailyGoal, todayMinutesRounded);
  const progressPct =
    dailyGoal > 0
      ? Math.min(100, Math.round((todayMinutes / dailyGoal) * 100))
      : 0;
  const remainingMinutes = Math.max(0, Math.ceil(dailyGoal - todayMinutes));

  const openPdf = (file) => {
    setSelectedFile(file);
    navigate(`/viewpdf/${file._id}`);
  };

  const openEpub = (file) => {
    setSelectedFile(file);
    navigate(`/viewepub/${file._id}`);
  };

  function filterBooks(books) {
    // Shared with the library, so the two screens cannot disagree about what
    // "still reading" means -- and so a book of unknown length still counts.
    return books.filter((b) => isReading(b, pageOf(b, currentPage)));
  }

  const filtered = filterBooks(files);

  return (
    <>
    
    {isFetchingUserInfo ? <div><div className="pb-30">
      
      <div className="flex pt-13 pb-[26px] justify-between items-center px-[16px]">
        <div className="flex flex-row items-center">
          <span className="flex h-[46px] w-[46px] bg-surface-variant rounded-full justify-center items-center animate-pulse">
           
          </span>
          <span className="flex flex-col pl-1 w-fit">
            <p className="bg-[var(--border)] h-3 animate-pulse rounded-[3px]">
            </p>
            <p className="w-20 mt-1 h-[17px] bg-[var(--border)] animate-pulse rounded-[3px]">
            </p>
          </span>
        </div>
        <div>
          <div
            className="w-40 h-[36px] bg-[var(--border)] animate-pulse rounded-full flex justify-center items-center px-3 sm:px-[24px] relative overflow-hidden"
          >
      
          </div>
        </div>
      </div>

      <div className="px-[16px] pb-[26px] xsm:text-[15px]">
        <div className="bg-[var(--border)] animate-pulse min-h-[177px] rounded-[20px] relative overflow-hidden text-white px-[16px] py-[23px] flex flex-col justify-between">
          <span className="flex h-[100px] w-[100px] bg-white/20 rounded-full absolute left-72 top-[-30px]"></span>
          <span className="flex h-[100px] w-[100px] bg-white/20 rounded-full absolute top-30 left-[-40px]"></span>
        </div>
      </div>

      <div className="grid grid-cols-4 gap-2 px-[16px] pb-5 sm:gap-4">
        {[0, 1, 2, 3].map((key) => (
          <div
            key={key}
            className="mx-auto h-[80px] w-full max-w-[96px] animate-pulse rounded-[15.89px] bg-[var(--border)]"
          />
        ))}
      </div>

      <div className="px-[16px] pb-10">
        <div className="bg-surface px-[16px] min-h-[133px] rounded-[20px] py-[20px] flex flex-col justify-between ">
          <p className="bg-[var(--border)] animate-pulse w-30 h-[18px] rounded-[3px]"></p>
          <p className="bg-[var(--border)] animate-pulse w-40 h-[18px] leading-4 rounded-[3px]">
          </p>
          <p className="bg-[var(--border)] animate-pulse w-25 h-[18px] rounded-[3px]"></p>
        </div>
      </div>

          <div className="px-4">
            <div className="font-medium mb-5 bg-[var(--border)] animate-pulse h-[20px] w-40 rounded-[3px]"></div>
            <LoadingContCard/>
          </div>
  
    </div></div> 
    
    
    
    
    : <div className="pb-30">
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
      <div className="flex pt-13 pb-[26px] justify-between items-center px-[16px]">
        {/*
          min-w-0 here, on the flex item itself.

          A flex item's default min-width is auto, which is its content's
          min-content width -- so putting min-w-0 only on the inner column did
          nothing: this div still refused to shrink below the widest thing in
          it, and the streak pill beside it cannot shrink either because its
          text is nowrap. Below --breakpoint-xsm (23rem) the name is capped at
          max-w-20 while the badge carried no cap that narrow, so the group's
          min-content grew by the width of a plan name on exactly the
          narrowest phones -- 320px and 360px Android -- and pushed the row
          past the viewport, which nothing in the shell clips. The avatar is
          shrink-0 so the truncation lands on the text, which is what has
          somewhere to go.
        */}
        <div className="flex flex-row items-center min-w-0">
          <span className="shrink-0 flex h-[46px] w-[46px] bg-surface-variant rounded-full justify-center items-center">
            {image ? (
              <img
                src={image}
                alt="profile"
                className="w-[46px] h-[46px] rounded-full object-cover"
              />
            ) : (
              <img
                src="/profile.svg"
                alt="profile placeholder"
                className="w-[30px] h-[30px]"
              />
            )}
          </span>
          <span className="flex flex-col pl-1 min-w-0">
            <p className="text-tittle_Small font-medium max-xsm:text-[12px]">
              Welcome back
            </p>
            <p className="text-tittle_Large font-medium max-xsm:text-[17px] leading-7 max-xsm:max-w-20 max-sm:max-w-32 truncate">
              {user ? user.username : "Reader"}
            </p>
            {/* Under the name rather than beside it: this row already carries
                the streak pill, and on a phone there is no width left. The
                caps track the name's exactly, so the badge can never be the
                thing that decides how wide this column is. A plain max-w-*
                here would be dead code -- PlanBadge's own max-w-full is
                emitted later in Tailwind's sheet and wins -- but these are
                inside media queries, which Tailwind emits later still. */}
            <PlanBadge className="mt-1 max-xsm:max-w-20 max-sm:max-w-32 self-start" />
          </span>
        </div>
        <div className="shrink-0">
          <div
            className="rh-streak-glow w-fit h-[36px] bg-[#ff5800]/40 border-1 border-[#ff5b04] text-[#ff5b04] font-medium rounded-full flex justify-center items-center px-3 sm:px-[24px] max-xsm:text-[13px] max-xsm:px-1 relative overflow-hidden"
            style={{ animation: "rh_streak_glow 2.6s ease-in-out infinite" }}
          >
            <span className="absolute inset-[-10px] bg-[#ff5b04]/10 blur-xl opacity-40" />
            <p className="truncate relative z-10">
              {stats?.currentStreak ?? 0} day Reading streak{" "}
            </p>
            <img
              src="/fire.svg"
              alt="fire"
              className="rh-fire-alive w-[24px] max-xsm:w-[16px] relative z-10"
              style={{ animation: "rh_fire_alive 1.35s ease-in-out infinite" }}
            />
          </div>
        </div>
      </div>

      <div className="px-[16px] pb-[26px] xsm:text-[15px]">
        <div
          className="min-h-[177px] rounded-[20px] relative overflow-hidden text-white px-[16px] py-[23px] flex flex-col justify-between"
          style={{ backgroundColor: 'var(--brand-500)' }}
        >
          <span className="flex h-[100px] w-[100px] bg-white/20 rounded-full absolute left-72 top-[-30px]"></span>
          <span className="flex h-[100px] w-[100px] bg-white/20 rounded-full absolute top-30 left-[-40px]"></span>
          <div className="flex items-center">
            <img src="/Group2.svg" alt="asset" className="w-[20px] h-[20px]" />
            <p className="pl-2 font-medium">Daily Reading Goal</p>
          </div>
          <div className="flex flex-col">
            <span className="flex items-baseline-last">
              <p className="text-display_Medium leading-10">
                {todayMinutesDisplay}
              </p>
              <p className="">/ {dailyGoal} min</p>
            </span>
            <span className="w-full bg-brand-wash h-[14px] flex rounded-full overflow-hidden">
              <span
                className="h-full bg-brand-strong rounded-full transition-all duration-300"
                style={{ width: `${progressPct}%` }}
              />
            </span>
          </div>
          <div>
            <p className="font-medium">
              {remainingMinutes === 0
                ? `You have reached your goal of today`
                : `${remainingMinutes} minutes to reach your goal `}
            </p>
          </div>
        </div>
      </div>

      {/*
        The four shortcuts.

        Each tile was a fixed 79px inside a `justify-between` row: four of them
        plus the page padding came to more than a phone viewport, so the whole
        page scrolled sideways. A four-column grid lets them share whatever
        width there is, and `max-w` stops them becoming four enormous squares
        on a desktop.

        The whole tile is the button now. Only the coloured icon square was
        clickable before, so tapping the word "Library" did nothing -- and the
        word is the part that says where you are going.
      */}
      <div className="grid grid-cols-4 gap-2 px-[16px] pb-5 sm:gap-4">
        {QUICK_ACTIONS.map((action) => (
          <button
            key={action.label}
            type="button"
            onClick={() => navigate(action.to)}
            className="mx-auto flex h-[80px] w-full max-w-[96px] flex-col items-center justify-center gap-1 rounded-[15.89px] bg-surface transition-colors hover:bg-surface-variant"
          >
            <span
              className="flex h-[42px] w-[42px] items-center justify-center rounded-[8.45px]"
              style={{ backgroundColor: action.tint }}
            >
              <img src={action.icon} alt="" className="w-[24px]" />
            </span>
            <span className="text-[var(--ink-soft)] text-body_Small">{action.label}</span>
          </button>
        ))}
      </div>

      {/*
        The offer, on the screen everybody opens.

        It disappears entirely for a reader who already subscribes, and for a
        reader on an instance with nothing on sale -- both decided inside the
        component, from one cached /billing/me, so no other home-screen state
        has to know about billing. Its own margins, because it also has to
        take no space at all when it does not render.

        The list names only limits a reader's own plan actually lifts.
        Reading groups are weighed against the community, not the person, so
        a personal plan does nothing for them and promising it here would
        have sold something this button cannot buy. Communities a reader
        *runs* are the other way round — `communities.create` is weighed
        against the person — so that one belongs in the list.

        Books kept offline used to be in this sentence and is not any more.
        The web client has no offline library: the only thing it downloads is
        a public-domain file straight to the reader's own disk, which nothing
        counts and no plan limits. Naming it here sold a benefit that does not
        exist on this platform.
      */}
      <UpgradeNudge
        variant="card"
        title="Room to grow"
        message="Everything you read today stays free. A plan lifts the limits on reading buddies, the communities you run and your reading statistics."
        className="mx-[16px] mb-5"
      />

      <div className="px-[16px] pb-10">
        <div className="bg-surface px-[16px] min-h-[133px] rounded-[20px] py-[20px] flex flex-col justify-between">
          <p className="text-tittle_Small text-[var(--ink-soft)]">Daily Inspiration</p>
          <p className="text-ink font-medium text-[14px] leading-4">
            “Reading is essential for those who seek to rise above the ordinary”
          </p>
          <p className="text-primary text-tittle_Small">- Jim John</p>
        </div>
      </div>

      {!loading ? (
        filtered.length > 0 ? (
          <div className="px-4">
            <div className="font-medium mb-5">Continue Reading</div>
            {filtered.map((file) => {
              const page = currentPage[file._id] ?? file.lastPageRead ?? 0;
              return (
                <ContCard
                  key={file._id}
                  fileName={file.title}
                  page={page}
                  totalPage={file.pages}
                  progress={getProgress(page, file.pages)}
                  onOpen={() => {
                    file.fileUrl?.endsWith(".pdf")
                      ? openPdf(file)
                      : openEpub(file);
                  }}
                  progPercent={getProgress(page, file.pages) + "%"}
                  continueRead={page < 1 ? "Start Reading" : "Continue Reading"}
                  coverImage={file.coverImageUrl}
                  file={file}
                />
              );
            })}
          </div>
        ) : (
          <div className="flex px-4 pt-5 justify-center flex-col text-center">
            <p>Nothing here for now...try reading some books</p>
            <p className="mt-2">
              Go to{" "}
              <a href="/library" className="underline text-primary">
                Library
              </a>
            </p>
          </div>
        )
      ) : <LoadingContCard/>}
    </div>}
    </>
  );
};

export default Home;
